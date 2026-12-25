"""Tests for pc/kiwix.py: Kiwix .zim libraries on the laptop.

Run from the project folder:  python pc/tests/kiwix_test.py

Everything happens in a temporary folder with made-up libraries, written here in the .zim format (plus the made-up
one the phone checks use, which is packed with Zstandard). The most important checks: a library is never changed,
and a damaged or hostile file is refused cleanly.
"""
from __future__ import annotations

import hashlib
import lzma
import os
import shutil
import struct
import sys
import tempfile
import time
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="aislet-kiwix-test-"))
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import kiwix    # noqa: E402
import library  # noqa: E402

ROOT = TMP / "Libraries"
ROOT.mkdir(parents=True)
results: list[tuple[bool, str]] = []


def check(ok: bool, name: str, detail: object = "") -> None:
    results.append((bool(ok), name))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f": {detail}"))


# ---- A made-up library, written in the .zim format ------------------------------------------------

def page(title: str, text: str) -> bytes:
    return (f"<!DOCTYPE html><html><head><title>{title}</title><script>var hidden = 'SECRET-SCRIPT';</script>"
            f"<style>.x {{ color: red }}</style></head><body><!-- SECRET-COMMENT --><h1>{title}</h1><p>{text}</p>"
            f"<SCRIPT>more('SECRET-SCRIPT')</SCRIPT></body></html>").encode("utf-8")


def make_zim(entries: list[tuple], how: int = 1, per_part: int = 2, version: tuple[int, int] = (6, 3)) -> bytes:
    """entries: (namespace, path, title, kind, data) for a page or file, (namespace, path, title, None, (namespace, path))
    for a redirect. how: 1 = not packed, 4 = LZMA."""
    entries = sorted(entries, key=lambda e: e[0].encode() + e[1].encode())
    where = {(e[0], e[1]): i for i, e in enumerate(entries)}
    kinds = sorted({e[3] for e in entries if e[3]})
    mime_list = b"".join(k.encode() + b"\0" for k in kinds) + b"\0"
    blobs = [e[4] for e in entries if e[3]]
    parts = [blobs[i:i + per_part] for i in range(0, len(blobs), per_part)]
    dirents, n = [], 0
    for ns, path, title, kind, data in entries:
        names = path.encode() + b"\0" + title.encode() + b"\0"
        if kind is None:
            dirents.append(struct.pack("<HBBII", 0xFFFF, 0, ord(ns), 0, where.get(data, 0xFFFFFF)) + names)
        else:
            dirents.append(struct.pack("<HBBIII", kinds.index(kind), 0, ord(ns), 0, n // per_part, n % per_part) + names)
            n += 1
    packed = []
    for blobs_here in parts:
        offsets = [4 * (len(blobs_here) + 1)]
        for b in blobs_here:
            offsets.append(offsets[-1] + len(b))
        body = struct.pack(f"<{len(offsets)}I", *offsets) + b"".join(blobs_here)
        packed.append(bytes([how]) + (lzma.compress(body) if how == 4 else body))
    mime_pos = 80
    at = mime_pos + len(mime_list)
    dirent_pos = []
    for d in dirents:
        dirent_pos.append(at)
        at += len(d)
    path_ptr = at
    title_ptr = path_ptr + 8 * len(entries)
    cluster_ptr = title_ptr + 4 * len(entries)
    at = cluster_ptr + 8 * len(packed)
    cluster_pos = []
    for c in packed:
        cluster_pos.append(at)
        at += len(c)
    header = struct.pack("<IHH16sIIQQQQIIQ", kiwix.MAGIC, version[0], version[1], b"made-up-library!", len(entries), len(packed),
                         path_ptr, title_ptr, cluster_ptr, mime_pos, 0xFFFFFFFF, 0xFFFFFFFF, at)
    by_title = sorted(range(len(entries)), key=lambda i: entries[i][2])
    body = (header + mime_list + b"".join(dirents) + struct.pack(f"<{len(entries)}Q", *dirent_pos)
            + struct.pack(f"<{len(entries)}I", *by_title) + struct.pack(f"<{len(packed)}Q", *cluster_pos) + b"".join(packed))
    return body + hashlib.md5(body).digest()


HTML, TEXT = "text/html", "text/plain"
CAMPING = [
    ("C", "Zephyr_stove", "Zephyr stove", HTML, page("Zephyr stove", "The made-up Zephyr stove boils a litre in 4 minutes.")),
    ("C", "Burns", "Burns", HTML, page("Burns", "Cool a made-up burn under running water for 20 minutes.")),
    ("C", "Burnley_hill", "Burnley hill", HTML, page("Burnley hill", "A made-up hill that has nothing to do with burns.")),
    ("C", "Quillberry_jam", "Quillberry jam", HTML, page("Quillberry jam", "Quillberry jam keeps for 9 weeks.")),
    ("C", "Café_Ysolde", "Café Ysolde", HTML, page("Café Ysolde", "The made-up café opens at 7.")),
    ("C", "Чайник", "Чайник", HTML, page("Чайник", "Выдуманный чайник кипит за 3 минуты.")),
    ("C", "Tent_pegs", "Tent pegs", HTML, page("Tent pegs", "Carry 12 pegs. " + "Filler sentence. " * 400)),
    ("C", "Camp_cooker", "Camp cooker", None, ("C", "Zephyr_stove")),
    ("C", "Loop_one", "Loop one", None, ("C", "Loop_two")),
    ("C", "Loop_two", "Loop two", None, ("C", "Loop_one")),
    ("C", "Nowhere", "Nowhere", None, ("C", "Missing")),
    ("C", "pic.png", "Stove picture", "image/png", b"\x89PNG made-up"),
    ("M", "Title", "", TEXT, "Made-up Camping Guide".encode()),
    ("M", "Description", "", TEXT, "Invented pages for Aislet's tests".encode()),
    ("M", "Counter", "", TEXT, b"image/png=1;text/html=7"),
]


def write(name: str, data: bytes) -> Path:
    p = ROOT / name
    p.write_bytes(data)
    return p


def snapshot() -> dict[str, tuple[str, int, int]]:
    return {p.name: (hashlib.sha256(p.read_bytes()).hexdigest(), p.stat().st_size, p.stat().st_mtime_ns) for p in sorted(ROOT.iterdir())}


camping = write("Camping.zim", make_zim(CAMPING))
old = write("Old guide.zim", make_zim(
    [("A" if e[0] == "C" else e[0], e[1], e[2], e[3], ("A", e[4][1]) if e[3] is None else e[4]) for e in CAMPING if e[0] != "M"]
    + [("M", "Title", "", TEXT, b"Old Guide")], how=4, version=(5, 0)))
good = camping.read_bytes()

# Damaged and hostile files: each must be refused, not crash the hub or read outside itself.
write("Not a library.zim", b"ZIM")
write("Empty.zim", b"")
write("Cut short.zim", good[:len(good) // 2])
write("Wrong start.zim", b"\x00\x00\x00\x00" + good[4:])
write("Too many pages.zim", good[:24] + struct.pack("<I", 0xFFFFFFF0) + good[28:])
write("Lists past the end.zim", good[:32] + struct.pack("<Q", 1 << 60) + good[40:])
write("Parts past the end.zim", good[:48] + struct.pack("<Q", 1 << 60) + good[56:])
bad_part = bytearray(good)
part_list = struct.unpack_from("<Q", good, 48)[0]
struct.pack_into("<Q", bad_part, part_list, len(good) + 5000)  # the first part "starts" after the end of the file
write("Part outside.zim", bytes(bad_part))
write("Random.zim", hashlib.sha256(b"made-up").digest() * 400)
ODD = ["Not a library.zim", "Empty.zim", "Cut short.zim", "Wrong start.zim", "Too many pages.zim", "Lists past the end.zim",
       "Parts past the end.zim", "Random.zim"]

fixture = HERE.parent.parent / "e2e" / "phone" / "fixtures" / "e2e-library.zim"
if fixture.exists():
    shutil.copy2(fixture, ROOT / "Packed.zim")
before = snapshot()

# ---- Through the laptop's library, as the hub uses it ----------------------------------------------

reader = kiwix.KiwixLibrary(TMP / "appdata" / "kiwix.db")
lib = library.FileLibrary(TMP / "appdata" / "index.db", [ROOT], lambda p: [], kiwix=reader)


def books() -> dict[str, dict]:
    return {Path(b["path"]).name: b for b in lib.books()["books"]}


first = books()
check(all(b.get("pending") and b["format"] == "zim" for b in first.values()), "new libraries wait to be read", first)
started = time.time()
lib.index()
took = time.time() - started
listed = books()
c = listed["Camping.zim"]
check(c["title"] == "Made-up Camping Guide" and c["description"] == "Invented pages for Aislet's tests" and c["articles"] == 7
      and c["searchable"] and not c.get("problem") and not c.get("pending"), "a library is listed with its name, description and pages", c)
check(listed["Old guide.zim"]["title"] == "Old Guide" and listed["Old guide.zim"]["articles"] == 7 and listed["Old guide.zim"]["searchable"],
      "an older library (LZMA, pages under A) is read, and its pages counted when it doesn't say", listed["Old guide.zim"])
for name in ODD:
    check(listed[name].get("problem") == kiwix.DAMAGED and not listed[name]["searchable"], f"refused cleanly: {name}", listed[name])
check(took < 20, "reading the made-up libraries is quick", took)

path = str(camping)
both = [path, str(ROOT / "Old guide.zim")]


def titles(query: str, where: list[str] | None = None, limit: int = 3) -> list[tuple[str, str]]:
    return [(t["title"], t["path"]) for t in reader.titles(where or [path], [query], limit)]


def found(query: str, where: list[str] | None = None, limit: int = 5) -> list[str]:
    return [p["title"] for p in reader.search(where or [path], query, limit, 60000)]


check(titles("zephyr stove") == [("Zephyr stove", "Zephyr_stove")], "a page is found by its title", titles("zephyr stove"))
check(titles("camp cooker") == [("Camp cooker", "Zephyr_stove")], "another name for a page leads to it, and is the name given", titles("camp cooker"))
check(titles("cafe ysolde") == [("Café Ysolde", "Café_Ysolde")] and titles("CAFÉ") == [("Café Ysolde", "Café_Ysolde")],
      "accents and capitals don't matter", (titles("cafe ysolde"), titles("CAFÉ")))
check(titles("чайник") == [("Чайник", "Чайник")], "titles in other alphabets are found", titles("чайник"))
check(titles("stove picture") == [] and titles("loop one") == [] and titles("nowhere") == [], "pictures and redirects that lead nowhere aren't pages")
check(titles("title") == [] and titles("counter") == [], "a library's own details aren't pages")
check(found("how treat burn")[:1] == ["Burns"] and "Burnley hill" not in found("burn"), '"burn" finds "Burns" but not "Burnley"', found("how treat burn"))
check(found("zephyr stove jam")[:2] == ["Zephyr stove", "Quillberry jam"], "the title sharing most words comes first", found("zephyr stove jam"))
check(found("camp cooker") == ["Zephyr stove"], "a search follows another name to the page, once", found("camp cooker"))
check(found("zzzz") == [] and found("") == [] and found('" OR 1 --') == [], "nothing found is nothing returned, whatever is typed")
check(found("burns", both) == ["Burns", "Burns"], "several libraries are searched together", found("burns", both))

hit = reader.search([path], "zephyr stove", 5, 60000)[0]
check(hit["book"] == path and hit["bookTitle"] == "Made-up Camping Guide" and hit["path"] == "Zephyr_stove" and hit["rank"] == 0, "a found page says where it's from", hit)
check("boils a litre in 4 minutes" in hit["html"] and "SECRET" not in hit["html"] and "<title>" not in hit["html"],
      "a page comes without its head, scripts, styles and comments", hit["html"])
check(reader.read(path, "Camp_cooker", 60000) == reader.read(path, "Zephyr_stove", 60000) != "", "a page can be read by another of its names")
check(len(reader.read(path, "Tent_pegs", 500)) == 500 and len(reader.search([path], "tent pegs", 1, 300)[0]["html"]) == 300, "a long page is cut to length")
check("Cool a made-up burn" in reader.read(str(ROOT / "Old guide.zim"), "Burns", 60000), "an LZMA-packed page is read")
check(reader.read(path, "pic.png", 60000) == "" and reader.read(path, "Missing", 60000) == "" and reader.read(path, "Loop_one", 60000) == ""
      and reader.read(path, "../Camping.zim", 60000) == "", "only pages can be read")

outside = TMP / "Outside.zim"
outside.write_bytes(good)
check(reader.read(str(outside), "Burns", 60000) == "" and reader.search([str(outside)], "burns", 5, 60000) == []
      and reader.titles([str(outside)], ["burns"], 3) == [], "a file outside the library folder is never read, even a real library")
check(reader.search([str(ROOT / "Random.zim")], "burns", 5, 60000) == [] and reader.read(str(ROOT / "Cut short.zim"), "Burns", 60000) == "",
      "a damaged library is never searched or read")
holed = str(ROOT / "Part outside.zim")  # its first part (two pages) points past the end of the file; the rest is whole
check(listed["Part outside.zim"]["searchable"] and reader.read(holed, "Burns", 60000) == "" and "4 minutes" in reader.read(holed, "Zephyr_stove", 60000)
      and found("burns zephyr stove", [holed]) == ["Zephyr stove"], "a library with one bad part still gives its other pages, and nothing from outside itself",
      found("burns zephyr stove", [holed]))

# Zstandard, as real libraries are packed: the made-up library the phone checks use.
if not fixture.exists():
    print("SKIP the Zstandard checks: e2e/phone/fixtures/e2e-library.zim isn't here")
elif not kiwix.unpacker():
    check(listed["Packed.zim"].get("problem") == kiwix.NEEDS_UNPACKER, "without Python 3.14 or Node.js, a packed library says what it needs", listed["Packed.zim"])
    print("SKIP reading the packed library: this computer has neither Python 3.14 nor Node.js 22.15")
else:
    packed = str(ROOT / "Packed.zim")
    p = listed["Packed.zim"]
    check(p["searchable"] and p["title"] == "E2E Test Library" and p["articles"] == 3, f"a Zstandard-packed library is listed ({kiwix.unpacker().split(':')[0]})", p)
    got = reader.search([packed], "lumen lantern", 3, 60000)
    check(len(got) == 1 and "42 hours" in got[0]["html"], "and its pages are found and read", [g["title"] for g in got])
    # With nothing to unpack it, the library says what it needs, and is read once there is something.
    again = kiwix.KiwixLibrary(TMP / "appdata" / "kiwix2.db")
    lib2 = library.FileLibrary(TMP / "appdata" / "index2.db", [ROOT], lambda p: [], kiwix=again)
    real = kiwix._unpacker
    kiwix._unpacker, kiwix._unpacker_checked = "", time.time()
    kiwix._cache.clear()
    without = {Path(b["path"]).name: b for b in lib2.index()["books"]}
    check(without["Packed.zim"].get("problem") == kiwix.NEEDS_UNPACKER and without["Camping.zim"]["searchable"],
          "without Python 3.14 or Node.js, a packed library says what it needs, and the others still work", without["Packed.zim"])
    kiwix._unpacker = real
    after = {Path(b["path"]).name: b for b in lib2.books()["books"]}
    check(after["Packed.zim"].get("pending"), "once something can unpack it, it waits to be read again", after["Packed.zim"])
    check({Path(b["path"]).name: b for b in lib2.index()["books"]}["Packed.zim"]["searchable"], "and is read")

check(snapshot() == before, "no library was changed: every file is the same, byte for byte and by date")

# A library that changes is read again; one that goes is forgotten, with its titles.
changed = [e for e in CAMPING if e[1] != "Burns"] + [("C", "Glowmoss", "Glowmoss", HTML, page("Glowmoss", "Made-up glowmoss lights a tent for 6 hours."))]
camping.write_bytes(make_zim(changed))
os.utime(camping, (time.time() + 5, time.time() + 5))
check(books()["Camping.zim"].get("pending") and found("glowmoss") == [], "a changed library waits to be read again, and isn't searched meanwhile")
lib.index()
books()
check(found("glowmoss") == ["Glowmoss"] and found("burns") == [], "then its new pages are found and its old ones aren't", (found("glowmoss"), found("burns")))
(ROOT / "Old guide.zim").unlink()
lib.index()
with reader.connect() as db:
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE name GLOB 't[0-9]*' AND name NOT GLOB '*_*'")}
    kept = {f"t{r[0]}" for r in db.execute("SELECT id FROM zims WHERE problem = ''")}
check("Old guide.zim" not in books() and tables == kept, "a library taken out of the folder is forgotten, titles and all", (tables, kept))

# Aislet's index is a cache: a damaged one is made again.
reader.db_path.write_bytes(b"not a database")
for suffix in ("-wal", "-shm"):
    Path(f"{reader.db_path}{suffix}").unlink(missing_ok=True)
lib.index()
books()
check(found("glowmoss") == ["Glowmoss"], "a damaged index is made again")

# The unpacker's own arithmetic: how long a Zstandard frame is, and refusing what isn't one.
frame = b"\x28\xb5\x2f\xfd" + b"\x20" + b"\x05" + bytes([0x29, 0, 0]) + b"hello"  # single segment, 5 bytes, one raw last block
check(kiwix.zstd_frame_length(frame + b"more", 0, len(frame) + 4) == len(frame), "a Zstandard frame's length is read from its blocks")
for bad in (b"", b"nope", frame[:7], b"\x28\xb5\x2f\xfd\x20\x05" + bytes([0x2E, 0, 0])):
    try:
        kiwix.zstd_frame_length(bad, 0, len(bad))
        check(False, f"a broken Zstandard frame is refused: {bad[:8]!r}")
    except kiwix.Damaged:
        check(True, f"a broken Zstandard frame is refused: {bad[:8]!r}")

shutil.rmtree(TMP, ignore_errors=True)
failed = [n for ok, n in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
