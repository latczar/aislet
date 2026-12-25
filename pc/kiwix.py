"""Kiwix .zim libraries on the laptop, read with Python's standard library.

The phone reads them with Kiwix's own reader. On Windows that reader is an unsigned DLL, which Smart App Control
blocks, so the laptop has a small reader of its own for the file format
(https://wiki.openzim.org/wiki/ZIM_file_format): enough to list a library, find pages by the words in their
titles, and read a page. It can't use the full-text index inside the file, so the laptop doesn't find a page by
words that are only in its text. The phone does.

The words of a library's page titles are kept in Aislet's own index (SQLite FTS4, like your own files), made the
first time the library is seen and again when the file changes. The .zim file itself is only ever read.

Most libraries are packed with Zstandard, which Python can unpack from 3.14 on. On an older Python, Node.js (22.15
or newer) does that one step when it's installed (pc/unzstd.mjs). With neither, a library is listed with what it
needs.
"""
from __future__ import annotations

import json
import lzma
import math
import mmap
import os
import re
import shutil
import sqlite3
import struct
import subprocess
import threading
import time
import unicodedata
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, NamedTuple

MAGIC = 0x044D495A
MAX_ENTRIES = 200_000_000    # pages, pictures and redirects in one library (all of Wikipedia has about 25 million)
MAX_CLUSTER = 64 << 20       # one unpacked part of a library
PAGE_BYTES = 2_000_000       # as LibraryModule.kt: at most this much of a page is read
CACHE_BYTES = 32 << 20       # unpacked pages kept for the next read
UNPACK_SECONDS = 60
MAX_HOPS = 8                 # redirects followed to reach a page
SCHEMA = "1"

DAMAGED = "This file couldn't be opened. It may be incomplete or damaged."  # the phone's words
NEEDS_UNPACKER = "To read Kiwix libraries on a computer, Aislet needs Python 3.14 or newer, or Node.js 22.15 or newer."

HELPER = Path(__file__).with_name("unzstd.mjs")
MARK = b"AISLET-UNZSTD 1\n"

# As pageHtml() in LibraryModule.kt: some libraries put a long run of map data, scripts and styles ahead of a
# page's first word, so those are dropped before a page is cut to length.
NOT_TEXT = re.compile(r"<head\b[\s\S]*?</head>|<(script|style)\b[\s\S]*?</\1>|<!--[\s\S]*?-->", re.IGNORECASE)


class Damaged(Exception):
    """The file isn't a .zim file Aislet can read."""


class NoUnpacker(Exception):
    """The library is packed with Zstandard and nothing here can unpack it."""


def page_html(data: bytes, max_chars: int) -> str:
    """A page's HTML without its head, scripts, styles and comments, cut to max_chars."""
    return NOT_TEXT.sub(" ", data[:PAGE_BYTES].decode("utf-8", "replace"))[:max_chars]


def fold(text: str) -> str:
    """Lower case without accents, so "cafe" finds "Café"."""
    return "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))


def words_of(text: str) -> list[str]:
    """Plain words only, so nothing typed can change how the search works."""
    return re.findall(r"[^\W_]+", fold(text[:500]))


# ---- Unpacking Zstandard ------------------------------------------------------------------------

_unpacker_lock = threading.Lock()
_unpacker: str | None = None  # "python", "node:<path>", or "" when there is none
_unpacker_checked = 0.0


def _node_works(node: str) -> bool:
    try:
        done = subprocess.run([node, str(HELPER)], input=b'{"jobs": [], "limit": 1}', capture_output=True, timeout=20,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return done.returncode == 0 and done.stdout == MARK
    except (OSError, subprocess.SubprocessError):
        return False


def unpacker() -> str:
    """What unpacks Zstandard here. "No" is looked at again after a minute, in case Node.js has been installed."""
    global _unpacker, _unpacker_checked
    with _unpacker_lock:
        if _unpacker is None or (not _unpacker and time.time() - _unpacker_checked > 60):
            _unpacker_checked = time.time()
            try:
                from compression import zstd  # noqa: F401  (Python 3.14 and newer)
                _unpacker = "python"
            except ImportError:
                node = shutil.which("node")
                _unpacker = f"node:{node}" if node and _node_works(node) else ""
        return _unpacker


def zstd_frame_length(data, start: int, end: int) -> int:
    """How many bytes the Zstandard frame at `start` takes, worked out from its block headers, so exactly that much
    is unpacked whatever follows it in the file."""
    if end - start < 6 or data[start:start + 4] != b"\x28\xb5\x2f\xfd":
        raise Damaged("not Zstandard")
    descriptor = data[start + 4]
    single, checksum = descriptor & 0x20, descriptor & 0x04
    content_size = (1 if single else 0, 2, 4, 8)[descriptor >> 6]
    at = start + 5 + (0 if single else 1) + (0, 1, 2, 4)[descriptor & 3] + content_size
    while True:
        if at + 3 > end:
            raise Damaged("Zstandard frame runs past the end")
        header = data[at] | data[at + 1] << 8 | data[at + 2] << 16
        kind, size = (header >> 1) & 3, header >> 3
        if kind == 3:
            raise Damaged("bad Zstandard block")
        at += 3 + (1 if kind == 1 else size)
        if header & 1:
            break
    at += 4 if checksum else 0
    if at > end:
        raise Damaged("Zstandard frame runs past the end")
    return at - start


def blob_of(source, start: int, limit: int, wide: bool, number: int) -> bytes:
    """One item of an unpacked part: the part starts with the list of where its items begin."""
    size, fmt = (8, "<Q") if wide else (4, "<I")
    try:
        (table,) = struct.unpack_from(fmt, source, start)
        if number < 0 or (number + 2) * size > table:
            raise Damaged("no such item in its part")
        (a,) = struct.unpack_from(fmt, source, start + number * size)
        (b,) = struct.unpack_from(fmt, source, start + (number + 1) * size)
    except struct.error:
        raise Damaged("a part is cut short") from None
    if not table <= a <= b or start + b > limit or b - a > MAX_CLUSTER:
        raise Damaged("an item runs past its part")
    return bytes(source[start + a:start + b])


class Job(NamedTuple):
    """Items wanted from one Zstandard-packed part of a file."""
    file: Path
    data: object      # the file's contents
    pos: int
    length: int
    wide: bool        # 8-byte positions in the part's list
    items: list[int]


def unzstd(jobs: list[Job]) -> list[list[bytes | None]]:
    """The items each job asks for; None for one that couldn't be unpacked. Every job is done in one go."""
    how = unpacker()
    if how == "python":
        from compression import zstd
        out: list[list[bytes | None]] = []
        for job in jobs:
            worker = zstd.ZstdDecompressor()
            try:
                unpacked = worker.decompress(job.data[job.pos:job.pos + job.length], MAX_CLUSTER + 1)
                if not worker.eof or len(unpacked) > MAX_CLUSTER:
                    raise Damaged("a part of the library is too big")
            except (zstd.ZstdError, Damaged):
                out.append([None] * len(job.items))
                continue
            got: list[bytes | None] = []
            for number in job.items:
                try:
                    got.append(blob_of(unpacked, 0, len(unpacked), job.wide, number))
                except Damaged:
                    got.append(None)
            out.append(got)
        return out
    if how.startswith("node:"):
        ask = {"limit": MAX_CLUSTER, "jobs": [{"file": str(j.file), "pos": j.pos, "length": j.length, "wide": j.wide, "items": j.items}
                                              for j in jobs]}
        try:
            done = subprocess.run([how[5:], str(HELPER)], input=json.dumps(ask).encode(), capture_output=True,
                                  timeout=UNPACK_SECONDS, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.SubprocessError):
            raise Damaged("the unpacker didn't answer") from None
        raw = done.stdout
        if done.returncode != 0 or not raw.startswith(MARK):
            raise Damaged("the unpacker failed")
        out, at = [], len(MARK)
        for job in jobs:
            got = []
            for _ in job.items:
                if at + 8 > len(raw):
                    raise Damaged("the unpacker's answer is cut short")
                (length,) = struct.unpack_from("<Q", raw, at)
                at += 8
                if length == 0xFFFFFFFFFFFFFFFF:
                    got.append(None)
                    continue
                if length > MAX_CLUSTER or at + length > len(raw):
                    raise Damaged("the unpacker's answer is cut short")
                got.append(raw[at:at + length])
                at += length
            out.append(got)
        return out
    raise NoUnpacker()


# ---- The file format ----------------------------------------------------------------------------

class Entry(NamedTuple):
    index: int
    namespace: str
    path: str
    title: str
    mime: str     # '' for a redirect
    cluster: int
    blob: int
    target: int   # the entry a redirect points at, or -1


_cache_lock = threading.Lock()
_cache: dict[tuple[str, int, int, int, int], bytes] = {}  # (file, size, date, part, item) -> unpacked, oldest first
_bounds: dict[tuple[str, int, int], list[int]] = {}


class Zim:
    """One .zim file, open for reading. Everything read from it is checked: a damaged or made-up file raises Damaged."""

    def __init__(self, path: Path):
        self.path = path
        try:
            self.file = open(path, "rb")
        except OSError:
            raise Damaged("can't be opened") from None
        try:
            self.data = mmap.mmap(self.file.fileno(), 0, access=mmap.ACCESS_READ)
        except (OSError, ValueError):
            self.file.close()
            raise Damaged("empty or unreadable") from None
        try:
            self.size = len(self.data)
            st = os.fstat(self.file.fileno())
            self.stamp = (str(path), st.st_size, st.st_mtime_ns)
            (magic, self.major, self.minor, _uuid, self.entries, self.clusters, self.path_ptr, self.title_ptr,
             self.cluster_ptr, self.mime_pos, _main, _layout, self.checksum_pos) = struct.unpack_from("<IHH16sIIQQQQIIQ", self.data, 0)
            if magic != MAGIC or self.major not in (5, 6):
                raise Damaged("not a .zim file")
            if (self.entries > MAX_ENTRIES or self.path_ptr + 8 * self.entries > self.size
                    or self.cluster_ptr + 8 * self.clusters > self.size or self.mime_pos >= self.size):
                raise Damaged("its lists run past the end")
            # Since format 6.1 pages are in namespace C; before that, A.
            self.content = "C" if (self.major, self.minor) >= (6, 1) else "A"
            end = self.data.find(b"\0\0", self.mime_pos, min(self.size, self.mime_pos + 65536))
            if end < 0:
                raise Damaged("no list of kinds")
            self.mimes = [m.decode("utf-8", "replace") for m in self.data[self.mime_pos:end].split(b"\0")]
        except (struct.error, Damaged) as e:
            self.close()
            raise Damaged(str(e)) from None

    def close(self) -> None:
        try:
            self.data.close()
        finally:
            self.file.close()

    def __enter__(self) -> "Zim":
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _u64(self, pos: int) -> int:
        try:
            return struct.unpack_from("<Q", self.data, pos)[0]
        except struct.error:
            raise Damaged("a list runs past the end") from None

    def _raw(self, index: int) -> tuple[int, int, int, int, bytes, bytes]:
        """(kind number, namespace byte, first number, second number, path, title) of an entry."""
        if not 0 <= index < self.entries:
            raise Damaged("no such entry")
        pos = self._u64(self.path_ptr + 8 * index)
        try:
            kind, _extra, namespace, _revision = struct.unpack_from("<HBBI", self.data, pos)
            if kind == 0xFFFF:  # a redirect
                (first,), second, start = struct.unpack_from("<I", self.data, pos + 8), 0, pos + 12
            elif kind >= 0xFFFD:  # a link target or a deleted entry, from old files: nothing to read
                first, second, start = 0, 0, pos + 8
            else:
                first, second = struct.unpack_from("<II", self.data, pos + 8)
                start = pos + 16
        except struct.error:
            raise Damaged("an entry runs past the end") from None
        end = self.data.find(b"\0", start, min(self.size, start + 4096))
        end2 = self.data.find(b"\0", end + 1, min(self.size, end + 1 + 4096)) if end >= 0 else -1
        if end < 0 or end2 < 0:
            raise Damaged("an entry has no end")
        return kind, namespace, first, second, self.data[start:end], self.data[end + 1:end2]

    def entry(self, index: int) -> Entry:
        kind, namespace, first, second, path, title = self._raw(index)
        where = path.decode("utf-8", "replace")
        name = title.decode("utf-8", "replace") or where
        if kind == 0xFFFF:
            return Entry(index, chr(namespace), where, name, "", 0, 0, first)
        mime = self.mimes[kind] if kind < len(self.mimes) else ""
        return Entry(index, chr(namespace), where, name, mime, first, second, -1)

    def title(self, index: int) -> str:
        _kind, _namespace, _first, _second, path, title = self._raw(index)
        return (title or path).decode("utf-8", "replace")

    def find(self, namespace: str, path: str) -> Entry | None:
        """The entry at this path. Entries are in order of namespace then path, so this is a binary search."""
        want = namespace.encode("utf-8", "replace")[:1] + path.encode("utf-8", "replace")
        low, high = 0, self.entries - 1
        while low <= high:
            mid = (low + high) // 2
            _kind, ns, _first, _second, where, _title = self._raw(mid)
            key = bytes([ns]) + where
            if key == want:
                return self.entry(mid)
            if key < want:
                low = mid + 1
            else:
                high = mid - 1
        return None

    def follow(self, entry: Entry) -> Entry | None:
        """The page a redirect leads to (or the entry itself), or None when it leads nowhere."""
        for _ in range(MAX_HOPS):
            if entry.target < 0:
                return entry
            if not 0 <= entry.target < self.entries:
                return None
            entry = self.entry(entry.target)
        return None

    def _ends(self) -> list[int]:
        """Where each part of the file starts, in order: a part ends where the next begins."""
        key = self.stamp
        with _cache_lock:
            known = _bounds.get(key)
        if known is None:
            try:
                clusters = struct.unpack_from(f"<{self.clusters}Q", self.data, self.cluster_ptr)
            except struct.error:
                raise Damaged("its list of parts runs past the end") from None
            known = sorted({*clusters, self.path_ptr, self.title_ptr, self.cluster_ptr, self.mime_pos, self.checksum_pos, self.size})
            with _cache_lock:
                if len(_bounds) > 64:
                    _bounds.clear()
                _bounds[key] = known
        return known

    def part(self, number: int) -> tuple[int, int, bool]:
        """Where a part of the file starts, how it's packed, and whether its list has 8-byte positions."""
        if not 0 <= number < self.clusters:
            raise Damaged("no such part")
        pos = self._u64(self.cluster_ptr + 8 * number)
        if not 0 < pos < self.size:
            raise Damaged("a part is outside the file")
        info = self.data[pos]
        return pos, info & 0x0F, bool(info & 0x10)

    def blobs(self, entries: list[Entry]) -> list[bytes]:
        """The contents of each entry (none may be a redirect). A damaged one raises Damaged."""
        got = read_blobs([(self, e) for e in entries])
        if any(data is None for data in got):
            raise Damaged("a part of the library can't be read")
        return got  # type: ignore[return-value]

    def metas(self, keys: list[str]) -> list[str]:
        """The library's own details ("Title", "Description"...): '' for one it doesn't give."""
        found = [self.find("M", key) for key in keys]
        found = [self.follow(e) if e else None for e in found]
        texts = iter(self.blobs([e for e in found if e]))
        return [next(texts)[:4000].decode("utf-8", "replace").strip() if e else "" for e in found]

    def titles(self) -> Iterator[tuple[int, str, bool]]:
        """(entry number, title, is a page rather than a redirect) for every page and redirect to one."""
        html = {i for i, m in enumerate(self.mimes) if m.startswith("text/html")}
        content = ord(self.content)
        for index in range(self.entries):
            kind, namespace, _first, _second, path, title = self._raw(index)
            if namespace == content and (kind == 0xFFFF or kind in html):
                yield index, (title or path).decode("utf-8", "replace"), kind != 0xFFFF


def read_blobs(wanted: list[tuple[Zim, Entry]]) -> list[bytes | None]:
    """The contents of each entry (none may be a redirect) of any number of open libraries; None for one in a
    damaged part of its file. Zstandard-packed parts are all unpacked in one go."""
    out: list[bytes | None] = [None] * len(wanted)
    jobs: dict[tuple[int, int], tuple[Job, list[int]]] = {}
    lzma_parts: dict[tuple[int, int], bytes] = {}
    for at, (zim, e) in enumerate(wanted):
        with _cache_lock:
            out[at] = _cache.get((*zim.stamp, e.cluster, e.blob))
        if out[at] is not None:
            continue
        try:
            pos, how, wide = zim.part(e.cluster)
            if how in (0, 1):  # not packed: read straight from the file
                out[at] = blob_of(zim.data, pos + 1, zim.size, wide, e.blob)
            elif how == 4:  # LZMA, in older libraries
                unpacked = lzma_parts.get((id(zim), e.cluster))
                if unpacked is None:
                    end = next((x for x in zim._ends() if x > pos), zim.size)
                    try:
                        unpacked = lzma.LZMADecompressor().decompress(zim.data[pos + 1:end], MAX_CLUSTER + 1)
                    except lzma.LZMAError:
                        raise Damaged("a part couldn't be unpacked") from None
                    if len(unpacked) > MAX_CLUSTER:
                        raise Damaged("a part of the library is too big")
                    lzma_parts[(id(zim), e.cluster)] = unpacked
                out[at] = _keep(zim, e, blob_of(unpacked, 0, len(unpacked), wide, e.blob))
            elif how == 5:
                job = jobs.get((id(zim), e.cluster))
                if job is None:
                    job = jobs[(id(zim), e.cluster)] = (
                        Job(zim.path, zim.data, pos + 1, zstd_frame_length(zim.data, pos + 1, zim.size), wide, []), [])
                job[0].items.append(e.blob)
                job[1].append(at)
            else:
                raise Damaged("packed in a way Aislet doesn't know")
        except Damaged:
            continue
    if jobs:
        for (_job, places), got in zip(jobs.values(), unzstd([job for job, _ in jobs.values()])):
            for at, data in zip(places, got):
                out[at] = None if data is None else _keep(wanted[at][0], wanted[at][1], data)
    return out


def _keep(zim: Zim, entry: Entry, data: bytes) -> bytes:
    with _cache_lock:
        _cache[(*zim.stamp, entry.cluster, entry.blob)] = data
        total = sum(len(v) for v in _cache.values())
        while total > CACHE_BYTES and len(_cache) > 1:
            total -= len(_cache.pop(next(iter(_cache))))
    return data


# ---- Aislet's index of page titles, and the library on top of it ----------------------------------

MATCHES = 3000  # titles looked at for one word: far more than any page of results needs
POOL = 20       # pages read for a query of several words, to keep the ones whose text fits it best


class KiwixLibrary:
    """The .zim files the hub is told about (those in the laptop's library folder)."""

    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.lock = threading.Lock()
        self.visible: dict[str, tuple[int, str]] = {}  # path -> (number, title): the libraries that can be searched
        self.needs: set[str] = set()  # libraries that couldn't be read for want of an unpacker

    # The index is Aislet's own cache: if it's damaged or from another version, it's made again.
    @contextmanager
    def connect(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            db = self._open()
        except sqlite3.DatabaseError:
            for suffix in ("", "-wal", "-shm"):
                Path(f"{self.db_path}{suffix}").unlink(missing_ok=True)
            db = self._open()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    def _open(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.db_path, timeout=10)
        try:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT)")
            row = db.execute("SELECT value FROM meta WHERE key = 'schema'").fetchone()
            if not row:
                db.execute(
                    "CREATE TABLE zims(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, size INTEGER NOT NULL, "
                    "modified INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, articles INTEGER NOT NULL, "
                    "problem TEXT NOT NULL DEFAULT '')"
                )
                db.execute("INSERT INTO meta VALUES ('schema', ?)", (SCHEMA,))
                db.commit()
            elif row[0] != SCHEMA:
                raise sqlite3.DatabaseError("an index from another version")
            db.execute("SELECT count(*) FROM zims").fetchone()
            return db
        except sqlite3.DatabaseError:
            db.close()
            raise

    @staticmethod
    def _stamp(st: os.stat_result) -> tuple[int, int]:
        return st.st_size, st.st_mtime_ns // 1_000_000

    def books(self, found: list[tuple[Path, os.stat_result]]) -> dict[str, dict]:
        """What's known about each library file, for the list. Quick: opens no library."""
        with self.connect() as db:
            known = {r[0]: r for r in db.execute("SELECT path, size, modified, title, description, articles, problem, id FROM zims")}
        able = bool(unpacker())
        out, visible = {}, {}
        for path, st in found:
            row = known.get(str(path))
            if row and (row[1], row[2]) == self._stamp(st):
                if row[6]:
                    out[str(path)] = {"problem": row[6]}
                else:
                    out[str(path)] = {"title": row[3], "description": row[4], "articles": row[5], "searchable": True}
                    visible[str(path)] = (row[7], row[3])
            elif str(path) in self.needs and not able:
                out[str(path)] = {"problem": NEEDS_UNPACKER}
            else:
                out[str(path)] = {"pending": True}
        self.visible = visible
        return out

    def index(self, found: list[tuple[Path, os.stat_result]]) -> None:
        """Read the page titles of new and changed libraries, and forget libraries that have gone."""
        with self.lock:
            here = {str(p): st for p, st in found}
            with self.connect() as db:
                for number, path, size, modified in db.execute("SELECT id, path, size, modified FROM zims").fetchall():
                    st = here.get(path)
                    if st is None or self._stamp(st) != (size, modified):
                        db.execute(f"DROP TABLE IF EXISTS t{int(number)}")
                        db.execute("DELETE FROM zims WHERE id = ?", (number,))
                db.commit()
                known = {r[0] for r in db.execute("SELECT path FROM zims")}
                for path, st in here.items():
                    if path not in known:
                        self._read_one(db, Path(path), st)
                        db.commit()

    def _read_one(self, db: sqlite3.Connection, path: Path, st: os.stat_result) -> None:
        """One library's details and page titles. The titles go in a table of the library's own (so forgetting a
        library is dropping its table), numbered as in the file and without a second copy of their text."""
        size, modified = self._stamp(st)
        add = "INSERT OR REPLACE INTO zims(path, size, modified, title, description, articles, problem) VALUES (?, ?, ?, ?, ?, ?, ?)"
        number = 0
        try:
            number = db.execute(add, (str(path), size, modified, path.stem, "", 0, DAMAGED)).lastrowid
            with Zim(path) as zim:
                title, description, counter = zim.metas(["Title", "Description", "Counter"])
                title = title or path.stem
                counted = re.search(r"(?:^|;)text/html=(\d+)", counter)
                pages = 0

                def rows() -> Iterator[tuple[int, str]]:
                    nonlocal pages
                    for index, name, is_page in zim.titles():
                        pages += is_page
                        yield index, name

                db.execute(f"DROP TABLE IF EXISTS t{number}")
                try:
                    db.execute(f"CREATE VIRTUAL TABLE t{number} USING fts4(title, content=\"\", matchinfo=fts3, "
                               "tokenize=unicode61 \"remove_diacritics=1\")")
                except sqlite3.OperationalError:
                    db.execute(f"CREATE VIRTUAL TABLE t{number} USING fts4(title, content=\"\", matchinfo=fts3)")
                db.executemany(f"INSERT INTO t{number}(docid, title) VALUES (?, ?)", rows())
                db.execute("UPDATE zims SET title = ?, description = ?, articles = ?, problem = '' WHERE id = ?",
                           (title, description, int(counted.group(1)) if counted else pages, number))
            self.needs.discard(str(path))
        except NoUnpacker:
            # Not a fact about the file: don't remember it, so it's tried again once something can unpack it.
            db.rollback()
            db.execute(f"DROP TABLE IF EXISTS t{number}")
            self.needs.add(str(path))
        except (Damaged, OSError, sqlite3.DatabaseError):
            db.rollback()
            db.execute(f"DROP TABLE IF EXISTS t{number}")
            db.execute(add, (str(path), size, modified, path.stem, "", 0, DAMAGED))

    # ---- Finding pages ----

    @staticmethod
    def _match(db: sqlite3.Connection, number: int, expression: str) -> list[int]:
        """The entries of one library whose titles match."""
        try:
            return [r[0] for r in db.execute(f"SELECT docid FROM t{int(number)} WHERE t{int(number)} MATCH ? LIMIT ?",
                                             (expression, MATCHES))]
        except sqlite3.OperationalError:
            return []

    @staticmethod
    def _pages(zim: Zim, ranked: list[int], limit: int) -> list[tuple[Entry, int]]:
        """The pages these entries are or lead to, in order, each once, with the entry that led there."""
        out, seen = [], set()
        for index in ranked:
            entry = zim.follow(zim.entry(index))
            if not entry or entry.index in seen or entry.namespace != zim.content or not entry.mime.startswith("text/html"):
                continue
            seen.add(entry.index)
            out.append((entry, index))
            if len(out) >= limit:
                break
        return out

    def titles(self, paths: list[str], queries: list[str], limit: int) -> list[dict]:
        """Pages whose titles hold every word of a query: the query's own page first, then the shortest titles.
        A page found by another name for it ("Paracetamol" for a page called "Acetaminophen") is given that name."""
        out = []
        with self.connect() as db:
            for path in paths:
                known = self.visible.get(path)
                if not known:
                    continue
                number, book = known
                try:
                    with Zim(Path(path)) as zim:
                        for query in queries:
                            words = words_of(query)[:8]
                            if not words:
                                continue
                            names = {i: zim.title(i) for i in self._match(db, number, " ".join(_either(w) for w in _spellings(query)[:8]))}
                            ranked = sorted(names, key=lambda i: (words_of(names[i]) != words, len(names[i])))
                            for entry, index in self._pages(zim, ranked, limit):
                                out.append({"book": path, "bookTitle": book, "path": entry.path, "title": names[index]})
                except (Damaged, NoUnpacker, OSError):
                    continue  # a damaged or half-moved file: skip it this time
        return out

    def search(self, paths: list[str], query: str, limit: int, max_chars: int) -> list[dict]:
        """The pages that best fit the query, with their HTML cut to max_chars. Pages are found by the words in
        their titles, a rare word counting for more than a common one. When more are found than asked for, the
        likeliest are read, and the ones whose text holds the query's words come first.
        (The phone searches inside every page; the laptop only knows the titles until it reads a page.)"""
        asked = [s for s in _spellings(query) if len(fold(s)) > 1][:12]
        out = []
        if not asked:
            return out
        forms = {fold(s): _forms(s) for s in asked}  # each word asked for, and the endings it may have in a title
        opened: list[Zim] = []
        plans = []  # for each library: where it is, its name, its likeliest pages, and what its titles scored
        try:
            with self.connect() as db:
                for path in paths:
                    known = self.visible.get(path)
                    if not known:
                        continue
                    number, book = known
                    try:
                        zim = Zim(Path(path))
                    except (Damaged, OSError):
                        continue  # a damaged or half-moved file: skip it this time
                    opened.append(zim)
                    try:
                        matches = {word: self._match(db, number, " OR ".join(f'"{v}"' for v in sorted(variants)))
                                   for word, variants in forms.items()}
                        worth = {word: 3 / (1 + math.log10(max(len(found), 1))) for word, found in matches.items()}
                        scores: dict[int, float] = {}
                        for found in matches.values():
                            for index in found:
                                if index in scores:
                                    continue
                                has = set(words_of(zim.title(index)))
                                about = 2 if has and all(any(h in wanted for wanted in forms.values()) for h in has) else 0
                                scores[index] = sum(worth[w] for w, wanted in forms.items() if has & wanted) + about - len(has) * 0.1
                        ranked = sorted(scores, key=lambda i: -scores[i])
                        pool = self._pages(zim, ranked, max(limit, POOL) if len(forms) > 1 else limit)
                    except Damaged:
                        continue
                    plans.append((path, book, zim, pool, scores, worth))
            try:
                datas = iter(read_blobs([(zim, entry) for _, _, zim, pool, _, _ in plans for entry, _ in pool]))
            except (Damaged, NoUnpacker):
                return out
            for path, book, _zim, pool, scores, worth in plans:
                pages = [(scores[index], entry, page_html(data, max_chars))
                         for (entry, index), data in zip(pool, [next(datas) for _ in pool]) if data is not None]
                if len(pages) > limit:
                    def fit(page: tuple[float, Entry, str]) -> float:
                        text = page[2].lower()
                        there = [w for w, wanted in forms.items() if w in text or any(v in text for v in wanted)]
                        return page[0] + sum(worth[w] for w in there) + (4 if len(there) == len(forms) else 0)
                    pages.sort(key=fit, reverse=True)
                for rank, (_score, entry, html) in enumerate(pages[:limit]):
                    out.append({"book": path, "bookTitle": book, "path": entry.path, "title": entry.title, "rank": rank, "html": html})
        finally:
            for zim in opened:
                zim.close()
        return out

    def read(self, book: str, path: str, max_chars: int) -> str:
        """One page's HTML, cut to max_chars. Empty when there's no such page."""
        if book not in self.visible:
            return ""
        try:
            with Zim(Path(book)) as zim:
                entry = zim.find(zim.content, path)
                entry = zim.follow(entry) if entry else None
                if not entry or not entry.mime.startswith("text/html"):
                    return ""
                return page_html(zim.blobs([entry])[0], max_chars)
        except (Damaged, NoUnpacker, OSError):
            return ""


def _spellings(query: str) -> list[str]:
    """The words of a query, lower case, each once: plain letters and digits only, so nothing typed can change how
    the search works. Accents are kept here (Aislet's index drops only some of them), and dropped by fold()."""
    return list(dict.fromkeys(re.findall(r"[^\W_]+", unicodedata.normalize("NFC", query[:500].lower()))))


def _either(word: str) -> str:
    """A word as typed, or without its accents."""
    plain = fold(word)
    return f'"{word}"' if plain == word else f'("{word}" OR "{plain}")'


def _forms(word: str) -> set[str]:
    """A word and its plain plural or singular, so "burn" finds "Burns" (but not "Burnley")."""
    out = set()
    for w in {word, fold(word)}:
        out.add(w)
        if len(w) >= 4:
            out.update((w + "s", w + "es"))
            if w.endswith("es") and len(w) > 5:
                out.add(w[:-2])
            if w.endswith("s") and not w.endswith("ss"):
                out.add(w[:-1])
    return out
