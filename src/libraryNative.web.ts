// PC: your own files in the library folder are read by the hub (pc/library.py), never changed.
// So are Kiwix libraries there, with the hub's own small reader (pc/kiwix.py): Windows Smart App Control blocks
// Kiwix's (an unsigned DLL). It finds pages by the words in their titles; the phone also searches inside pages.
import { hubLibrary } from './hub';
import type { FileLibrary, FileList, FileRead, LibraryPage, LibraryTitle } from './library';
import type { KiwixLibrary, NativeLibrary } from './libraryNative';

export const nativeLibrary: NativeLibrary | null = null;

export const kiwixLibrary: KiwixLibrary = {
  search: async (paths, query, limit, maxChars) => (await hubLibrary<{ pages: LibraryPage[] }>('kiwix-search', { paths, query, limit, maxChars }, 30000)).pages,
  titles: async (paths, queries, limit) => (queries.length ? (await hubLibrary<{ titles: LibraryTitle[] }>('kiwix-titles', { paths, queries, limit })).titles : []),
  read: async (book, path, maxChars) => (await hubLibrary<{ html: string }>('kiwix-read', { book, path, maxChars })).html,
};

export const fileLibrary: FileLibrary = {
  books: () => hubLibrary<FileList>('books'),
  index: () => hubLibrary<FileList>('index', {}, 30 * 60_000), // the first read of a big folder can take a while
  search: async (query: string, limit: number, book = '') => (await hubLibrary<{ pages: LibraryPage[] }>('search', { query, limit, book })).pages,
  near: async (words: string[]) => (await hubLibrary<{ near: Record<string, string> }>('near', { words })).near,
  sample: async (limit: number, book = '') => (await hubLibrary<{ pages: LibraryPage[] }>('sample', { limit, book })).pages,
  read: (path: string, start: number, limit: number, at = 0) => hubLibrary<FileRead>('read', { book: path, start, limit, at }),
  openFile: async (path: string) => { await hubLibrary('open-file', { book: path }); },
  openFolder: async () => { await hubLibrary('open'); },
};
