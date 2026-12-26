// Pinned books and bookmarks on screen: read from this device once, shared by every page that shows them, and saved
// as they change. What is kept, and in what order, is in ../bookmarks.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { type Bookmark, type Bookmarks, cleanBookmarks, cleanPins, withBookmark, withPin, withoutBookmark } from '../bookmarks';
import { KEYS, load, save } from '../storage';

/** One stored value that several pages show. */
class Shared<T> {
  private value: T;
  private reading: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private readonly watching = new Set<() => void>();

  constructor(private readonly key: string, empty: T, private readonly clean: (stored: unknown) => T) {
    this.value = empty;
  }

  now = () => this.value;

  watch = (told: () => void) => {
    this.watching.add(told);
    return () => { this.watching.delete(told); };
  };

  read = () => {
    this.reading ??= load<unknown>(this.key, null).then((stored) => this.set(this.clean(stored)));
    return this.reading;
  };

  /** Shown straight away, then saved: one save after another, so the last change is the one that's kept. */
  change = async (to: (from: T) => T) => {
    await this.read(); // never write over what's stored without having read it
    const next = to(this.value);
    if (next === this.value) return;
    this.set(next);
    this.saving = this.saving.catch(() => undefined).then(() => save(this.key, next));
    await this.saving;
  };

  private set(next: T) {
    this.value = next;
    this.watching.forEach((told) => told());
  }
}

const pins = new Shared<string[]>(KEYS.pinnedBooks, [], cleanPins);
const bookmarks = new Shared<Bookmarks>(KEYS.bookmarks, {}, cleanBookmarks);
const NONE: Bookmark[] = [];

function useShared<T>(shared: Shared<T>): T {
  useEffect(() => { shared.read().catch(() => undefined); }, [shared]);
  return useSyncExternalStore(shared.watch, shared.now, shared.now);
}

/** The paths of the files pinned to the top of the Library page, and how to pin one or take its pin out. */
export function usePins(): [string[], (path: string, pinned: boolean) => Promise<void>] {
  return [useShared(pins), useCallback((path: string, pinned: boolean) => pins.change((p) => withPin(p, path, pinned)), [])];
}

/** One file's bookmarks, in reading order. */
export function useBookmarks(path: string | undefined) {
  const all = useShared(bookmarks);
  return {
    marks: (path && all[path]) || NONE,
    add: useCallback((mark: Bookmark) => bookmarks.change((b) => (path ? withBookmark(b, path, mark) : b)), [path]),
    drop: useCallback((rank: number) => bookmarks.change((b) => (path ? withoutBookmark(b, path, rank) : b)), [path]),
  };
}
