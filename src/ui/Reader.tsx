// Reading one of your own files from start to finish, from the text Aislet already keeps to search it: the words in
// order, a page of passages at a time, with your place in each file and any bookmarks remembered on this device. For a
// book's own layout and pictures there is "Open in another app". The file itself is only ever read.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Platform, ScrollView, type ScrollViewInstance, StyleSheet, TextInput, type TextStyle, useWindowDimensions, View } from 'react-native';
import { ActivityIndicator, Button, Chip, IconButton, Text, useTheme } from 'react-native-paper';
import { type Places, bookmarkOnScreen, carryOn, percentAt, percentRead, wordsFrom } from '../bookmarks';
import { type LibraryBook, type LibraryHit, type LibraryPage, pageHits } from '../library';
import { fileLibrary } from '../libraryNative';
import { KEYS, load, save } from '../storage';
import { tap } from './actions';
import { useBackCloses } from './back';
import { useBookmarks } from './books';
import { FileBadge, excerpt, kindColour, readingText } from './libraryBits';
import { FONT } from './theme';

/** Passages fetched at a time: a few screens of text. */
const PAGE = 30;
/** The space above the first line (styles.page): where the passages' places on the page are counted from. */
const ABOVE = 18;
/** Text sizes, small to large; the middle one to start with. */
const SIZES = [15, 17, 20];
const SIZE_NAMES = ['small', 'medium', 'large'];
/** How many files' places are remembered; the ones read longest ago are dropped first. */
const KEPT = 200;
/** Narrower than this, the bar leaves out the file's badge, so its name has room beside the buttons. */
const ROOMY = 480;
/** Asked about the page with one tap. */
const QUICK = [
  { icon: 'text-short', label: 'Summarise', ask: 'Summarise this page' },
  { icon: 'lightbulb-on-outline', label: 'Explain simply', ask: 'Explain this page in simple words' },
];
/** A book reads best in a serif face. Both are on every phone and laptop, so nothing is added to the app. */
const SERIF = Platform.select({ web: "Georgia, 'Times New Roman', serif", default: 'serif' });

/** What the reader keeps: the text size, and for each file the passage you were at, out of how many, and how far that is. */
interface Kept { size: number; places: Places }

/** Told whenever a place is written, so a file's page shows it without being opened again. */
const watching = new Set<() => void>();

async function kept(): Promise<Kept> {
  const k = await load<Partial<Kept>>(KEYS.reading, {});
  const size = typeof k.size === 'number' && SIZES[k.size] ? k.size : 1;
  return { size, places: k.places && typeof k.places === 'object' ? k.places : {} };
}

/** Where you are in every file, kept up to date as you read. */
function usePlaces(): Places {
  const [places, setPlaces] = useState<Places>({});
  useEffect(() => {
    let live = true;
    const read = () => { kept().then((k) => { if (live) setPlaces(k.places); }).catch(() => undefined); };
    read();
    watching.add(read);
    return () => {
      live = false;
      watching.delete(read);
    };
  }, []);
  return places;
}

/** How far through one file you are (1 to 100, null if you haven't started it), and the file to carry on with. */
export function useReading(path: string | undefined, books: LibraryBook[]) {
  const places = usePlaces();
  return {
    place: useMemo(() => (path ? percentAt(places, path) : null), [places, path]),
    last: useMemo(() => carryOn(places, books), [places, books]),
  };
}

/** One passage on the page, under its part's name when that changes. Says how tall it is, to tell what's on screen. */
const Passage = React.memo(function Passage({ page, heading, later, markdown, colour, ink, body, onHeight }: {
  page: LibraryPage; heading: string; later: boolean; markdown: boolean; colour: string; ink: string; body: TextStyle;
  onHeight: (rank: number, height: number) => void;
}) {
  const text = readingText(page.text ?? '', heading, markdown);
  return (
    <View style={styles.column} onLayout={(e) => onHeight(page.rank, e.nativeEvent.layout.height)}>
      {!!heading && (
        <View style={[styles.heading, later && styles.headingLater]}>
          <View style={[styles.rule, { backgroundColor: colour }]} />
          <Text variant="titleMedium" style={[styles.headingText, { color: ink }]}>{heading}</Text>
        </View>
      )}
      {!!text && <Text selectable style={[styles.body, body]}>{text}</Text>}
    </View>
  );
});

/**
 * One file, to read. It opens where you left off, unless `at` gives a passage's number (from a search) to open at,
 * `mark` gives a bookmark, or `again` says to start from the beginning. `onAsk` starts a chat about what's on screen
 * ("Ask about this page") and says whether it could.
 */
export function Reader({ book, at, mark, again, onClose, onOpenFile, onSay, onAsk }: {
  book: LibraryBook; at?: number; mark?: { rank: number; into: number }; again?: boolean; onClose: () => void; onOpenFile?: () => void; onSay: (text: string) => void;
  onAsk?: (question: string, page: LibraryHit[]) => boolean;
}) {
  const theme = useTheme();
  const roomy = useWindowDimensions().width >= ROOMY;
  const { marks, add, drop } = useBookmarks(book.path);
  const [pages, setPages] = useState<LibraryPage[]>([]);
  const [total, setTotal] = useState(0);
  const [size, setSize] = useState(1);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [fetching, setFetching] = useState(false);
  const [top, setTop] = useState(0); // the first passage on screen: how many passages into the file
  const [bottom, setBottom] = useState(0); // the last passage on screen
  const [round, setRound] = useState(0); // "Back to the start" opens the file again from there
  const [asking, setAsking] = useState(false); // the box for a question about this page is open
  const [question, setQuestion] = useState('');
  const fromStart = useRef(!!again);
  const live = useRef(0);
  const busy = useRef(false);
  const now = useRef({ top: 0, into: 0, bottom: 0, total: 0, size: 1 }); // `into`: how far down the first passage the screen starts, 0 to 1
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const shown = useRef<LibraryPage[]>([]); // the passages on the page
  const heights = useRef(new Map<number, number>()); // how tall each one is, by how far into the file it is
  const head = useRef(0); // how tall "Show earlier" above them is
  const view = useRef({ y: 0, h: 0 }); // how far the text is scrolled, and how much of it shows
  const hold = useRef<number | null>(null); // while the text changes size, or a bookmark opens: the passage to stay at
  const holdInto = useRef(0); // and how far down it, for a bookmark
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const was = useRef<{ top: number; height: number } | null>(null); // the laptop: where the text stood before earlier passages were added
  const path = book.path;
  shown.current = pages;

  // Your place is written a moment after you stop scrolling, and when you leave.
  const keep = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!now.current.total) return;
    const k = await kept();
    delete k.places[path]; // put back last, so the files read longest ago are the first dropped
    k.places[path] = [now.current.top, now.current.total, percentRead(now.current.top, now.current.bottom, now.current.total)];
    const paths = Object.keys(k.places);
    for (const old of paths.slice(0, Math.max(0, paths.length - KEPT))) delete k.places[old];
    await save(KEYS.reading, { size: now.current.size, places: k.places });
    watching.forEach((told) => told());
  }, [path]);
  const keepSoon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { keep().catch(() => undefined); }, 1200);
  }, [keep]);

  useEffect(() => {
    const mine = ++live.current;
    setState('loading');
    setPages([]);
    heights.current.clear();
    view.current.y = 0;
    hold.current = null;
    holdInto.current = 0;
    if (settle.current) clearTimeout(settle.current);
    settle.current = null;
    (async () => {
      const k = await kept();
      if (live.current !== mine) return;
      setSize(k.size);
      now.current.size = k.size;
      const marked = fromStart.current ? undefined : mark;
      const start = fromStart.current || at ? 0 : marked?.rank ?? k.places[path]?.[0] ?? 0;
      const got = await fileLibrary!.read!(path, start, PAGE, fromStart.current ? 0 : at ?? 0);
      if (live.current !== mine) return;
      fromStart.current = false;
      now.current = { ...now.current, top: got.start, into: 0, bottom: got.start, total: got.total };
      if (marked && marked.into > 0 && got.start === marked.rank) {
        hold.current = got.start; // the text is brought to the exact place once its passages say how tall they are
        holdInto.current = marked.into;
      }
      setPages(got.pages);
      setTotal(got.total);
      setTop(got.start);
      setBottom(got.start);
      setState(got.pages.length ? 'ready' : 'failed');
    })().catch(() => { if (live.current === mine) setState('failed'); });
    return () => {
      live.current++;
      keep().catch(() => undefined);
    };
  }, [path, at, mark, round, keep]);

  const first = pages.length ? pages[0].rank : 0;
  const last = pages.length ? pages[pages.length - 1].rank : -1;

  const loadMore = useCallback(async (earlier: boolean) => {
    if (busy.current || state !== 'ready' || (earlier ? first <= 0 : last + 1 >= total)) return;
    const mine = live.current;
    busy.current = true;
    setFetching(true);
    try {
      const start = earlier ? Math.max(0, first - PAGE) : last + 1;
      const got = await fileLibrary!.read!(path, start, earlier ? first - start : PAGE);
      if (live.current !== mine) return;
      // Only passages that join on to the page as it now is are added, so nothing is ever shown twice or out of
      // order, even if two of these were asked for at once.
      const joins = (on: LibraryPage[]) => (on.length ? got.pages.filter((p) => (earlier ? p.rank < on[0].rank : p.rank > on[on.length - 1].rank)) : []);
      const node = earlier && joins(shown.current).length ? scroller(scroll.current) : null;
      if (node) was.current = { top: node.scrollTop, height: node.scrollHeight };
      setPages((on) => {
        const fresh = joins(on);
        return !fresh.length ? on : earlier ? [...fresh, ...on] : [...on, ...fresh];
      });
      if (got.total) setTotal(got.total);
    } catch {
      // the page stays as it is: scrolling on tries again
    } finally {
      busy.current = false;
      if (live.current === mine) setFetching(false);
    }
  }, [state, first, last, total, path]);

  // On the laptop, earlier passages are added above without the text you were reading moving (the phone does this
  // itself: maintainVisibleContentPosition). Set from where it stood, so a browser that has already moved the text
  // itself ends up in the same place.
  useLayoutEffect(() => {
    const node = scroller(scroll.current);
    if (was.current && node) {
      node.scrollTop = was.current.top + node.scrollHeight - was.current.height;
      view.current.y = node.scrollTop;
    }
    was.current = null;
  }, [first]);

  // Which passages are on screen, worked out from how tall each one is: your place, and how far through you are.
  const look = useCallback(() => {
    const { y, h } = view.current;
    if (!h || hold.current !== null) return;
    let from = ABOVE + head.current;
    let firstOn = -1;
    let lastOn = -1;
    for (const p of shown.current) {
      const tall = heights.current.get(p.rank);
      if (tall === undefined) break; // not measured yet: this runs again when it is
      if (from + tall > y + 1 && from < y + h) {
        if (firstOn < 0) {
          firstOn = p.rank;
          now.current.into = Math.max(0, (y - from) / tall);
        }
        lastOn = p.rank;
      } else if (firstOn >= 0) break;
      from += tall;
    }
    if (firstOn < 0 || (firstOn === now.current.top && lastOn === now.current.bottom)) return;
    now.current.top = firstOn;
    now.current.bottom = lastOn;
    setTop(firstOn);
    setBottom(lastOn);
    keepSoon();
  }, [keepSoon]);

  // A new text size moves every line, so the passage you were on is brought back to the top of the screen once the
  // passages have stopped changing height.
  const anchor = useCallback(() => {
    settle.current = null;
    const rank = hold.current;
    const into = holdInto.current;
    hold.current = null;
    holdInto.current = 0;
    if (rank === null || !scroll.current || !shown.current.some((p) => p.rank === rank)) return;
    let y = rank === shown.current[0]?.rank && !into ? 0 : ABOVE + head.current;
    for (const p of shown.current) {
      if (p.rank === rank) break;
      y += heights.current.get(p.rank) ?? 0;
    }
    y += into * (heights.current.get(rank) ?? 0);
    scroll.current.scrollTo({ y, animated: false });
    view.current.y = y;
    look();
    keepSoon();
  }, [look, keepSoon]);
  const anchorIn = useCallback((ms: number) => {
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(anchor, ms);
  }, [anchor]);
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); }, []);

  const onHeight = useCallback((rank: number, height: number) => {
    if (heights.current.get(rank) === height) return;
    heights.current.set(rank, height);
    if (hold.current !== null) anchorIn(150);
    else look();
  }, [look, anchorIn]);

  const scrolled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    view.current = { y: contentOffset.y, h: layoutMeasurement.height };
    look();
    if (contentSize.height - contentOffset.y - layoutMeasurement.height < layoutMeasurement.height * 1.5) loadMore(false).catch(() => undefined);
  };

  const resize = () => {
    tap();
    const next = (size + 1) % SIZES.length;
    setSize(next);
    now.current.size = next;
    if (state !== 'ready') return; // nothing on the page yet to keep in place
    if (hold.current === null) hold.current = now.current.top;
    anchorIn(1500); // sooner once the passages say how tall they now are
  };
  const restart = () => {
    tap();
    fromStart.current = true;
    setRound((r) => r + 1);
  };

  const colour = kindColour(book.format, theme.dark);
  const ink = theme.colors.onSurface;
  const muted = { color: theme.colors.onSurfaceVariant };
  const body = useMemo<TextStyle>(() => ({ fontSize: SIZES[size], lineHeight: Math.round(SIZES[size] * 1.65), color: ink }), [size, ink]);
  const percent = percentRead(top, bottom, total);
  const named = (title: string) => (title.trim().toLowerCase() === book.title.trim().toLowerCase() ? '' : title); // not the file's name again
  const part = named(pages[top - first]?.title ?? '');

  // A bookmark marks the line at the top of the screen; the button is filled while one is on screen, and takes it out.
  const marked = state === 'ready' ? bookmarkOnScreen(marks, top, bottom) : undefined;
  const bookmark = () => {
    const page = pages[top - first];
    if (!page) return;
    tap();
    const into = Math.round(now.current.into * 1000) / 1000;
    const text = excerpt(wordsFrom(readingText(page.text ?? '', part, book.format === 'markdown'), into), [], 160);
    (marked ? drop(marked.rank) : add({ rank: top, into, of: total, title: part, text }))
      .then(() => { if (!marked && !marks.length) onSay("Bookmarked. You'll find it on this file's page."); })
      .catch(() => onSay("Couldn't save that. Check there's space left on this device."));
  };

  // A question about this page goes to a new chat with what's on screen now. The box stays, with what was typed, if
  // the chat couldn't start (a reply is still being written, say).
  useBackCloses(asking, useCallback(() => setAsking(false), []));
  const ask = (text: string) => {
    const t = text.trim();
    const page = pageHits(book, pages.filter((p) => p.rank >= now.current.top && p.rank <= now.current.bottom));
    if (!t || !page.length || !onAsk?.(t, page)) return;
    setAsking(false);
    setQuestion('');
  };

  return (
    <View style={styles.flex}>
      <View style={styles.bar}>
        <IconButton icon="arrow-left" style={styles.back} accessibilityLabel="Close the book" onPress={onClose} />
        {roomy && <FileBadge book={book} size={36} />}
        <View style={styles.flex}>
          <Text variant="titleSmall" numberOfLines={1} style={styles.title}>{book.title}</Text>
          <Text variant="bodySmall" numberOfLines={1} style={muted}>
            {state === 'ready' ? `${part ? `${part} · ` : ''}${percent}% read` : state === 'loading' ? 'Opening…' : ''}
          </Text>
        </View>
        <IconButton
          icon={marked ? 'bookmark' : 'bookmark-outline'} iconColor={marked ? colour : undefined} style={styles.action} disabled={state !== 'ready'}
          accessibilityLabel={marked ? 'Remove this bookmark' : 'Bookmark this place'} onPress={bookmark}
        />
        {onAsk && (
          <IconButton
            icon={asking ? 'comment-question' : 'comment-question-outline'} iconColor={asking ? colour : undefined} style={styles.action} disabled={state !== 'ready'}
            accessibilityLabel={asking ? 'Close the question box' : 'Ask about this page'} onPress={() => { tap(); setAsking((on) => !on); }}
          />
        )}
        <IconButton icon="format-size" style={styles.action} accessibilityLabel={`Text size: ${SIZE_NAMES[size]}. Change it`} onPress={resize} />
        {onOpenFile && <IconButton icon="open-in-new" style={styles.action} accessibilityLabel="Open in another app" onPress={onOpenFile} />}
      </View>
      <View style={[styles.track, { backgroundColor: theme.colors.surfaceVariant }]}>
        <View style={[styles.done, { backgroundColor: colour, width: `${state === 'ready' ? percent : 0}%` }]} />
      </View>

      {asking && state === 'ready' && (
        <View style={[styles.ask, { borderBottomColor: theme.colors.outlineVariant }]}>
          <View style={[styles.column, styles.askColumn]}>
            <View style={[styles.askBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}>
              <TextInput
                value={question} onChangeText={setQuestion} autoFocus maxLength={300} returnKeyType="send" onSubmitEditing={() => ask(question)}
                placeholder="Ask about this page" placeholderTextColor={theme.colors.onSurfaceVariant} accessibilityLabel="Your question about this page"
                style={[styles.askInput, { color: ink }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
              />
              <IconButton
                icon="arrow-up" size={18} mode="contained" containerColor={theme.colors.primary} iconColor={theme.colors.onPrimary} style={styles.send}
                disabled={!question.trim()} accessibilityLabel="Ask" onPress={() => ask(question)}
              />
            </View>
            <View style={styles.quick}>
              {QUICK.map((quick) => (
                <Chip
                  key={quick.label} icon={quick.icon} compact mode="outlined" onPress={() => ask(quick.ask)}
                  style={[styles.chip, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}
                >
                  {quick.label}
                </Chip>
              ))}
              {roomy && <Text variant="bodySmall" numberOfLines={1} style={[styles.flex, styles.askNote, muted]}>Answered from what's on screen</Text>}
            </View>
          </View>
        </View>
      )}

      {state === 'loading' && <View style={styles.middle}><ActivityIndicator /></View>}
      {state === 'failed' && (
        <View style={styles.middle}>
          <Text variant="bodyMedium" style={[styles.centred, muted]}>This file couldn't be opened to read just now. Go back and try again.</Text>
          <Button mode="contained-tonal" onPress={onClose}>Back</Button>
        </View>
      )}
      {state === 'ready' && (
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.page}
          onScroll={scrolled}
          scrollEventThrottle={100}
          onLayout={(e) => { view.current.h = e.nativeEvent.layout.height; look(); }}
          onContentSizeChange={(_w, tall) => { if (tall < view.current.y + view.current.h * 2.5) loadMore(false).catch(() => undefined); }}
          // Earlier passages go in above without moving what you're reading: the first passage on screen stays put
          // (1: never "Show earlier" itself, which is the first thing on the page).
          maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
        >
          <View style={styles.column} onLayout={(e) => { head.current = e.nativeEvent.layout.height; look(); }}>
            {first > 0 && (
              <View style={styles.earlier}>
                <Button compact mode="contained-tonal" icon="chevron-up" loading={fetching} onPress={() => { loadMore(true).catch(() => undefined); }}>Show earlier</Button>
                <Button compact icon="page-first" onPress={restart}>Back to the start</Button>
              </View>
            )}
          </View>
          {pages.map((page, i) => (
            <Passage
              key={page.path}
              page={page}
              heading={i > 0 && pages[i - 1].title === page.title ? '' : named(page.title)}
              later={i > 0}
              markdown={book.format === 'markdown'}
              colour={colour}
              ink={ink}
              body={body}
              onHeight={onHeight}
            />
          ))}
          <View style={[styles.column, styles.foot]}>
            {/* The spinner turns only while more is being fetched: left turning below the screen, it kept the whole
                page redrawing for as long as a long file was open. */}
            {last + 1 < total ? (fetching ? <ActivityIndicator size={16} /> : <View style={styles.more} />) : (
              <>
                <View style={[styles.endRule, { backgroundColor: theme.colors.outlineVariant }]} />
                <Text variant="labelLarge" style={muted}>The end</Text>
                {total > PAGE && <Button compact icon="page-first" onPress={restart}>Back to the start</Button>}
              </>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

/** The laptop: the page's own scrolling element. */
function scroller(view: ScrollViewInstance | null): { scrollTop: number; scrollHeight: number } | null {
  if (Platform.OS !== 'web') return null;
  const node = (view as unknown as { getScrollableNode?: () => unknown } | null)?.getScrollableNode?.();
  return node && typeof node === 'object' && 'scrollHeight' in node ? (node as { scrollTop: number; scrollHeight: number }) : null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 8, paddingVertical: 8 },
  back: { margin: 0, marginLeft: -8, marginRight: -6 },
  action: { margin: 0 },
  title: { fontFamily: FONT.semibold },
  // How far through the file you are, in the colour of its kind
  track: { height: 2 },
  done: { height: 2 },
  // The question box, under the bar: it lines up with the text below
  ask: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  askColumn: { gap: 8 },
  askBox: { flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingLeft: 16, paddingRight: 6 },
  askInput: { flex: 1, height: 46, fontSize: 15, fontFamily: FONT.regular, paddingVertical: 0 },
  chip: { borderRadius: 999 },
  send: { margin: 0 },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  askNote: { textAlign: 'right' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28 },
  centred: { textAlign: 'center' },
  page: { paddingHorizontal: 22, paddingTop: ABOVE, paddingBottom: 40 },
  column: { width: '100%', maxWidth: 680, alignSelf: 'center' },
  heading: { flexDirection: 'row', alignItems: 'stretch', gap: 10, paddingBottom: 12 },
  headingLater: { paddingTop: 20 },
  rule: { width: 3, borderRadius: 2 },
  headingText: { flex: 1, fontFamily: FONT.semibold },
  body: { fontFamily: SERIF, paddingBottom: 14 },
  earlier: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingBottom: 18 },
  foot: { alignItems: 'center', gap: 10, paddingTop: 18 },
  more: { height: 16 }, // the spinner's own height, so the page doesn't move when it comes and goes
  endRule: { width: 48, height: StyleSheet.hairlineWidth },
});
