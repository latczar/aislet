"""Your own files as an offline library: PDFs, ebooks (EPUB), text, Markdown and web pages (HTML).

Aislet only reads these files. It never changes, moves or deletes them: the text it reads goes into its
own search index (library-index.db in the hub's data folder), a cache it can rebuild at any time.

The phone does the same in modules/untethered-library (LibraryFiles.kt). Keep the limits and messages in step.
"""
from __future__ import annotations

import hashlib
import html
import os
import posixpath
import random
import re
import sqlite3
import threading
import time
import unicodedata
import zipfile
from contextlib import contextmanager
from pathlib import Path
from typing import Callable
from urllib.parse import unquote

FORMATS = {
    ".pdf": "pdf", ".epub": "epub",
    ".txt": "text", ".text": "text",
    ".md": "markdown", ".markdown": "markdown",
    ".html": "html", ".htm": "html", ".xhtml": "html",
}
# Documents people may expect to work: listed with a clear message instead of being silently ignored.
NOT_YET = {".doc", ".docx", ".odt", ".rtf", ".pages", ".mobi", ".azw", ".azw3", ".djvu"}

MAX_FILES = 2000            # files looked at in one pass
MAX_DEPTH = 3               # folders inside the library folder
MAX_TEXT_FILE = 20 << 20    # text, Markdown and HTML
MAX_BOOK_FILE = 300 << 20   # PDF and EPUB
MAX_PAGES = 3000
MAX_ENTRIES = 5000          # files inside an EPUB
MAX_CENTRAL = 4 << 20       # bytes of an EPUB's list of files: plenty for MAX_ENTRIES names
MAX_UNPACKED = 300 << 20    # an EPUB's contents, unpacked
MAX_ENTRY = 30 << 20        # one file inside an EPUB, unpacked
MAX_CHARS = 30_000_000      # text kept from one file
READ_SECONDS = 120
PASSAGE, MAX_PASSAGE = 700, 1200
MIN_SAMPLE = 160  # characters: a passage shorter than this has nothing in it to quiz on
SAMPLE_TRIES = 400  # the most passages `sample` looks at to find enough long ones (as in LibraryFiles.kt)
CANDIDATES = 400  # the most passages a search reads to pick the best from (as in LibraryFiles.kt)
MAX_QUERY = 5000  # a question's words, each in all its forms
SCHEMA = "1"


class Problem(Exception):
    """A file that can't be read, with a message for the person."""


def mb(n: int) -> str:
    return f"{n >> 20:,} MB"


# The words people see. Keep them the same on the phone.
EMPTY = "This file is empty."
NOT_TEXT = "This doesn't look like a text file."
NOT_PDF = "This isn't a PDF, or it's damaged."
NOT_EPUB = "This ebook is damaged, or isn't an EPUB."
DRM = "This ebook is copy-protected (DRM), so it can't be read."
NO_TEXT = "This file has no text to search."
PDF_NO_TEXT = "This PDF has no text to search. It may be scanned pages."
TOO_SLOW = "This file took too long to read. It may be very large or damaged."
UNREADABLE = "This file couldn't be opened. Check it isn't still downloading."
DAMAGED = "This file couldn't be read. It may be damaged."
STOPPED = "Aislet stopped while reading this file. It may be damaged, or too big for this computer."
# A file being read now. Saved before reading starts, so if the hub stops part-way, the file is shown with STOPPED
# afterwards instead of being read again (and stopping the hub again) on every refresh. Same as LibraryFiles.kt.
READING = "<reading>"
ZIM_ON_PC = "Kiwix libraries can only be searched on a phone for now."  # where there is no reader for them


def too_big(limit: int) -> str:
    return f"This file is too big to read (over {mb(limit)})."


def not_yet(ext: str) -> str:
    return f"Aislet can't read {ext} files yet. Save it as a PDF or text file instead."


# ---- Reading files ---------------------------------------------------------------------------

def decode(raw: bytes) -> str:
    if raw.startswith(b"\xef\xbb\xbf"):
        return raw[3:].decode("utf-8", "replace")
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16", "replace")
    if b"\x00" in raw[:8192]:
        raise Problem(NOT_TEXT)
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp1252", "replace")


# Hostile files can be built to make pattern matching take hours, so markup is read by a plain left-to-right
# scan (each character looked at a fixed number of times), and patterns only ever run on short, capped pieces.
_SKIP = {"script", "style", "noscript", "svg", "math", "nav", "footer", "button", "head", "template"}
_BLOCKS = {"p", "div", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6", "li", "ul", "ol", "dl", "dd", "dt", "tr",
           "table", "blockquote", "pre", "figcaption", "details", "summary"}
_NAME = re.compile(r"\s*(/?)\s*([A-Za-z][A-Za-z0-9:-]*)")
MAX_TAG = 4096  # longer "tags" are treated as text, not parsed


def _close_tag(markup: str, name: str, start: int) -> int:
    """Where `</name` starts (any case) at or after `start`, or -1."""
    j = markup.find("</", start)
    while j >= 0:
        if markup[j + 2:j + 2 + len(name)].lower() == name:
            return j
        j = markup.find("</", j + 2)
    return -1


def html_to_text(markup: str) -> str:
    """The readable text of a web page, with paragraphs kept apart (as src/library.ts does for Kiwix)."""
    out, i, n = [], 0, len(markup)
    while i < n:
        lt = markup.find("<", i)
        if lt < 0:
            out.append(markup[i:])
            break
        out.append(markup[i:lt])
        if markup.startswith("<!--", lt):
            end = markup.find("-->", lt + 4)
            i = n if end < 0 else end + 3
            out.append(" ")
            continue
        gt = markup.find(">", lt + 1)
        if gt < 0:
            break  # an unfinished tag: the rest isn't text
        m = _NAME.match(markup[lt + 1:min(gt, lt + 1 + 64)])
        name, closing = (m.group(2).lower(), bool(m.group(1))) if m else ("", False)
        i = gt + 1
        if gt - lt > MAX_TAG:
            continue
        if name in _SKIP and not closing and markup[gt - 1] != "/":
            end = _close_tag(markup, name, i)
            if end < 0:
                break
            close = markup.find(">", end)
            i = n if close < 0 else close + 1
            out.append(" ")
        elif name in ("br", "hr"):
            out.append("\n")
        elif name in _BLOCKS:
            out.append("\n\n")
        elif name in ("td", "th") and closing:
            out.append(" ")
    text = html.unescape("".join(out))
    text = re.sub(r"[ \t\u00a0]+", " ", text)
    text = re.sub(r" ?\n ?", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def first_heading(markup: str) -> str:
    """The first h1 to h3 in a chapter, to name it in answers."""
    m = re.search(r"<h[1-3]\b", markup, re.I)
    if not m:
        return ""
    gt = markup.find(">", m.end())
    end = re.compile(r"</h[1-3]\s*>", re.I).search(markup, gt + 1) if gt >= 0 else None
    if not end:
        return ""
    return re.sub(r"\s+", " ", html_to_text(markup[gt + 1:min(end.start(), gt + 1 + 2000)])).strip()[:120]


def markdown_sections(text: str) -> list[tuple[str, str]]:
    """Split at headings, so an answer can say which part of the file it used."""
    sections, heading, lines = [], "", []
    for line in text.splitlines():
        m = re.match(r"#{1,6}[ \t]+(.+)", line) if line.startswith("#") and len(line) <= 300 else None
        if m:
            if any(s.strip() for s in lines):
                sections.append((heading, "\n".join(lines)))
            heading, lines = m.group(1).rstrip("# \t")[:120], [line]
        else:
            lines.append(line)
    if any(s.strip() for s in lines):
        sections.append((heading, "\n".join(lines)))
    return sections


def tags(xml: str, name: str) -> list[str]:
    """Each `<name ...>` tag in an EPUB's index files (short ones only), found by a plain scan."""
    found, i, low = [], 0, f"<{name}"
    while True:
        lt = xml.find(low, i)
        if lt < 0:
            return found
        after = xml[lt + len(low):lt + len(low) + 1]
        gt = xml.find(">", lt)
        if gt < 0:
            return found
        if after in (" ", "\t", "\n", "\r", "/", ">") and gt - lt <= MAX_TAG:
            found.append(xml[lt:gt + 1])
        i = gt + 1


def attr(tag: str, key: str) -> str:
    m = re.search(r'(?<![\w:-])' + re.escape(key) + r'\s*=\s*"([^"]*)"', tag)
    return m.group(1) if m else ""


def read_bounded(z: zipfile.ZipFile, info: zipfile.ZipInfo, budget: list[int]) -> bytes:
    """One file from inside an EPUB, never trusting the sizes it claims (a "zip bomb" lies about them)."""
    with z.open(info) as f:
        data = f.read(MAX_ENTRY + 1)
    if len(data) > MAX_ENTRY:
        raise Problem("This ebook is too big when unpacked.")
    budget[0] -= len(data)
    if budget[0] < 0:
        raise Problem("This ebook is too big when unpacked.")
    return data


FONT_OBFUSCATION = {"http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"}


def check_zip_list(path: Path) -> None:
    """An EPUB's file count and the size of its list of files, from the zip's last bytes, before it's opened:
    opening a zip reads its whole list, which a hostile file can make millions of entries long."""
    with open(path, "rb") as f:
        size = f.seek(0, os.SEEK_END)
        f.seek(max(0, size - 22 - 65535))
        tail = f.read()
    at = tail.rfind(b"PK\x05\x06", 0, max(0, len(tail) - 18))  # the record is 22 bytes
    if at < 0:
        raise Problem(NOT_EPUB)
    # A ZIP64 record (for zips over 4 GB or 65,535 files) can claim any size: an EPUB never needs one.
    if at >= 20 and tail[at - 20:at - 16] == b"PK\x06\x07":
        raise Problem(NOT_EPUB)
    if int.from_bytes(tail[at + 10:at + 12], "little") > MAX_ENTRIES or int.from_bytes(tail[at + 12:at + 16], "little") > MAX_CENTRAL:
        raise Problem(f"This ebook has more than {MAX_ENTRIES:,} files inside.")


def read_epub(path: Path, started: float) -> tuple[str, list[tuple[str, str]]]:
    with open(path, "rb") as f:
        if f.read(4) != b"PK\x03\x04":
            raise Problem(NOT_EPUB)
    check_zip_list(path)
    try:
        z = zipfile.ZipFile(path)
    except (zipfile.BadZipFile, OSError):
        raise Problem(NOT_EPUB) from None
    with z:
        infos = z.infolist()
        if len(infos) > MAX_ENTRIES:
            raise Problem(f"This ebook has more than {MAX_ENTRIES:,} files inside.")
        by_name = {i.filename: i for i in infos}
        budget = [MAX_UNPACKED]

        def read(name: str) -> str:
            info = by_name.get(name)
            if info is None:
                raise Problem(NOT_EPUB)
            try:
                return decode(read_bounded(z, info, budget))
            except (zipfile.BadZipFile, RuntimeError, OSError, EOFError, ValueError) as e:  # damaged or password-protected
                if isinstance(e, Problem):
                    raise
                raise Problem(NOT_EPUB) from None

        if "META-INF/encryption.xml" in by_name:
            algorithms = {attr(t, "Algorithm") for t in tags(read("META-INF/encryption.xml"), "EncryptionMethod")}
            if algorithms - FONT_OBFUSCATION - {""}:
                raise Problem(DRM)
        rootfiles = [attr(t, "full-path") for t in tags(read("META-INF/container.xml"), "rootfile")]
        if not rootfiles or not rootfiles[0]:
            raise Problem(NOT_EPUB)
        opf_name = rootfiles[0]
        opf = read(opf_name)
        title = ""
        tm = re.search(r"<dc:title\b", opf, re.I)
        if tm:
            gt = opf.find(">", tm.end())
            end = re.compile(r"</dc:title\s*>", re.I).search(opf, gt + 1) if gt >= 0 else None
            if end:
                title = re.sub(r"\s+", " ", html_to_text(opf[gt + 1:min(end.start(), gt + 1 + 2000)])).strip()[:200]
        manifest = {}
        for item in tags(opf, "item"):
            if attr(item, "id") and attr(item, "href"):
                manifest[attr(item, "id")] = (attr(item, "href"), attr(item, "media-type"))
        base = posixpath.dirname(opf_name)
        order = []
        for ref in tags(opf, "itemref"):
            href, kind = manifest.get(attr(ref, "idref"), ("", ""))
            if href and ("html" in kind or href.lower().endswith((".html", ".htm", ".xhtml"))):
                order.append(posixpath.normpath(posixpath.join(base, unquote(href.split("#")[0]))))
        if not order:  # no reading order: take the pages in name order
            order = sorted(n for n in by_name if n.lower().endswith((".html", ".htm", ".xhtml")))
        sections = []
        for name in dict.fromkeys(order):
            if name not in by_name:
                continue
            if time.monotonic() - started > READ_SECONDS:
                raise Problem(TOO_SLOW)
            markup = read(name)
            text = html_to_text(markup)
            if text:
                sections.append((first_heading(markup), text))
        return title, sections


def read_file(path: Path, fmt: str, size: int, read_pdf: Callable[[Path], list[str]]) -> tuple[str, int, list[tuple[str, str]]]:
    """(title, parts, sections) for one file, where parts are pages, chapters or sections. Raises Problem."""
    started = time.monotonic()
    title = path.stem
    if fmt == "pdf":
        with open(path, "rb") as f:
            if b"%PDF-" not in f.read(1024):
                raise Problem(NOT_PDF)
        pages = read_pdf(path)
        sections = [(f"page {i}", t) for i, t in enumerate(pages, 1) if t.strip()]
        if not sections:
            raise Problem(PDF_NO_TEXT)
        return title, len(pages), sections
    if fmt == "epub":
        book_title, sections = read_epub(path, started)
        return book_title or title, len(sections), sections
    with open(path, "rb") as f:
        raw = f.read(MAX_TEXT_FILE + 1)
    if len(raw) > MAX_TEXT_FILE:
        raise Problem(too_big(MAX_TEXT_FILE))
    text = decode(raw)
    if fmt == "html":
        sections = [("", html_to_text(text))]
    elif fmt == "markdown":
        sections = markdown_sections(text)
    else:
        sections = [("", text)]
    sections = [(h, t) for h, t in sections if t.strip()]
    return title, len(sections), sections


def split_passages(text: str) -> list[str]:
    """Pieces of about PASSAGE characters, broken between paragraphs where possible."""
    out, current = [], ""
    for para in (p.strip() for p in re.split(r"\n\s*\n", text)):
        while len(para) > MAX_PASSAGE:
            cut = max(para.rfind(". ", PASSAGE // 2, MAX_PASSAGE) + 1, para.rfind(" ", PASSAGE // 2, MAX_PASSAGE))
            if cut <= 0:
                cut = MAX_PASSAGE
            if current:
                out.append(current)
                current = ""
            out.append(para[:cut].strip())
            para = para[cut:].strip()
        if not para:
            continue
        if current and len(current) + len(para) + 2 > MAX_PASSAGE:
            out.append(current)
            current = ""
        current = f"{current}\n\n{para}" if current else para
        if len(current) >= PASSAGE:
            out.append(current)
            current = ""
    if current:
        out.append(current)
    return out


def file_hash(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fold(text: str) -> str:
    """Lower case without accents, so "cafe" finds "Café"."""
    return "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))


def words_in(text: str) -> list[str]:
    return re.findall(r"[^\W_]+", fold(text))


def query_terms(query: str) -> list[tuple[str, ...]]:
    """What to look for: each word with the other forms it may be written in, as the app sends them ("egg|eggs
    wifi|wi+fi", see fileQuery in src/library.ts). Plain words only, so nothing in a question can change how the
    search works."""
    terms = []
    for word in query[:MAX_QUERY].split():
        forms = tuple(dict.fromkeys(f for f in (" ".join(words_in(form)) for form in word.split("|")[:30]) if len(f) > 1))
        if forms and forms not in terms:
            terms.append(forms)
    return terms[:12]


def holder(text: str):
    """A way to ask whether a text has a word in any of its forms. A form may be two words ("wi fi")."""
    words = words_in(text)
    have = set(words)
    line = f" {' '.join(words)} "
    return lambda term: any(form in have if " " not in form else f" {form} " in line for form in term)


def one_slip(typed: str, word: str) -> bool:
    """Whether one slip in typing makes one of these the other: a letter wrong, missed out, added, or two swapped."""
    i = 0
    while i < min(len(typed), len(word)) and typed[i] == word[i]:
        i += 1
    a, b = typed[i:], word[i:]
    return a != b and (a[1:] == b[1:] or a[1:] == b or a == b[1:] or (a[:2] == b[:2][::-1] and a[2:] == b[2:]))


# ---- The library -------------------------------------------------------------------------------

class FileLibrary:
    """Files in `roots`, read into a search index at `db_path`. Only `index()` reads file contents."""

    def __init__(self, db_path: Path, roots: list[Path], read_pdf: Callable[[Path], list[str]], kiwix_here: bool = False, kiwix=None):
        self.db_path = db_path
        self.roots = roots
        self.read_pdf = read_pdf
        self.kiwix_here = kiwix_here  # True where .zim files are handled elsewhere (the phone)
        self.kiwix = kiwix  # the laptop's reader of .zim files (pc/kiwix.py); without one they are only listed
        self.index_lock = threading.Lock()
        self.visible: set[int] = set()  # documents in the last look at the folders: only these are searched
        self.reading_now = ""  # the file being read now, if any

    # The index is Aislet's own cache: if it's damaged or from another version, it's rebuilt.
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
            if not row or row[0] != SCHEMA:
                db.executescript("DROP TABLE IF EXISTS docs; DROP TABLE IF EXISTS passages;")
                db.execute(
                    "CREATE TABLE docs(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, size INTEGER NOT NULL, "
                    "modified INTEGER NOT NULL, hash TEXT NOT NULL, format TEXT NOT NULL, title TEXT NOT NULL, "
                    "parts INTEGER NOT NULL, problem TEXT NOT NULL DEFAULT '', same_as INTEGER)"
                )
                try:
                    db.execute("CREATE VIRTUAL TABLE passages USING fts4(doc, section, text, notindexed=doc, tokenize=unicode61 \"remove_diacritics=1\")")
                except sqlite3.OperationalError:
                    db.execute("CREATE VIRTUAL TABLE passages USING fts4(doc, section, text, notindexed=doc)")
                db.execute("INSERT OR REPLACE INTO meta VALUES ('schema', ?)", (SCHEMA,))
                db.commit()
            db.execute("SELECT count(*) FROM docs").fetchone()
            try:
                db.execute("CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts4aux(passages)")  # every word in the index, for near()
            except sqlite3.OperationalError:
                pass  # near() then finds nothing
            return db
        except sqlite3.DatabaseError:
            db.close()
            raise

    def scan(self) -> tuple[list[tuple[Path, os.stat_result, str]], int]:
        """Files in the library folders: (path, details, extension), and how many more were left out.
        Hidden files and links are skipped, so nothing outside the folders is read."""
        found, skipped = [], 0

        def walk(folder: Path, depth: int) -> None:
            nonlocal skipped
            try:
                with os.scandir(folder) as listing:
                    entries = sorted(listing, key=lambda e: e.name.lower())
            except OSError:
                return
            for e in entries:
                if e.name.startswith((".", "~$")) or e.is_symlink():
                    continue
                if e.is_dir(follow_symlinks=False):
                    if depth < MAX_DEPTH:
                        walk(Path(e.path), depth + 1)
                    continue
                ext = os.path.splitext(e.name)[1].lower()
                if ext not in FORMATS and ext not in NOT_YET and not (ext == ".zim" and not self.kiwix_here):
                    continue
                if len(found) >= MAX_FILES:
                    skipped += 1
                    continue
                try:
                    found.append((Path(e.path), e.stat(follow_symlinks=False), ext))
                except OSError:
                    continue

        for root in self.roots:
            walk(root, 0)
        return found, skipped

    def books(self) -> dict:
        """Every file found, with what's known about it. Quick: reads no file contents."""
        found, skipped = self.scan()
        with self.connect() as db:
            known = {r[0]: r for r in db.execute(
                "SELECT path, size, modified, format, title, parts, problem, same_as, id FROM docs")}
            titles = {r[8]: r[4] for r in known.values()}
        zims = self.kiwix.books([(p, st) for p, st, ext in found if ext == ".zim"]) if self.kiwix else {}
        books, visible = [], set()
        for path, st, ext in found:
            book = {"path": str(path), "title": path.stem, "description": "", "articles": 0, "size": st.st_size,
                    "searchable": False, "format": FORMATS.get(ext, ext.lstrip("."))}
            row = known.get(str(path))
            if ext in NOT_YET:
                book["problem"] = not_yet(ext)
            elif ext == ".zim" and self.kiwix:
                book.update(zims.get(str(path), {"pending": True}))
            elif ext == ".zim":
                book["problem"] = ZIM_ON_PC
            elif row and row[1] == st.st_size and row[2] == st.st_mtime_ns // 1_000_000:
                book.update(title=row[4], articles=row[5])
                if row[6] == READING and self.reading_now == str(path):
                    book["pending"] = True
                elif row[6] == READING:
                    book["problem"] = STOPPED
                elif row[6]:
                    book["problem"] = row[6]
                elif row[7] is not None:
                    book["sameAs"] = titles.get(row[7], "another file")
                else:
                    book["searchable"] = True
                    visible.add(row[8])
            else:
                book["pending"] = True
            books.append(book)
        self.visible = visible
        return {"books": books, "skipped": skipped}

    def index(self) -> dict:
        """Read new and changed files into the index, and forget ones that have gone. One pass at a time."""
        with self.index_lock:
            found, _ = self.scan()
            here = {str(p): (st, ext) for p, st, ext in found if ext in FORMATS}
            with self.connect() as db:
                # Forget files that have gone or changed, and copies of them: those still here are read again.
                for doc_id, path, size, modified in db.execute("SELECT id, path, size, modified FROM docs").fetchall():
                    st = here.get(path, (None,))[0]
                    if st is None and os.path.exists(path):
                        continue  # still there, just past the file limit this time
                    if st is None or st.st_size != size or st.st_mtime_ns // 1_000_000 != modified:
                        self._forget(db, doc_id)
                db.commit()
                known = {r[0] for r in db.execute("SELECT path FROM docs")}
                for path_str, (st, ext) in here.items():
                    if path_str not in known:
                        self._read_one(db, Path(path_str), st.st_size, st.st_mtime_ns // 1_000_000, FORMATS[ext])
                        db.commit()
            if self.kiwix:
                self.kiwix.index([(p, st) for p, st, ext in found if ext == ".zim"])
        return self.books()

    @staticmethod
    def _forget(db: sqlite3.Connection, doc_id: int) -> None:
        """Drop a file from the index, with any copies of it (they're read again if still there)."""
        copies = [r[0] for r in db.execute("SELECT id FROM docs WHERE same_as = ?", (doc_id,))]
        db.execute("DELETE FROM passages WHERE doc = ?", (doc_id,))
        db.execute("DELETE FROM docs WHERE id = ?", (doc_id,))
        for copy_id in copies:
            FileLibrary._forget(db, copy_id)

    def _read_one(self, db: sqlite3.Connection, path: Path, size: int, modified: int, fmt: str) -> None:
        title, parts, problem, digest, same_as, sections, doc_id = path.stem, 0, "", "", None, [], None
        limit = MAX_BOOK_FILE if fmt in ("pdf", "epub") else MAX_TEXT_FILE
        try:
            if size == 0:
                raise Problem(EMPTY)
            if size > limit:
                raise Problem(too_big(limit))
            digest = file_hash(path)
            twin = db.execute("SELECT id, parts FROM docs WHERE hash = ? AND problem = '' AND same_as IS NULL",
                              (digest,)).fetchone()
            if twin:  # the same file is already here: search it once, but keep this file's own name
                same_as, parts = twin
            else:
                doc_id = db.execute(  # saved now (see READING)
                    "INSERT INTO docs(path, size, modified, hash, format, title, parts, problem, same_as) VALUES (?,?,?,?,?,?,?,?,?)",
                    (str(path), size, modified, digest, fmt, title, 0, READING, None),
                ).lastrowid
                db.commit()
                self.reading_now = str(path)
                title, parts, sections = read_file(path, fmt, size, self.read_pdf)
                if not sections:
                    raise Problem(NO_TEXT)
        except Problem as e:
            problem = str(e)
        except OSError:
            problem = UNREADABLE
        except Exception:  # anything else odd in one file never stops the others being read
            problem = DAMAGED
        finally:
            self.reading_now = ""
        if doc_id is None:
            doc_id = db.execute(
                "INSERT INTO docs(path, size, modified, hash, format, title, parts, problem, same_as) VALUES (?,?,?,?,?,?,?,?,?)",
                (str(path), size, modified, digest, fmt, title, parts, problem, same_as),
            ).lastrowid
        else:
            db.execute("UPDATE docs SET title = ?, parts = ?, problem = ? WHERE id = ?", (title, parts, problem, doc_id))
        kept = 0
        for section, text in sections:
            for passage in split_passages(text):
                if kept + len(passage) > MAX_CHARS:
                    return
                kept += len(passage)
                db.execute("INSERT INTO passages(doc, section, text) VALUES (?,?,?)", (doc_id, section, passage))

    def search(self, query: str, limit: int, title: str = "") -> list[dict]:
        """The passages that best match, as library pages (see LibraryPage in src/library.ts): those holding the most of
        the question's words, and among equals those holding the rarer ones."""
        terms = query_terms(query)
        visible = self.visible
        if not terms or not visible:
            return []
        rows: dict[int, tuple] = {}
        with self.connect() as db:
            rare = {}  # each word that's in the library: 1 when one passage holds it, near 0 when most do
            for t in terms:
                held = db.execute("SELECT count(*) FROM passages WHERE passages MATCH ?", (self._any_form(t),)).fetchone()[0]
                if held:
                    rare[t] = 1 / held
            names = [(doc, name) for doc, name in db.execute("SELECT id, title FROM docs") if doc in visible]
            if title:
                # One file's own search looks in that file only: picked afterwards from every file's best, its
                # passages could all be crowded out by other files'.
                looks = [[doc for doc, name in names if name == title]]
            else:
                # The index doesn't hold file names, so files with one of the words in their name get a look of their own.
                looks = [None, [doc for doc, name in names if any(map(holder(name), terms))]]
            for docs in looks:
                for r in self._holding(db, rare, docs):
                    if r[1] in visible:
                        rows[r[0]] = r

        def order(r: tuple) -> tuple:
            has = holder(f"{r[4]} {r[2]} {r[3]}")
            held = [t for t in terms if has(t)]
            return -len(held), -sum(rare.get(t, 1) for t in held), r[0]

        return [{"book": r[5], "bookTitle": r[4], "path": f"#{r[0]}", "title": r[2], "rank": i, "text": r[3]}
                for i, r in enumerate(sorted(rows.values(), key=order)[:limit])]

    def near(self, words: list[str]) -> dict[str, str]:
        """For each word that isn't in any file, the commonest one that is and is one slip in typing away (or its
        plural is). The first letter is taken as right, so only that part of the list of words is read."""
        out = {}
        try:
            with self.connect() as db:
                for typed in words[:12]:
                    word = fold(typed)
                    if len(word) < 4 or words_in(word) != [word]:
                        continue
                    if db.execute("SELECT 1 FROM words WHERE term = ? AND col = '*'", (word,)).fetchone():
                        continue
                    close = [(held, term) for term, held in db.execute(
                        "SELECT term, documents FROM words WHERE term >= ? AND term < ? AND col = '*'", (word[0], word[0] + "\U0010ffff"))
                        if one_slip(word, term) or (term.endswith("s") and one_slip(word, term[:-1]))]
                    if close:
                        out[typed] = max(close)[1]
        except sqlite3.OperationalError:
            pass  # this SQLite can't list the index's words: nothing is suggested
        return out

    @staticmethod
    def _any_form(term: tuple[str, ...]) -> str:
        return " OR ".join(f'"{form}"' for form in term)

    @staticmethod
    def _holding(db: sqlite3.Connection, rare: dict[tuple[str, ...], float], docs: list[int] | None) -> list[tuple]:
        """The passages holding the most of these words, rarer words first among equals, from every file or only `docs`.
        Counted from the index alone, so a big library costs little and the order files were read in doesn't matter:
        taking the first few hundred matches instead left out every file read later."""
        if not rare or docs == []:
            return []
        within = "" if docs is None else f" AND CAST(doc AS INTEGER) IN ({','.join(map(str, docs))})"
        each = " UNION ALL ".join(f"SELECT rowid AS id, {r!r} AS rare FROM passages WHERE passages MATCH ?{within}" for r in rare.values())
        return db.execute(
            "SELECT passages.rowid, CAST(passages.doc AS INTEGER), passages.section, passages.text, docs.title, docs.path "
            f"FROM (SELECT id FROM ({each}) GROUP BY id ORDER BY count(*) DESC, sum(rare) DESC, id LIMIT {CANDIDATES}) AS best "
            "CROSS JOIN passages ON passages.rowid = best.id JOIN docs ON docs.id = CAST(passages.doc AS INTEGER)",
            [FileLibrary._any_form(t) for t in rare],
        ).fetchall()

    def sample(self, limit: int, title: str = "") -> list[dict]:
        """A few passages picked at random, as library pages: what "Quiz me" asks about. From one file when its
        title is given. Short scraps (a heading, a page number) are left out: there's nothing in them to ask."""
        visible = self.visible
        if not visible:
            return []
        out: list[dict] = []
        with self.connect() as db:
            docs = {r[0]: (r[1], r[2]) for r in db.execute("SELECT id, title, path FROM docs")}
            wanted = {i for i in visible if i in docs and (not title or docs[i][0] == title)}
            # Only the row numbers are read here, not the text, so a big library costs little.
            ids = [r[0] for r in db.execute("SELECT rowid, CAST(doc AS INTEGER) FROM passages") if r[1] in wanted]
            random.shuffle(ids)
            # Short scraps are skipped, so more rows are tried than are wanted: up to SAMPLE_TRIES, so a file that is
            # mostly headings still gives its few real passages.
            for rowid in ids[:SAMPLE_TRIES]:
                r = db.execute("SELECT CAST(doc AS INTEGER), section, text FROM passages WHERE rowid = ?", (rowid,)).fetchone()
                if not r or r[0] not in docs or len(r[2] or "") < MIN_SAMPLE:
                    continue
                doc_title, path = docs[r[0]]
                out.append({"book": path, "bookTitle": doc_title, "path": f"#{rowid}", "title": r[1] or "", "rank": len(out), "text": r[2]})
                if len(out) >= limit:
                    break
        return out

    def has(self, path: str) -> bool:
        """Whether a file is one of the library's own: the only files the hub opens in another app."""
        with self.connect() as db:
            return db.execute("SELECT 1 FROM docs WHERE path = ?", (path,)).fetchone() is not None

    def read(self, path: str, start: int, limit: int, at: int = 0) -> dict:
        """One file's text in the order it was written, a page of passages at a time: what the reader shows.
        `at` is a passage's own number (the "#12" a search or a quiz gave), to start at that passage; otherwise the
        page starts `start` passages in. Says where the page starts and how many passages the file has, so the
        reader knows how far through it is. As in LibraryFiles.kt."""
        none = {"pages": [], "start": 0, "total": 0}
        with self.connect() as db:
            doc = db.execute("SELECT id, title FROM docs WHERE path = ? AND problem = '' AND same_as IS NULL", (path,)).fetchone()
            if not doc or doc[0] not in self.visible:
                return none
            # A file's passages were saved one after another, so their row numbers run in reading order.
            ids = [r[0] for r in db.execute("SELECT rowid FROM passages WHERE CAST(doc AS INTEGER) = ? ORDER BY rowid", (doc[0],))]
            if not ids:
                return none
            first = ids.index(at) if at > 0 and at in ids else start
            first = max(0, min(first, len(ids) - 1))
            pages = []
            for i in range(first, min(len(ids), first + limit)):
                r = db.execute("SELECT section, text FROM passages WHERE rowid = ?", (ids[i],)).fetchone()
                if r:
                    pages.append({"book": path, "bookTitle": doc[1], "path": f"#{ids[i]}", "title": r[0] or "", "rank": i, "text": r[1] or ""})
        return {"pages": pages, "start": first, "total": len(ids)}
