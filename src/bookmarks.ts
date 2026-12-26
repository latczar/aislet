// Pinned books, bookmarks and the book to carry on with: what is kept and in what order, with no screen or storage in
// here so it can be checked under Node (scripts/eval/bookmarks.mjs). All of it stays on this device, as the reader's
// places do: a file's path is different on the phone and the laptop.
import type { LibraryBook } from './library';

/** A place marked in one of your own files. */
export interface Bookmark {
  rank: number; // how many passages into the file it is, as the reader counts
  into: number; // how far down that passage, 0 to 1: one can be most of a phone's screen
  of: number;   // passages in the file when it was marked
  title: string; // the part it's in ("page 12", a heading); may be empty
  text: string;  // the words there, to know it by
}
export type Bookmarks = Record<string, Bookmark[]>; // by the file's path, each file's in reading order

/** Where you are in each file, as the reader keeps it: the file read last comes last. */
export type Places = Record<string, [at: number, of: number, percent?: number]>;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isBookmark = (m: unknown): m is Bookmark =>
  isRecord(m) && Number.isInteger(m.rank) && (m.rank as number) >= 0 && Number.isInteger(m.of)
  && typeof m.into === 'number' && m.into >= 0 && m.into <= 1 && typeof m.title === 'string' && typeof m.text === 'string';

/** Pins as stored, without anything that isn't one. */
export function cleanPins(stored: unknown): string[] {
  return Array.isArray(stored) ? [...new Set(stored.filter((p): p is string => typeof p === 'string'))] : [];
}

/** Bookmarks as stored, without anything that isn't one. */
export function cleanBookmarks(stored: unknown): Bookmarks {
  const out: Bookmarks = {};
  if (!isRecord(stored)) return out;
  for (const [path, marks] of Object.entries(stored)) {
    const good = Array.isArray(marks) ? marks.filter(isBookmark) : [];
    if (good.length) out[path] = good;
  }
  return out;
}

/** Pinned files, the one pinned last first. */
export function withPin(pins: string[], path: string, pinned: boolean): string[] {
  if (pins.includes(path) === pinned) return pins;
  const others = pins.filter((p) => p !== path);
  return pinned ? [path, ...others] : others;
}

/** The files in `books` that are pinned, in pin order. A pinned file that isn't there just now keeps its pin. */
export function pinnedBooks(pins: string[], books: LibraryBook[]): LibraryBook[] {
  return pins.map((p) => books.find((b) => b.path === p)).filter((b): b is LibraryBook => !!b);
}

/** A bookmark added, in reading order; one already at that passage is replaced. */
export function withBookmark(all: Bookmarks, path: string, mark: Bookmark): Bookmarks {
  const others = (all[path] ?? []).filter((m) => m.rank !== mark.rank);
  return { ...all, [path]: [...others, mark].sort((a, b) => a.rank - b.rank) };
}

/** A bookmark taken out; a file with none left isn't kept. */
export function withoutBookmark(all: Bookmarks, path: string, rank: number): Bookmarks {
  const left = (all[path] ?? []).filter((m) => m.rank !== rank);
  if (left.length === (all[path] ?? []).length) return all;
  const next = { ...all };
  if (left.length) next[path] = left;
  else delete next[path];
  return next;
}

/** The bookmark on the part of the file that's on screen (the first, if there are two), or undefined. */
export function bookmarkOnScreen(marks: Bookmark[], top: number, bottom: number): Bookmark | undefined {
  return marks.find((m) => m.rank >= top && m.rank <= bottom);
}

/** The words from part-way down a passage (0 to 1), from the start of the sentence nearest after it, or else a word. */
export function wordsFrom(text: string, into: number): string {
  const from = Math.floor(text.length * Math.min(Math.max(into, 0), 1));
  if (from < 1) return text;
  const rest = text.slice(from);
  const sentence = /(?:[.!?…]["'”’)]*\s+|\n\s*)(?=\S)/.exec(rest);
  if (sentence && sentence.index < 200) return rest.slice(sentence.index + sentence[0].length);
  const word = /\s+(?=\S)/.exec(rest);
  return word ? rest.slice(word.index + word[0].length) : text;
}

/** How far through a file you are, 0 to 100: all of it once its last passage has been on screen. */
export function percentRead(top: number, bottom: number, total: number): number {
  if (total < 1) return 0;
  return bottom >= total - 1 ? 100 : Math.min(99, Math.round((top / (total - 1)) * 100));
}

/** How far through a file you are, 1 to 100, or null if you haven't started it. */
export function percentAt(places: Places, path: string): number | null {
  const [at, of, percent] = places[path] ?? [0, 0];
  const far = percent ?? percentRead(at, at, of);
  return of > 0 && far > 0 ? far : null;
}

/** The file you read last and haven't finished, of those that can be read now, and how far through it you are. */
export function carryOn(places: Places, books: LibraryBook[]): { book: LibraryBook; percent: number } | null {
  for (const path of Object.keys(places).reverse()) {
    const percent = percentAt(places, path);
    if (percent === null || percent >= 100) continue;
    const book = books.find((b) => b.path === path);
    if (book && book.format !== 'zim' && book.searchable && !book.problem && !book.pending) return { book, percent };
  }
  return null;
}
