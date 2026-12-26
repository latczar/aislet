// The Library page: your own files and Kiwix libraries in one place. Browse them, pin the ones you use most, carry on
// with the one you were reading, search inside them (and your notes, chats and memory at the same time), ask Aislet to answer from what a search found, be quizzed on what's in them, and,
// on the phone, add files without leaving the app. How libraries are used in answers is set in Settings → Libraries.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator, Button, Divider, Icon, IconButton, List, Searchbar, SegmentedButtons, Snackbar, Surface, Text, TouchableRipple, useTheme,
} from 'react-native-paper';
import { type Bookmark, percentRead, pinnedBooks } from '../bookmarks';
import { type ChatIndex, findChats } from '../brain';
import { KIWIX_FOLDER, LIBRARY_FOLDER, type LibraryBook, type LibraryHit, describeBook, searchQuery } from '../library';
import { fileLibrary } from '../libraryNative';
import { QUIZ_LENGTH, REVISIT_TITLE, worthAsking } from '../quiz';
import { nativeReason, useStore } from '../store';
import { tap } from './actions';
import { discardPicked, pickFiles } from './attach';
import { fold, wordForms } from '../words';
import { useBackCloses } from './back';
import { useBookmarks, usePins } from './books';
import { confirm, formatSize, formatWhen } from './confirm';
import { FeatureCard, FileBadge, IconBadge, Marked, Pill, SectionLabel, Shelf, excerpt, kindColour, plainPassage } from './libraryBits';
import { PageTitle } from './PageTitle';
import { Quiz, QuizCard, Revisit, useMisses } from './Quiz';
import { Reader, useReading } from './Reader';
import { MoreRow, Row, RowIcon } from './rows';
import { Appear } from './motion';
import { FONT } from './theme';

/** Pressing and holding an open passage is for selecting its words: without this, letting go would close it. */
const hold = () => undefined;

/** Your own files are listed one by one up to this many (anything needing attention first); the rest are counted. */
const SHOWN_FILES = 60;
/** Bookmarks listed on a file's page before "Show all". */
const SHOWN_MARKS = 4;
/** Notes, chats and facts shown for a search: the Library page is about files, so these stay short. */
const SHOWN_OTHER = 4;
/** Passages shown on a file's own page, as a look inside it. */
const PEEKS = 3;

/**
 * A passage as it reads best in a list: without the heading line that names its part (that's in the row's title
 * already) and without Markdown's # marks. Empty when the heading was all there was.
 */
function tidy(hit: LibraryHit): string {
  return plainPassage(hit.text, hit.title);
}

/** One file or library in the list: its badge, its name, and what kind and size it is. Press and hold to pin it. */
function BookRow({ book, about, onPress, onLongPress }: { book: LibraryBook; about: string; onPress?: () => void; onLongPress?: () => void }) {
  const theme = useTheme();
  return (
    <TouchableRipple onPress={onPress} onLongPress={onLongPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={onPress ? `Look in ${book.title}` : undefined}>
      <View style={styles.item}>
        <FileBadge book={book} />
        <View style={styles.flex}>
          <Text variant="titleSmall" numberOfLines={1} style={[styles.itemTitle, { color: theme.colors.onSurface }]}>{book.title}</Text>
          <Text variant="bodySmall" numberOfLines={3} style={{ color: book.problem ? theme.colors.error : theme.colors.onSurfaceVariant }}>{about}</Text>
        </View>
        {onPress && <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />}
      </View>
    </TouchableRipple>
  );
}

/** The book you were reading, one tap from where you left off, with how far you are along its foot. */
function CarryOn({ book, percent, onPress }: { book: LibraryBook; percent: number; onPress: () => void }) {
  const theme = useTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  return (
    <Surface style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]} elevation={0}>
      <TouchableRipple onPress={onPress} accessibilityRole="button" accessibilityLabel={`Carry on reading ${book.title}, ${percent}% read`}>
        <View>
          <View style={styles.item}>
            <FileBadge book={book} />
            <View style={styles.flex}>
              <Text variant="bodySmall" style={muted}>Carry on reading · {percent}%</Text>
              <Text variant="titleSmall" numberOfLines={1} style={[styles.itemTitle, { color: theme.colors.onSurface }]}>{book.title}</Text>
            </View>
            <Icon source="book-open-page-variant-outline" size={20} color={theme.colors.onSurfaceVariant} />
          </View>
          <View style={[styles.track, { backgroundColor: theme.colors.surfaceVariant }]}>
            <View style={[styles.track, { backgroundColor: kindColour(book.format, theme.dark), width: `${percent}%` }]} />
          </View>
        </View>
      </TouchableRipple>
    </Surface>
  );
}

/** Something a search found: a badge, where it is, and the words around the match. */
function FoundRow({ badge, title, onPress, label, children }: {
  badge: React.ReactNode; title: string; onPress: () => void; label: string; children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <TouchableRipple onPress={onPress} onLongPress={hold} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[styles.item, styles.found]}>
        {badge}
        <View style={[styles.flex, styles.foundText]}>
          <Text variant="titleSmall" numberOfLines={1} style={[styles.itemTitle, { color: theme.colors.onSurface }]}>{title}</Text>
          {children}
        </View>
      </View>
    </TouchableRipple>
  );
}

interface Props {
  inBar?: boolean;
  onOpenChat: () => void;             // show the chat (after Ask, or opening a chat a search found)
  onOpenNote: (id: string) => void;   // open a note a search found
  onOpenMemory: () => void;
  onOpenSettings: () => void;
}

/** The file open in the reader (and the page it was opened from) when a question about its page took them to the chat: back on the Library, it's open again where they were. */
let leftOpen: { reader: string; page: string | null } | null = null;

export function LibraryView({ inBar, onOpenChat, onOpenNote, onOpenMemory, onOpenSettings }: Props) {
  const theme = useTheme();
  const {
    libraries, settings, updateSettings, status, busy, refreshLibraries, allowLibraries, moveLibraries, removeLibrary, openLibraryFolder,
    findInLibrary, askLibrary, addLibraryFiles, setLibraryChoice, notes, memories, chats, searchIndex, openChat,
  } = useStore();
  const { access, books, elsewhere, folder, skipped, reading, problem } = libraries;
  const phone = Platform.OS !== 'web';
  const [query, setQuery] = useState('');
  const [bookPath, setBookPath] = useState<string | null>(() => leftOpen?.page ?? null); // looking inside one file or library
  const [hits, setHits] = useState<(LibraryHit & { shown: string })[] | null>(null); // null: nothing searched yet
  const [searching, setSearching] = useState(false);
  const [instead, setInstead] = useState<string | null>(null);  // nothing matched what was typed, so this was looked for
  const [open, setOpen] = useState<number | null>(null);         // the passage shown in full
  const [index, setIndex] = useState<ChatIndex | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dropped, setDropped] = useState<Bookmark | null>(null); // a bookmark just taken out, to put back with "Undo"
  const [allMarks, setAllMarks] = useState(false);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [quiz, setQuiz] = useState<{ book?: string } | 'revisit' | null>(null); // playing Quiz me, or looking back at misses
  const [peeks, setPeeks] = useState<{ title: string; shown: string }[]>([]);   // a few passages of the file that's open
  const [peekOpen, setPeekOpen] = useState<number | null>(null);
  const [peekRound, setPeekRound] = useState(0);
  const [reader, setReader] = useState<{ path: string; at?: number; mark?: Bookmark; again?: boolean } | null>(() => (leftOpen ? { path: leftOpen.reader } : null)); // a file open to read: where you left off, at a passage or a bookmark, or from the start again
  useEffect(() => { leftOpen = null; }, []);
  const misses = useMisses();

  const book = books.find((b) => b.path === bookPath) ?? null;
  const q = query.trim();
  // The words that count, as the library search sees them ("how do I descale the kettle" → descale, kettle).
  // Small words alone ("about", "show me") are nothing to search files for, but they may be in a note or a chat.
  const terms = useMemo(() => {
    if (q.length < 2) return [];
    const counted = searchQuery(q).split(' ').filter(Boolean);
    return counted.length ? counted : q.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
  }, [q]);
  const asked = terms.length > 0;

  // Back on the phone steps out of a book, a quiz, a search or a file before it leaves the page.
  useBackCloses(!!reader || !!quiz || !!query || !!book, useCallback(() => {
    if (reader) setReader(null);
    else if (quiz) setQuiz(null);
    else if (query) setQuery('');
    else setBookPath(null);
  }, [reader, quiz, query]));

  // Reading: your own files open as plain text in Aislet, or as they are in the app this device reads them with.
  const openBook = books.find((b) => b.path === reader?.path) ?? null;
  const canRead = !!fileLibrary?.read;
  const { place, last } = useReading(canRead && book && book.format !== 'zim' ? book.path : undefined, books);
  const { marks, add: addMark, drop: dropMark } = useBookmarks(canRead ? book?.path : undefined);
  const [pins, setPin] = usePins();
  const pinned = useMemo(() => pinnedBooks(pins, books), [pins, books]);
  const pin = (b: LibraryBook) => {
    tap();
    const on = !pins.includes(b.path);
    setPin(b.path, on).then(() => setToast(on ? `${b.title} is pinned to the top.` : `${b.title} isn't pinned any more.`)).catch((e) => setToast((e as Error).message));
  };
  useEffect(() => { // another file's page starts with its first few bookmarks, and nothing to undo
    setAllMarks(false);
    setDropped(null);
  }, [bookPath]);
  // A saved web page isn't handed over: a browser could fetch things from the internet for it.
  const opensElsewhere = (b: LibraryBook) => !!fileLibrary?.openFile && b.format !== 'zim' && b.format !== 'html';
  const openFile = (b: LibraryBook) => {
    tap();
    fileLibrary!.openFile!(b.path).catch((e) => setToast(nativeReason(e)));
  };
  // A file taken out of the library while it's open to read closes the reader with it.
  useEffect(() => {
    if (reader && !openBook) setReader(null);
  }, [reader, openBook]);

  useEffect(() => {
    setOpen(null);
    if (!asked) {
      setHits(null);
      setInstead(null);
      setSearching(false);
      return undefined;
    }
    let live = true;
    setSearching(true);
    const timer = setTimeout(() => {
      findInLibrary(q, book?.title)
        .then((found) => {
          if (!live) return;
          setHits(found.hits.map((h) => ({ ...h, shown: tidy(h) })).filter((h) => h.shown));
          setInstead(found.instead ?? null);
        })
        .catch((e) => {
          if (!live) return;
          setHits([]);
          setInstead(null);
          setToast((e as Error).message);
        })
        .finally(() => { if (live) setSearching(false); });
    }, 350); // while they type
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, asked, book?.title, findInLibrary, books.length, reading]);

  // A look inside the file that's open: a few of its passages, picked at random (others on "Show others").
  const peekTitle = book && book.format !== 'zim' && book.searchable && !book.problem ? book.title : '';
  useEffect(() => {
    setPeeks([]);
    setPeekOpen(null);
    if (!peekTitle || !fileLibrary?.sample) return undefined;
    let live = true;
    fileLibrary.sample(PEEKS, peekTitle)
      .then((pages) => {
        if (!live) return;
        setPeeks(pages.map((p) => ({ title: p.title, shown: tidy({ book: p.bookTitle, title: p.title, text: p.text ?? '', score: 0 }) })).filter((p) => p.shown));
      })
      .catch(() => undefined); // nothing to show is fine: the page works without it
    return () => { live = false; };
  }, [peekTitle, peekRound]);

  // Chats are searched from the same index as the chat list's search; it's read once, when a search starts.
  useEffect(() => {
    if (asked && !book && !index) searchIndex().then(setIndex).catch(() => undefined);
  }, [asked, book, index, searchIndex]);

  // What to mark in what was found: the words in any of their forms ("boil" marks "Boiled"), the longest first.
  const lit = useMemo(
    () => [...new Set((instead ? instead.split(' ') : terms).flatMap((w) => wordForms(w)))].sort((a, b) => b.length - a.length),
    [terms, instead],
  );
  const has = useCallback((text: string) => {
    const t = fold(text);
    return terms.every((w) => t.includes(w) || wordForms(w).some((form) => t.includes(form)));
  }, [terms]);
  const everywhere = asked && !book;
  // A file can be found by its name as well as by what it says: with a lot of books, that's how you get to one.
  const byName = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
    if (!everywhere || !words.length) return [];
    return books.filter((b) => words.every((w) => b.title.toLowerCase().includes(w))).slice(0, 4);
  }, [everywhere, q, books]);
  const noteHits = useMemo(() => (everywhere ? notes.filter((n) => has(`${n.title}\n${n.text}`)).slice(0, SHOWN_OTHER) : []), [everywhere, notes, has]);
  const factHits = useMemo(() => (everywhere ? memories.filter((m) => !m.until && has(m.fact)).slice(0, SHOWN_OTHER) : []), [everywhere, memories, has]);
  const chatHits = useMemo(() => {
    if (!everywhere || !index) return [];
    const found = findChats(index, terms.join(' '));
    return chats.filter((c) => found[c.id] !== undefined).slice(0, SHOWN_OTHER).map((c) => ({ ...c, line: found[c.id] }));
  }, [everywhere, index, terms, chats]);

  const ask = useCallback((from: LibraryHit[]) => {
    if (busy) return setToast('Wait for the reply being written to finish first.');
    if (!status?.ready) return setToast("The AI isn't ready yet. Try again in a moment.");
    tap();
    askLibrary(q, from).catch((e) => setToast((e as Error).message));
    onOpenChat();
  }, [busy, status?.ready, askLibrary, q, onOpenChat]);
  // "Ask about this page" in the reader: a new chat, answered from what was on screen. False when it couldn't start.
  const askPage = useCallback((question: string, from: LibraryHit[]) => {
    if (busy) setToast('Wait for the reply being written to finish first.');
    else if (!status?.ready) setToast("The AI isn't ready yet. Try again in a moment.");
    else {
      tap();
      askLibrary(question, from, true).catch((e) => setToast((e as Error).message));
      leftOpen = reader ? { reader: reader.path, page: bookPath } : null;
      onOpenChat();
      return true;
    }
    return false;
  }, [busy, status?.ready, askLibrary, onOpenChat, reader, bookPath]);

  const add = useCallback(async () => {
    if (!addLibraryFiles) return;
    let picked: { name: string; uri: string }[] = [];
    try {
      picked = await pickFiles();
      if (!picked.length) return;
      setAdding(true);
      setToast(await addLibraryFiles(picked));
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      // The picker made a copy of every file picked, wanted or not (a Kiwix library can be gigabytes): none is kept.
      picked.forEach((f) => discardPicked(f.uri));
      setAdding(false);
    }
  }, [addLibraryFiles]);

  const order = (b: LibraryBook) => (b.pending ? 0 : b.problem ? 2 : 1); // being read now, then the ones to use, then any that can't be read
  const kiwix = books.filter((b) => b.format === 'zim');
  const own = books.filter((b) => b.format !== 'zim').sort((a, b) => order(a) - order(b) || a.title.localeCompare(b.title));
  // Pinned ones have their own place at the top, so they aren't listed again below.
  const otherKiwix = kiwix.filter((b) => !pinned.includes(b));
  const otherOwn = own.filter((b) => !pinned.includes(b));
  const shown = showAll ? otherOwn : otherOwn.slice(0, SHOWN_FILES);
  const fromKiwix = elsewhere.every((b) => b.path.includes(`/${KIWIX_FOLDER}/`));
  const byTitle = useMemo(() => new Map(books.map((b) => [b.title, b])), [books]);
  const card = [styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }];
  const muted = { color: theme.colors.onSurfaceVariant };
  const openFolder = () => openLibraryFolder?.().catch((e) => setToast((e as Error).message));

  const bookRow = (b: LibraryBook) => {
    const opens = (b.searchable && !b.problem) || (phone && b.format === 'zim');
    return (
      <BookRow
        key={b.path} book={b} about={describeBook(b, formatSize(b.size), reading)}
        onPress={opens ? () => { tap(); setBookPath(b.path); setQuery(''); } : undefined}
        onLongPress={opens ? () => pin(b) : undefined}
      />
    );
  };
  // Rows in a card, with dividers that start under the text, past the badge (40 wide in a list of files, 32 in a search).
  const listed = (rows: React.ReactNode[], small?: boolean) =>
    rows.map((row, i) => <View key={i}>{i > 0 && <Divider style={small ? styles.insetSmall : styles.inset} />}{row}</View>);

  // Quiz me asks about your own files (Kiwix libraries are too big to pick from) and your longer notes.
  const quizFiles = !!fileLibrary?.sample && own.some((b) => b.searchable && !b.problem);
  const quizNotes = useMemo(() => notes.some((n) => n.title !== REVISIT_TITLE && worthAsking(n.text)), [notes]);
  const startQuiz = (from: { book?: string } | 'revisit') => {
    if (from !== 'revisit' && busy) return setToast('Wait for the reply being written to finish first.');
    if (from !== 'revisit' && !status?.ready) return setToast("The AI isn't ready yet. Try again in a moment.");
    tap();
    setQuiz(from);
  };

  const choice = book ? settings.libraryChoice?.[book.title] ?? 'default' : 'default';
  const usedStraightAway = (settings.libraryMode ?? 'ask') === 'auto';

  const results = asked && (
    <>
      {!!hits?.length && (
        <FeatureCard icon="message-question-outline" title="Ask Aislet" about={`Answers "${q}" from what was found, and names the file it used.`}>
          <Pill icon="arrow-right" label="Ask" onPress={() => ask(hits)} accessibilityLabel="Ask Aislet about this search" />
        </FeatureCard>
      )}
      {byName.length > 0 && (
        <>
          <SectionLabel count={byName.length}>By name</SectionLabel>
          <Surface style={card} elevation={0}>{listed(byName.map(bookRow))}</Surface>
        </>
      )}
      <View style={styles.labelRow}>
        <SectionLabel count={hits?.length}>{book ? 'In this file' : 'In your files'}</SectionLabel>
        {searching && <ActivityIndicator size={14} />}
      </View>
      {!!instead && !!hits?.length && (
        <Text variant="bodySmall" style={[styles.instead, muted]}>No match for "{q}" in your files. Showing "{instead}".</Text>
      )}
      {!!hits?.length && (
        <Surface style={card} elevation={0}>
          {listed(hits.map((h, i) => {
            const from = byTitle.get(h.book);
            return (
              <FoundRow
                key={`${h.book}\n${h.title}\n${i}`}
                badge={from ? <FileBadge book={from} size={32} /> : <IconBadge icon="file-outline" size={32} />}
                title={h.title ? `${h.book} · ${h.title}` : h.book}
                label={`${h.book}${h.title ? `, ${h.title}` : ''}`}
                onPress={() => setOpen(open === i ? null : i)}
              >
                <Marked text={open === i ? h.shown : excerpt(h.shown, lit)} terms={lit} variant="bodyMedium" style={[styles.passage, muted]} selectable={open === i} />
                {open === i && (
                  <View style={styles.hitActions}>
                    <Button compact mode="contained-tonal" icon="message-question-outline" onPress={() => ask([h])}>Ask about this</Button>
                    {canRead && !!h.file && !!h.at && (
                      <Button compact icon="book-open-page-variant-outline" onPress={() => { tap(); setReader({ path: h.file!, at: h.at }); }}>Read from here</Button>
                    )}
                  </View>
                )}
              </FoundRow>
            );
          }), true)}
        </Surface>
      )}
      {hits && !hits.length && !searching && (
        <Surface style={[card, styles.none]} elevation={0}>
          <Icon source="text-search" size={28} color={theme.colors.onSurfaceVariant} />
          <Text variant="bodyMedium" style={[styles.centred, muted]}>
            {books.some((b) => b.searchable && !b.problem)
              ? `Nothing ${book ? 'in this file' : 'in your files'} matches. Try fewer or different words.`
              : 'There are no files to search yet.'}
          </Text>
        </Surface>
      )}
      {noteHits.length > 0 && (
        <>
          <SectionLabel count={noteHits.length}>In your notes</SectionLabel>
          <Surface style={card} elevation={0}>
            {listed(noteHits.map((n) => (
              <FoundRow key={n.id} badge={<IconBadge icon="note-text-outline" size={32} />} title={n.title} label={`Note: ${n.title}`} onPress={() => onOpenNote(n.id)}>
                <Marked text={excerpt(n.text, terms, 120)} terms={terms} variant="bodyMedium" numberOfLines={2} style={[styles.passage, muted]} />
              </FoundRow>
            )), true)}
          </Surface>
        </>
      )}
      {chatHits.length > 0 && (
        <>
          <SectionLabel count={chatHits.length}>In your chats</SectionLabel>
          <Surface style={card} elevation={0}>
            {listed(chatHits.map((c) => (
              <FoundRow
                key={c.id} badge={<IconBadge icon="message-text-outline" size={32} />} title={c.title} label={`Chat: ${c.title}`}
                onPress={() => { openChat(c.id).catch(() => undefined); onOpenChat(); }}
              >
                <Text variant="bodyMedium" numberOfLines={2} style={[styles.passage, muted]}>{formatWhen(c.updated)} · {c.line}</Text>
              </FoundRow>
            )), true)}
          </Surface>
        </>
      )}
      {factHits.length > 0 && (
        <>
          <SectionLabel count={factHits.length}>In Memory</SectionLabel>
          <Surface style={card} elevation={0}>
            {listed(factHits.map((m) => (
              <TouchableRipple key={m.id} onPress={onOpenMemory} accessibilityRole="button">
                <View style={[styles.item, styles.found]}>
                  <IconBadge icon="brain" size={32} />
                  <Marked text={m.fact} terms={terms} variant="bodyMedium" numberOfLines={3} style={[styles.flex, styles.fact, { color: theme.colors.onSurface }]} />
                </View>
              </TouchableRipple>
            )), true)}
          </Surface>
        </>
      )}
    </>
  );

  // A Kiwix library that can't be searched (a download cut short, or one with no index) still opens its page on the
  // phone, as that is where it can be deleted.
  const usable = !!book && book.searchable && !book.problem;
  const canDelete = phone && book?.format === 'zim';
  const inside = book && !asked && (
    <>
      {usable && book.format !== 'zim' && (canRead || opensElsewhere(book)) && (
        <Surface style={card} elevation={0}>
          {canRead && (
            <Row
              title={!place ? 'Read' : place < 100 ? 'Carry on reading' : 'Read again'}
              description={!place ? 'The words of this file, start to finish. Aislet keeps your place.' : place < 100 ? `You're ${place}% of the way through.` : "You've read this to the end."}
              left={(p) => <RowIcon {...p} icon="book-open-page-variant-outline" />}
              right={(p) => <List.Icon {...p} icon="chevron-right" />}
              onPress={() => { tap(); setReader({ path: book.path, again: place === 100 }); }}
            />
          )}
          {opensElsewhere(book) && (
            <>
              {canRead && <Divider />}
              <Row
                title="Open in another app"
                description={phone ? 'As it was made, with its layout and pictures, in your reader app.' : 'As it was made, in the app your laptop opens it with.'}
                left={(p) => <RowIcon {...p} icon="open-in-new" />}
                onPress={() => openFile(book)}
              />
            </>
          )}
        </Surface>
      )}
      {usable && marks.length > 0 && (
        <>
          <SectionLabel count={marks.length}>Bookmarks</SectionLabel>
          <Surface style={card} elevation={0}>
            {(allMarks ? marks : marks.slice(0, SHOWN_MARKS)).map((m, i) => {
              const where = `${percentRead(m.rank, m.rank, m.of)}% in`;
              return (
                <View key={m.rank}>
                  {i > 0 && <Divider />}
                  <TouchableRipple
                    onPress={() => { tap(); setReader({ path: book.path, mark: m }); }} accessibilityRole="button"
                    accessibilityLabel={`Open the bookmark at ${m.title || where}`}
                  >
                    <View style={[styles.peek, styles.mark]}>
                      <View style={[styles.peekBar, { backgroundColor: kindColour(book.format, theme.dark) }]} />
                      <View style={[styles.flex, styles.foundText]}>
                        <Text variant="titleSmall" numberOfLines={1} style={[styles.itemTitle, { color: theme.colors.onSurface }]}>{m.title ? `${m.title} · ${where}` : where}</Text>
                        {!!m.text && <Text variant="bodyMedium" numberOfLines={2} style={[styles.passage, muted]}>{m.text}</Text>}
                      </View>
                      <IconButton
                        icon="close" size={18} style={styles.markOff} iconColor={theme.colors.onSurfaceVariant}
                        accessibilityLabel={`Remove the bookmark at ${m.title || where}`}
                        onPress={() => { tap(); dropMark(m.rank).then(() => setDropped(m)).catch((e) => setToast((e as Error).message)); }}
                      />
                    </View>
                  </TouchableRipple>
                </View>
              );
            })}
            {!allMarks && marks.length > SHOWN_MARKS && (
              <>
                <Divider />
                <MoreRow label={`Show all ${marks.length}`} icon="chevron-down" onPress={() => setAllMarks(true)} />
              </>
            )}
          </Surface>
        </>
      )}
      {quizFiles && book.format !== 'zim' && usable && (
        <QuizCard
          title="Quiz me on this file" about={`${QUIZ_LENGTH} quick questions from what it says.`}
          misses={0} onStart={() => startQuiz({ book: book.title })} onRevisit={() => startQuiz('revisit')}
        />
      )}
      {peeks.length > 0 && (
        <>
          <View style={styles.labelRow}>
            <View style={styles.flex}><SectionLabel>A look inside</SectionLabel></View>
            {book.articles > PEEKS && (
              <Button compact icon="shuffle-variant" onPress={() => setPeekRound((r) => r + 1)} style={styles.shuffle} labelStyle={styles.shuffleLabel}>Show others</Button>
            )}
          </View>
          <Surface style={card} elevation={0}>
            {peeks.map((p, i) => (
              <View key={`${peekRound}-${i}`}>
                {i > 0 && <Divider />}
                <TouchableRipple
                  onPress={() => setPeekOpen(peekOpen === i ? null : i)} onLongPress={hold} accessibilityRole="button"
                  accessibilityLabel={`${p.title || 'Passage'}. ${peekOpen === i ? 'Show less' : 'Show it all'}`}
                >
                  <View style={styles.peek}>
                    <View style={[styles.peekBar, { backgroundColor: kindColour(book.format, theme.dark) }]} />
                    <View style={[styles.flex, styles.foundText]}>
                      {!!p.title && <Text variant="titleSmall" numberOfLines={1} style={[styles.itemTitle, { color: theme.colors.onSurface }]}>{p.title}</Text>}
                      <Text variant="bodyMedium" numberOfLines={peekOpen === i ? undefined : 3} selectable={peekOpen === i} style={[styles.passage, muted]}>{p.shown}</Text>
                    </View>
                  </View>
                </TouchableRipple>
              </View>
            ))}
          </Surface>
        </>
      )}
      {(usable || canDelete) && (
        <Surface style={card} elevation={0}>
          {usable && (
            <View style={styles.pad}>
              <Text variant="titleSmall" style={styles.itemTitle}>When it matches a question in a chat</Text>
              <SegmentedButtons
                value={choice}
                onValueChange={(v) => { setLibraryChoice(book.title, v === 'default' ? null : (v as 'always' | 'never')).catch(() => undefined); }}
                buttons={[
                  { value: 'default', label: usedStraightAway ? 'Use it' : 'Ask first' },
                  { value: 'always', label: 'Always' },
                  { value: 'never', label: 'Never' },
                ]}
              />
              <Text variant="bodySmall" style={muted}>
                {choice === 'always' ? 'Strong matches from it go into the answer straight away, with the source named.'
                  : choice === 'never' ? "It isn't offered in chats. You can still search it here."
                    : usedStraightAway ? 'Like your other libraries: strong matches go into the answer straight away.'
                      : 'Like your other libraries: Aislet answers first, then offers what it found here.'}
              </Text>
            </View>
          )}
          {canDelete && (
            <>
              {usable && <Divider />}
              <Row
                title="Delete this library"
                description={`Frees ${formatSize(book.size)}. You can download it again from library.kiwix.org.`}
                left={(p) => <RowIcon {...p} icon="trash-can-outline" />}
                right={(p) => (
                  <Button
                    mode="contained-tonal" compact style={p.style} textColor={theme.colors.error}
                    onPress={async () => {
                      if (!(await confirm(`Delete ${book.title}?`, `This deletes the file and frees ${formatSize(book.size)}.`))) return;
                      setBookPath(null);
                      await removeLibrary(book.path).catch((e) => setToast((e as Error).message));
                    }}
                  >
                    Delete
                  </Button>
                )}
              />
            </>
          )}
        </Surface>
      )}
    </>
  );

  // Things to sort out before the files themselves: access, the off switch, anything that went wrong, libraries to move.
  const notices: React.ReactNode[] = [];
  if (!access) {
    notices.push(
      <Row
        key="allow"
        title={libraries.lostAccess ? 'Allow access again' : 'Allow access to your library'}
        description={libraries.lostAccess
          ? '"All files access" has been switched off, so your library isn\'t being searched. Allow it again to use it.'
          : `Aislet keeps your library in ${LIBRARY_FOLDER} on your phone, where your Files app can reach it too. That needs "All files access".`}
        left={(p) => <RowIcon {...p} icon="folder-key-outline" />}
        right={(p) => <Button mode="contained" compact style={p.style} onPress={() => allowLibraries().catch((e) => setToast((e as Error).message))}>Allow</Button>}
      />,
    );
  }
  if ((access || books.length > 0) && !settings.useLibraries) {
    notices.push(
      <Row
        key="off"
        title="Your library is switched off"
        description="New files aren't read and chats don't use it. You can switch it on again here."
        left={(p) => <RowIcon {...p} icon="bookshelf" />}
        right={(p) => (
          <Button
            mode="contained-tonal" compact style={p.style}
            onPress={async () => {
              await updateSettings({ useLibraries: true });
              refreshLibraries();
            }}
          >
            Switch on
          </Button>
        )}
      />,
    );
  }
  if (skipped > 0) {
    notices.push(
      <Row
        key="skipped"
        title={`${skipped.toLocaleString('en-GB')} ${skipped === 1 ? "file wasn't" : "files weren't"} read`}
        description="There are too many files in the library folder. Move some to another folder."
        left={(p) => <RowIcon {...p} icon="alert-circle-outline" color={theme.colors.error} />}
      />,
    );
  }
  if (problem) {
    notices.push(
      <Row
        key="problem"
        title="Your files couldn't be read"
        description={problem}
        left={(p) => <RowIcon {...p} icon="alert-circle-outline" color={theme.colors.error} />}
        right={(p) => <Button mode="contained-tonal" compact style={p.style} onPress={() => refreshLibraries()}>Try again</Button>}
      />,
    );
  }
  if (elsewhere.length > 0) {
    const what = elsewhere.length === 1 ? 'a library' : `${elsewhere.length} libraries`;
    notices.push(
      <Row
        key="move"
        title={fromKiwix ? `Move ${what} from Kiwix` : `Move ${what} into Aislet`}
        description={`${elsewhere.map((b) => b.title).join(', ')}. They're moved, not copied, so no extra space is used.`}
        left={(p) => <RowIcon {...p} icon="folder-move-outline" />}
        right={(p) => (
          <Button
            mode="contained-tonal" compact style={p.style} loading={moving} disabled={moving}
            onPress={async () => {
              const ok = await confirm(
                `Move ${elsewhere.length === 1 ? elsewhere[0].title : `${elsewhere.length} libraries`}?`,
                `They'll be in ${LIBRARY_FOLDER} on your phone. ${fromKiwix ? "Kiwix won't see them afterwards, and you can uninstall Kiwix without losing them." : 'Other apps can still open them there.'}`,
                'Move',
              );
              if (!ok) return;
              setMoving(true);
              try {
                setToast(await moveLibraries());
              } catch (e) {
                setToast((e as Error).message);
              } finally {
                setMoving(false);
              }
            }}
          >
            Move
          </Button>
        )}
      />,
    );
  }
  const nothing = access && books.length === 0 && elsewhere.length === 0 && !problem;
  const home = !quiz && !asked && !book; // the page as it opens: nothing searched, no file open, no quiz running
  // One short headline. With both kinds, your files lead, the libraries follow in the small line and the
  // tagline gets the full width below, so nothing wraps beside the button on a phone.
  const filesLine = own.length ? `${own.length.toLocaleString('en-GB')} ${own.length === 1 ? 'file' : 'files'}` : '';
  const librariesLine = kiwix.length ? `${kiwix.length} offline ${kiwix.length === 1 ? 'library' : 'libraries'}` : '';
  const also = filesLine && librariesLine ? `Plus ${librariesLine}.` : '';
  const tagline = reading ? 'Reading new files…' : 'Answers name the file they\u00A0used.';

  if (reader && openBook) {
    return (
      <View style={styles.flex}>
        {/* A file opens from the right, as a page does when you turn to it. */}
        <Appear from="right" distance={24} style={styles.flex}>
          <Reader
            book={openBook} at={reader.at} mark={reader.mark} again={reader.again} onClose={() => setReader(null)} onSay={setToast} onAsk={askPage}
            onOpenFile={opensElsewhere(openBook) ? () => openFile(openBook) : undefined}
          />
        </Appear>
        <Snackbar visible={!!toast} onDismiss={() => setToast(null)} duration={4000}>{toast ?? ''}</Snackbar>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {!inBar && <PageTitle>Library</PageTitle>}

        {home && (
          <View style={styles.header}>
            <View style={styles.flex}>
              <Text variant={inBar ? 'titleLarge' : 'titleMedium'} style={styles.headline}>{filesLine || librariesLine || 'Your library'}</Text>
              <Text variant="bodySmall" style={muted}>{also || tagline}</Text>
            </View>
            {nothing ? null // the empty library's own card has the button
              : addLibraryFiles && access
                ? <Button mode="contained" icon="plus" loading={adding} disabled={adding} onPress={add}>Add files</Button>
                : openLibraryFolder && folder
                  ? <Button mode="contained" icon="folder-open-outline" onPress={openFolder}>Open folder</Button>
                  : null}
            {!!also && <Text variant="bodySmall" style={[muted, styles.tagline]}>{tagline}</Text>}
          </View>
        )}

        {book && !quiz && (
          <View style={styles.hero}>
            <IconButton icon="arrow-left" style={styles.back} accessibilityLabel="Back to all files" onPress={() => { setBookPath(null); setQuery(''); }} />
            <FileBadge book={book} size={48} />
            <View style={styles.flex}>
              <Text variant="titleMedium" numberOfLines={2} style={styles.headline}>{book.title}</Text>
              <Text variant="bodySmall" style={muted}>{describeBook(book, formatSize(book.size), reading)}</Text>
            </View>
            <IconButton
              icon={pins.includes(book.path) ? 'pin' : 'pin-outline'} style={styles.pin}
              iconColor={pins.includes(book.path) ? theme.colors.primary : theme.colors.onSurfaceVariant}
              accessibilityLabel={pins.includes(book.path) ? `Unpin ${book.title}` : `Pin ${book.title} to the top`} onPress={() => pin(book)}
            />
          </View>
        )}

        {quiz === 'revisit' && <Appear key="revisit"><Revisit onClose={() => setQuiz(null)} /></Appear>}
        {quiz && quiz !== 'revisit' && <Appear key="quiz"><Quiz book={quiz.book} onClose={() => setQuiz(null)} onRevisit={() => setQuiz('revisit')} /></Appear>}

        {!quiz && (books.length > 0 || notes.length > 0 || chats.length > 0) && (
          <Searchbar
            placeholder={book ? 'Search in this file' : 'Search your library'}
            value={query}
            onChangeText={setQuery}
            style={[styles.search, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}
            inputStyle={styles.searchInput}
            elevation={0}
          />
        )}

        {!quiz && results}
        {!quiz && inside}

        {home && canRead && last && (
          <CarryOn book={last.book} percent={last.percent} onPress={() => { tap(); setReader({ path: last.book.path }); }} />
        )}
        {home && (quizFiles || quizNotes || misses.length > 0) && (
          <QuizCard
            title="Quiz me"
            about={quizFiles || quizNotes
              ? `${QUIZ_LENGTH} quick questions from your ${quizFiles && quizNotes ? 'files and notes' : quizFiles ? 'files' : 'notes'}. Works offline.`
              : `${misses.length} ${misses.length === 1 ? 'question' : 'questions'} you missed, to look at again.`}
            misses={misses.length}
            onStart={quizFiles || quizNotes ? () => startQuiz({}) : undefined}
            onRevisit={() => startQuiz('revisit')}
          />
        )}

        {home && notices.length > 0 && (
          <Surface style={card} elevation={0}>
            {notices.map((row, i) => <View key={i}>{i > 0 && <Divider />}{row}</View>)}
          </Surface>
        )}
        {home && pinned.length > 0 && (
          <>
            <SectionLabel count={pinned.length} icon="pin-outline">Pinned</SectionLabel>
            <Surface style={card} elevation={0}>{listed(pinned.map(bookRow))}</Surface>
          </>
        )}
        {home && otherKiwix.length > 0 && (
          <>
            <SectionLabel count={otherKiwix.length}>Offline libraries</SectionLabel>
            <Surface style={card} elevation={0}>{listed(otherKiwix.map(bookRow))}</Surface>
          </>
        )}
        {home && otherOwn.length > 0 && (
          <>
            <SectionLabel count={otherOwn.length}>Your files</SectionLabel>
            <Surface style={card} elevation={0}>
              {listed(shown.map(bookRow))}
              {otherOwn.length > shown.length && (
                <>
                  <Divider />
                  <Button compact icon="chevron-down" onPress={() => setShowAll(true)} style={styles.more}>
                    Show all {otherOwn.length.toLocaleString('en-GB')} files
                  </Button>
                </>
              )}
            </Surface>
          </>
        )}
        {home && nothing && (
          <Surface style={[card, styles.blank]} elevation={0}>
            <Shelf />
            <Text variant="titleMedium" style={styles.blankTitle}>Nothing in your library yet</Text>
            <Text variant="bodyMedium" style={[styles.centred, muted]}>
              {phone
                ? `Add manuals, ebooks, saved web pages or your own documents (PDF, EPUB, text, Markdown), and Aislet answers from them offline. Kiwix libraries such as Wikipedia (.zim files from library.kiwix.org) go in ${LIBRARY_FOLDER} with your Files app.`
                : 'Put manuals, ebooks, saved web pages or your own documents (PDF, EPUB, text, Markdown) in the library folder, and Aislet answers from them offline.'}
            </Text>
            {addLibraryFiles
              ? <Button mode="contained" icon="plus" loading={adding} disabled={adding} onPress={add}>Add files</Button>
              : openLibraryFolder && <Button mode="contained" icon="folder-open-outline" onPress={openFolder}>Open folder</Button>}
          </Surface>
        )}
        {home && (access || books.length > 0) && (
          <Button compact icon="cog-outline" onPress={onOpenSettings} style={styles.link}>How chats use your library</Button>
        )}
      </ScrollView>
      <Snackbar visible={!!toast} onDismiss={() => setToast(null)} duration={4000}>{toast ?? ''}</Snackbar>
      <Snackbar
        visible={!!dropped && !toast} onDismiss={() => setDropped(null)} duration={5000}
        action={{ label: 'Undo', onPress: () => { if (dropped) addMark(dropped).catch((e) => setToast((e as Error).message)); } }}
      >
        Bookmark removed.
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { padding: 16, gap: 12, width: '100%', maxWidth: 760, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  headline: { fontFamily: FONT.semibold },
  tagline: { flexBasis: '100%', marginTop: -8 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pin: { margin: 0, marginRight: -8 },
  back: { margin: 0, marginLeft: -8, marginRight: -4 },
  card: { borderRadius: 18, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  search: { height: 48, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { minHeight: 48, fontSize: 15, paddingVertical: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  instead: { paddingHorizontal: 4, marginTop: -6 },
  // A row in a card: a badge, then a title over a line or two
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 62 },
  itemTitle: { fontFamily: FONT.medium },
  track: { height: 3 },
  inset: { marginLeft: 66 },
  insetSmall: { marginLeft: 58 },
  found: { alignItems: 'flex-start', minHeight: 0 },
  foundText: { gap: 3 },
  passage: { lineHeight: 21 },
  fact: { lineHeight: 21, paddingTop: 5 },
  hitActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 6 },
  // A passage on a file's page, with a bar in the colour of the file's kind, as a quotation has
  peek: { flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  peekBar: { width: 3, borderRadius: 2, opacity: 0.7 },
  mark: { paddingRight: 4 },
  markOff: { margin: 0, alignSelf: 'center' },
  shuffle: { marginVertical: -4 },
  shuffleLabel: { fontSize: 13 },
  pad: { padding: 16, gap: 10 },
  none: { alignItems: 'center', gap: 8, padding: 22 },
  centred: { textAlign: 'center' },
  more: { alignSelf: 'center', marginVertical: 4 },
  blank: { alignItems: 'center', gap: 10, padding: 28 },
  blankTitle: { fontFamily: FONT.semibold, textAlign: 'center' },
  link: { alignSelf: 'center' },
});
