// Offline libraries: the person's own files (PDFs, ebooks, text, Markdown, web pages) and Kiwix .zim files
// (Appropedia, Wikipedia, WikiMed and so on). For each question the app searches them (Kiwix with its own
// full-text index, your own files with Aislet's index of them), picks the passages that best match, and
// gives those to the AI, which names the file or article it used. Libraries are searched on the device that
// holds them. Your own files are only ever read: Aislet never changes, moves or deletes them.
import { STOP_WORDS, chunkText } from './brain';
import { asked, matchOf, wordForms } from './words';

/** 'zim' is a Kiwix library; the rest are your own files. */
export type LibraryFormat = 'zim' | 'pdf' | 'epub' | 'text' | 'markdown' | 'html' | string;

export interface LibraryBook {
  path: string;
  title: string;
  description: string;
  articles: number;    // Kiwix: articles. Your own files: pages (PDF), chapters (EPUB) or sections
  size: number;        // bytes
  searchable: boolean; // has a full-text index
  format: LibraryFormat;
  problem?: string;    // couldn't be opened or read, and why
  pending?: boolean;   // your own file, new or changed, not read yet
  sameAs?: string;     // your own file, identical to this one already in the library (searched once)
}

/** A page a library search found: a Kiwix page's HTML (cut to a sensible length) or a passage of your own file. */
export interface LibraryPage {
  book: string;      // the library file's path
  bookTitle: string; // e.g. "Appropedia"
  path: string;      // the page inside the library
  title: string;     // the article, or the part of your file ("page 12", a heading); may be empty
  rank: number;      // 0 = the library's best match
  html?: string;     // Kiwix
  text?: string;     // your own files
}

/** Your own files in a library folder, as the phone's or laptop's reader lists them. */
export interface FileList {
  folder: string;    // where to put them
  books: LibraryBook[];
  skipped: number;   // files left out because there were too many
}

/** Part of one of your own files, in reading order: what the reader shows a page at a time. */
export interface FileRead {
  pages: LibraryPage[]; // passages one after another; each one's `rank` is how many passages into the file it is
  start: number;        // how many passages into the file the first of these is
  total: number;        // passages in the whole file
}

/** Where your own files are read: the phone (native module) or the laptop (hub). */
export interface FileLibrary {
  books(): Promise<FileList>;  // quick: no file contents read
  index(): Promise<FileList>;  // reads new and changed files; can take a while the first time
  search(query: string, limit: number, book?: string): Promise<LibraryPage[]>; // a `fileQuery`; in one file when its title is given
  near?(words: string[]): Promise<Record<string, string>>; // for words no file holds, the nearest one that some file does: a slip in typing
  sample?(limit: number, book?: string): Promise<LibraryPage[]>; // passages picked at random (for Quiz me), from one file when its title is given
  read?(path: string, start: number, limit: number, at?: number): Promise<FileRead>; // one file in order; `at`: start at this passage number instead
  openFile?(path: string): Promise<void>; // in the app this device opens that kind of file with; the file is only read
  openFolder: (() => Promise<void>) | null; // the laptop can show the folder; on a phone, people use their Files app
}

/** A page found by its title. */
export type LibraryTitle = Pick<LibraryPage, 'book' | 'bookTitle' | 'path' | 'title'>;

/** A passage chosen to help answer. */
export interface LibraryHit {
  book: string;   // e.g. "Appropedia", or your file's name
  title: string;  // the article, or the part of your file; may be empty
  text: string;
  score: number;  // for ordering
  match?: number; // share of the question's words in the passage, in any form
  telling?: boolean; // one of them says something, rather than only "time" or "best"
  named?: boolean;   // and one of those is in the name of the file or of the part: it's what the passage is about
  file?: string;  // your own file: its path, so the reader can open it
  at?: number;    // your own file: the passage's number in it, so the reader can open there
}

/** The number in a passage's own path ("#12" → 12), or 0 for a Kiwix page. */
export function passageNumber(path: string): number {
  const m = /^#(\d+)$/.exec(path);
  return m ? Number(m[1]) : 0;
}

/** Where Aislet keeps libraries, and where you put your own files, under the phone's shared storage. */
export const LIBRARY_FOLDER = 'Aislet/Libraries';
/** The kinds of file Aislet reads as your own files, by the ending of the name. */
export const FILE_TYPES = ['pdf', 'epub', 'txt', 'text', 'md', 'markdown', 'html', 'htm', 'xhtml'];
/** Where it kept them when it was called Untethered. Libraries there are still used, where they are. */
export const OLD_LIBRARY_FOLDER = 'Untethered/Libraries';
/** Kiwix's own folder: Android deletes it when Kiwix is uninstalled, so libraries are moved out of it. */
export const KIWIX_FOLDER = 'Android/media/org.kiwix.kiwixmobile';
/** Other places .zim files often end up. */
export const OTHER_FOLDERS = ['Download', 'Documents', 'Kiwix'];

const ASKING = new Set(
  "about also any can could did does explain give hello help i'd i'll i'm im know let like may might must need please really should show tell tells thanks there they want what what's whats would".split(' '),
);

/** The words worth searching for: the question without filler. Kiwix ranks by how well pages match. */
export function searchQuery(question: string): string {
  const words = question.toLowerCase().replace(/[’']/g, "'").replace(/\bhow (much|many|long|often|far|big|old|soon)\b/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? [];
  const kept = words
    .map((w) => w.replace(/'s$/, ''))
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w) && !ASKING.has(w));
  return [...new Set(kept)].slice(0, 12).join(' ');
}

/** What your own files are searched for: each word with the other forms it may be written in, "egg|eggs boil|boiled". */
export function fileQuery(query: string): string {
  return query.split(' ').filter(Boolean).map((w) => wordForms(w).map((form) => form.replace(/ /g, '+')).join('|')).join(' ');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', deg: '°', times: '×' };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** The readable text of a library page, with paragraphs kept apart. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<head[\s\S]*?<\/head>/i, ' ')
      .replace(/<(script|style|noscript|svg|math|nav|footer|button)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|hr)\b[^>]*>/gi, '\n')
      .replace(/<\/?(p|div|section|article|h[1-6]|li|ul|ol|dl|dd|dt|tr|table|blockquote|pre|figcaption|details|summary)\b[^>]*>/gi, '\n\n')
      .replace(/<\/(td|th)>/gi, ' ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Translations are kept as sub-pages ("Solar cooker/es"); the main page is enough. */
function isTranslation(title: string): boolean {
  return /\/[a-z]{2,3}(-[a-z]{2,4})?$/i.test(title);
}

/** Plural and -ing forms count as the same word: "cookers" is "cooker", "composting" is "compost". */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Words to look up by title: the whole query, then each longer word on its own. */
export function titleQueries(query: string): string[] {
  return [query, ...query.split(' ').filter((w) => w.length >= 4)].slice(0, 7);
}

/**
 * Overview articles: pages whose title is made only of words in the question, such as "Compost" for
 * "what's the best way to compost at home?". Kiwix's full-text search can miss these for broad questions.
 * Titles that cover more of the question come first.
 */
export function overviewTitles(query: string, found: LibraryTitle[], max = 2): LibraryTitle[] {
  const terms = new Set(query.split(' ').map(stem));
  const seen = new Set<string>();
  return found
    .map((t) => ({ t, words: (t.title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP_WORDS.has(w)).map(stem) }))
    .filter(({ t, words }) => {
      const key = `${t.book}\n${t.path}`;
      if (seen.has(key) || isTranslation(t.title)) return false;
      seen.add(key);
      return words.length > 0 && words.length <= 4 && words.every((w) => terms.has(w));
    })
    .sort((a, b) => b.words.length - a.words.length)
    .slice(0, max)
    .map(({ t }) => t);
}

/**
 * The best passages from the pages a search found: up to two per page, scored by how many of the question's words
 * they hold in any form, counting the names of the file and the part they're in. Words side by side as they were asked
 * ("front tyre"), a matching heading and a high search rank each add a little.
 */
export function libraryCandidates(question: string, pages: LibraryPage[], max = 6): LibraryHit[] {
  const seen = new Set<string>();
  const candidates: LibraryHit[] = [];
  const q = asked(searchQuery(question).split(' '));
  for (const page of pages) {
    const key = `${page.book}\n${page.path}`;
    const kiwix = page.html !== undefined;
    if (seen.has(key) || (kiwix && isTranslation(page.title))) continue;
    seen.add(key);
    const name = kiwix ? page.title : `${page.bookTitle}. ${page.title}`;
    const named = matchOf(q, name).telling;
    const bonus = matchOf(q, page.title).share * 0.15 + 0.1 / (1 + page.rank);
    // Kiwix pages have menus and captions to skip; your own notes can be short and still be the answer.
    chunkText(kiwix ? htmlToText(page.html ?? '') : (page.text ?? ''), 700)
      .filter((c) => c.length >= (kiwix ? 120 : 1))
      .map((text) => {
        const whole = matchOf(q, `${name}. ${text}`);
        const inside = matchOf(q, text);
        return { text, match: whole.share, telling: whole.telling, score: whole.share + inside.share * 0.2 + inside.pairs * 0.1 };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .forEach((c) => candidates.push({
        book: page.bookTitle, title: page.title, text: c.text, score: c.score + bonus, match: c.match, telling: c.telling, named,
        ...(kiwix ? {} : { file: page.book, at: passageNumber(page.path) }),
      }));
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, max);
}

/** The most of a page that goes with a question about it: about two screens of text, which leaves the AI room to answer. */
const PAGE_CHARS = 3600;

/**
 * What's on screen in the reader, as the passages a question about it is answered from ("Ask about this page"): in
 * reading order, neighbours in one part joined, three parts at most.
 */
export function pageHits(book: { title: string; path: string }, pages: LibraryPage[]): LibraryHit[] {
  const hits: LibraryHit[] = [];
  let left = PAGE_CHARS;
  for (const p of pages) {
    const text = (p.text ?? '').trim().slice(0, left);
    if (!text) continue;
    const title = p.title.trim().toLowerCase() === book.title.trim().toLowerCase() ? '' : p.title; // not the file's name twice
    const last = hits[hits.length - 1];
    if (last && last.title === title) last.text += `\n\n${text}`;
    else if (hits.length === 3) break;
    else hits.push({ book: book.title, title, text, score: 1, match: 1, file: book.path, at: passageNumber(p.path) });
    left -= text.length;
    if (left <= 0) break;
  }
  return hits;
}

/**
 * The Library page's search of your own files: the passages holding the words typed, in any form. When nothing at all
 * matches, words your files don't have are read as the nearest ones they do ("tomatos"), and `instead` says what was
 * looked for.
 */
export async function findInFiles(files: Pick<FileLibrary, 'search' | 'near'>, query: string, book = ''): Promise<{ pages: LibraryPage[]; instead?: string }> {
  const pages = await files.search(fileQuery(query), 20, book);
  if (pages.length || !files.near) return { pages };
  const near = await files.near(query.split(' ')).catch((): Record<string, string> => ({}));
  const instead = query.split(' ').map((w) => near[w] ?? w).join(' ');
  if (instead === query) return { pages };
  const found = await files.search(fileQuery(instead), 20, book);
  return found.length ? { pages: found, instead } : { pages };
}

/**
 * Whether a passage shares enough of the question to offer it in a chat, when there's no meaning model to judge by:
 * most of the question's words, or about half when the file or the part is named for one of them ("how do I treat a
 * burn" and a part called "Burns" that never says "treat").
 */
export function worthOffering(hit: LibraryHit): boolean {
  const match = hit.match ?? 0;
  return !!hit.telling && (match >= 0.6 || (!!hit.named && match >= 0.45));
}

/**
 * The same with a meaning model's score for the passage (1 is the same meaning): clearly about the question, or
 * fairly close and sharing its words too. In scripts/eval/search.mjs --meaning, unrelated passages that happened to
 * share a word scored up to 0.58 and the right ones 0.66 or more (26 Dec 2026).
 */
export function worthOfferingByMeaning(similarity: number, hit: LibraryHit): boolean {
  return similarity >= 0.6 || (similarity >= 0.55 && worthOffering(hit));
}

const KINDS: Record<string, string> = { pdf: 'PDF', epub: 'Ebook', text: 'Text', markdown: 'Markdown', html: 'Web page' };

function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
}

/** How a library reads in a list, e.g. "30,736 articles · 582 MB" or "PDF · 24 pages · 3.1 MB". */
export function describeBook(book: LibraryBook, size: string, reading = false): string {
  if (book.problem) return book.problem;
  if (book.pending) return reading ? 'Reading…' : 'Not read yet';
  if (book.sameAs) return `The same file as ${book.sameAs}, so it's only searched once`;
  if (book.format === 'zim') {
    const parts = [count(book.articles, 'article', 'articles'), size];
    if (!book.searchable) parts.push("can't be searched");
    return parts.join(' · ');
  }
  const parts = [KINDS[book.format] ?? book.format.toUpperCase()];
  if (book.format === 'pdf') parts.push(count(book.articles, 'page', 'pages'));
  if (book.format === 'epub') parts.push(count(book.articles, 'chapter', 'chapters'));
  parts.push(size);
  return parts.join(' · ');
}
