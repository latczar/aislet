// Layout: a sidebar on the PC; on the phone, a menu (☰) that slides in with chats, Memory, Notes, Library and Settings.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, AppState, Image, Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Button, Icon, IconButton, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_NAME } from '../config';
import { useStore } from '../store';
import { tap } from './actions';
import { useBackCloses } from './back';
import { ChatList } from './ChatList';
import { ChatHeader, ChatView } from './ChatView';
import { LibraryView } from './LibraryView';
import { MemoryView } from './MemoryView';
import { NotesView } from './NotesView';
import { SettingsView } from './SettingsView';
import { backUp } from '../backup';
import { KEYS, save } from '../storage';
import { useKeyboardInset } from './keyboard';
import { type Incoming, useIncomingShare } from './share';
import { focusSoon, useShortcuts } from './shortcuts';
import { type WidgetAction, useWidgetLinks } from '../widget';
import { useQuestionLinks } from '../dailyQuestion';
import { Appear, Sink, useSlide } from './motion';
import { FONT } from './theme';

type ViewKey = 'chat' | 'memory' | 'notes' | 'library' | 'settings';
const ALL_ROUTES = [
  { key: 'chat', title: 'Chat', focusedIcon: 'message-text', unfocusedIcon: 'message-text-outline' },
  { key: 'memory', title: 'Memory', focusedIcon: 'brain', unfocusedIcon: 'brain' },
  { key: 'notes', title: 'Notes', focusedIcon: 'note-text', unfocusedIcon: 'note-text-outline' },
  { key: 'library', title: 'Library', focusedIcon: 'bookshelf', unfocusedIcon: 'bookshelf' },
  { key: 'settings', title: 'Settings', focusedIcon: 'cog', unfocusedIcon: 'cog-outline' },
] as const;

export function Shell() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { newChat, askQuestion, busy, stop, snapshot, startView, memories, notes, loaded, libraries } = useStore();
  // The Library page is left out where this build can't read libraries at all.
  const ROUTES = useMemo(() => ALL_ROUTES.filter((r) => r.key !== 'library' || libraries.supported), [libraries.supported]);
  const [view, setView] = useState<ViewKey>(() => (ROUTES.some((r) => r.key === startView) ? (startView as ViewKey) : 'chat'));
  const [noteToOpen, setNoteToOpen] = useState<string | null>(null); // a note the Library's search found
  const [chatsOpen, setChatsOpen] = useState(false);
  // The menu slides in from the left over a dimmed page, and stays drawn until it has slid away again.
  const slide = useSlide(chatsOpen);
  const [settingsHome, setSettingsHome] = useState(0); // Settings chosen in the menu while on one of its pages: back to its list
  const [shared, setShared] = useState<Incoming | null>(null);     // arrived from another app
  const [incoming, setIncoming] = useState<Incoming | null>(null); // handed to the message box
  const keyboard = useKeyboardInset();
  const wide = width >= 900;
  // On the phone, Back from Memory, Notes or Settings goes to the chat instead of leaving the app.
  const toChat = useCallback(() => setView('chat'), []);
  // Not switched off while the menu is open (the menu handles Back itself then): switching it back on would put it
  // ahead of a page's own Back, and Back in the middle of a quiz would jump to the chat.
  useBackCloses(!wide && view !== 'chat', toChat);
  const menu = wide ? undefined : (
    <IconButton icon="menu" onPress={() => { tap(); setChatsOpen(true); }} accessibilityLabel="Menu" />
  );

  // "Share to Aislet" from another app opens a new chat with it in the message box. A reply that's
  // still being written is stopped first, since a new chat can't start until it ends.
  useIncomingShare((s) => {
    if (busy) stop();
    setShared(s);
  });
  useEffect(() => {
    if (!shared || busy) return;
    newChat();
    setView('chat');
    setChatsOpen(false);
    setIncoming(shared);
    setShared(null);
  }, [shared, busy, newChat]);
  const takeIncoming = useCallback(() => setIncoming(null), []);

  // The home-screen widget opens a new chat, ready to type in or, from its round button, talking hands-free.
  const [widget, setWidget] = useState<WidgetAction | null>(null);
  const [talkRequest, setTalkRequest] = useState(0);
  useWidgetLinks((action) => {
    if (busy) stop();
    setWidget(action);
  });
  useEffect(() => {
    if (!widget || busy) return;
    newChat();
    setView('chat');
    setChatsOpen(false);
    setWidget(null);
    if (widget === 'talk') setTalkRequest(Date.now());
    else focusSoon('message');
  }, [widget, busy, newChat]);

  // Tapping the question a day's notification opens a chat that starts with the question, ready to answer.
  const [question, setQuestion] = useState<string | null>(null);
  useQuestionLinks((q) => {
    if (busy) stop();
    setQuestion(q);
  });
  useEffect(() => {
    if (!question || busy || !loaded) return;
    askQuestion(question);
    setView('chat');
    setChatsOpen(false);
    setQuestion(null);
    focusSoon('message');
  }, [question, busy, loaded, askQuestion]);

  // Remember the screen, so coming back to the app opens it again.
  useEffect(() => {
    save(KEYS.lastView, view).catch(() => undefined);
  }, [view]);

  // The daily encrypted backup (phone, when it's on): checked at launch and whenever the app comes back.
  useEffect(() => {
    const check = () => { backUp(snapshot()).catch(() => undefined); }; // a failure shows in Settings
    const first = setTimeout(check, 5000); // after the app has settled
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => {
      clearTimeout(first);
      sub.remove();
    };
  }, [snapshot]);

  const content =
    view === 'chat' ? <ChatView onOpenSettings={() => setView('settings')} incoming={incoming} onIncomingTaken={takeIncoming} talkRequest={talkRequest} />
      : view === 'memory' ? <MemoryView onStartInterview={() => setView('chat')} inBar={!wide} />
        : view === 'notes' ? <NotesView inBar={!wide} open={noteToOpen} onOpened={() => setNoteToOpen(null)} />
          : view === 'library' ? (
            <LibraryView
              inBar={!wide}
              onOpenChat={() => setView('chat')}
              onOpenNote={(id) => { setNoteToOpen(id); setView('notes'); }}
              onOpenMemory={() => setView('memory')}
              onOpenSettings={() => setView('settings')}
            />
          )
            : <SettingsView inBar={!wide} home={settingsHome} onOpenLibrary={libraries.supported ? () => setView('library') : undefined} />;

  const startChat = () => {
    tap();
    newChat();
    setView('chat');
  };
  // What's in each place, for its tile in the phone's menu and beside its name in the laptop's sidebar.
  const facts = memories.filter((m) => !m.until).length;
  const holds: Record<string, [number, string] | undefined> = {
    memory: [facts, facts === 1 ? 'fact' : 'facts'],
    notes: [notes.length, notes.length === 1 ? 'note' : 'notes'],
    library: [libraries.books.length, libraries.books.length === 1 ? 'file' : 'files'],
  };

  useShortcuts({
    newChat: () => {
      if (busy) return;
      startChat();
      setChatsOpen(false);
      focusSoon('message');
    },
    typeMessage: () => {
      setChatsOpen(false);
      setView('chat');
      focusSoon('message');
    },
    searchChats: () => {
      if (!wide) setChatsOpen(true);
      focusSoon('search');
    },
  });

  if (wide) {
    return (
      <View style={[styles.row, { backgroundColor: theme.colors.background }]}>
        <View style={[styles.sidebar, { backgroundColor: theme.colors.surfaceVariant, borderRightColor: theme.colors.outlineVariant }]}>
          <View style={styles.brand}>
            <Image source={require('../../assets/icon.png')} style={styles.brandIcon} />
            <Text variant="titleMedium" style={styles.brandText}>{APP_NAME}</Text>
          </View>
          <Button mode="contained" icon="plus" onPress={startChat} disabled={busy} style={styles.newChat} contentStyle={styles.newChatInner}>
            New chat
          </Button>
          <View style={styles.flex}>
            <ChatList onPicked={() => setView('chat')} />
          </View>
          <View style={[styles.nav, { borderTopColor: theme.colors.outlineVariant }]}>
            {ROUTES.slice(1).map((r) => {
              const on = view === r.key;
              const count = holds[r.key]?.[0];
              return (
                <Pressable
                  key={r.key} accessibilityRole="button" accessibilityState={{ selected: on }}
                  onPress={() => { if (r.key === 'settings' && on) setSettingsHome((n) => n + 1); setView(r.key); }}
                  style={({ pressed }) => [styles.navRow, (on || pressed) && { backgroundColor: on ? theme.colors.surface : theme.colors.surfaceDisabled },
                    on && { borderColor: theme.colors.outlineVariant }]}
                >
                  <Icon source={on ? r.focusedIcon : r.unfocusedIcon} size={20} color={on ? theme.colors.onSurface : theme.colors.onSurfaceVariant} />
                  <Text variant="labelLarge" style={[styles.flex, on && styles.brandText, { color: on ? theme.colors.onSurface : theme.colors.onSurfaceVariant }]}>{r.title}</Text>
                  {!!count && <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>{count.toLocaleString('en-GB')}</Text>}
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.flex}>
          {view === 'chat' && <ChatHeader />}
          {/* A page fades in, rising a little, when you move to it. */}
          <Appear key={view} distance={8} duration={180} style={styles.flex}>{content}</Appear>
        </View>
      </View>
    );
  }

  const go = (key: ViewKey) => {
    tap();
    if (key === 'settings' && view === 'settings') setSettingsHome((n) => n + 1);
    setView(key);
    setChatsOpen(false);
  };
  const sheetWidth = Math.min(360, width * 0.84);
  return (
    <View
      ref={keyboard.ref}
      onLayout={keyboard.onLayout}
      style={[styles.flex, { backgroundColor: theme.colors.background, paddingTop: insets.top, paddingBottom: keyboard.inset }]}
    >
      {view === 'chat' ? (
        <ChatHeader
          left={menu}
          right={<IconButton icon="square-edit-outline" onPress={startChat} disabled={busy} accessibilityLabel="New chat" />}
        />
      ) : (
        <View style={[styles.pageBar, { borderBottomColor: theme.colors.outlineVariant }]}>
          {menu}
          <Text variant="titleLarge" style={styles.brandText}>{ROUTES.find((r) => r.key === view)?.title}</Text>
        </View>
      )}
      <View style={[styles.flex, { paddingBottom: keyboard.open && keyboard.inset > 0 ? 0 : insets.bottom }]}>
        <Appear key={view} distance={8} duration={180} style={styles.flex}>{content}</Appear>
      </View>

      <Modal visible={slide.shown} transparent animationType="none" onRequestClose={() => setChatsOpen(false)} statusBarTranslucent>
        <View style={styles.sheetRow}>
          <Animated.View
            style={[styles.sheet, {
              width: sheetWidth, backgroundColor: theme.colors.background, paddingTop: insets.top + 12, paddingBottom: insets.bottom,
              transform: [{ translateX: slide.at.interpolate({ inputRange: [0, 1], outputRange: [-sheetWidth, 0] }) }],
            }]}
          >
            <View style={styles.sheetHead}>
              <Image source={require('../../assets/icon.png')} style={styles.brandIcon} />
              <Text variant="titleLarge" style={[styles.flex, styles.brandText]}>{APP_NAME}</Text>
            </View>
            {/* The places as tiles, with what's in them, above the chats: quicker to reach than a list at the bottom. */}
            <View style={styles.tiles}>
              {ROUTES.map((r) => {
                const on = view === r.key;
                const count = holds[r.key] ? holds[r.key]!.join(' ') : '';
                const ink = on ? theme.colors.onPrimary : theme.colors.onSurface;
                return (
                  <Sink
                    key={r.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => go(r.key)}
                    style={styles.tileSlot}
                    face={({ pressed }) => [styles.tile, {
                      // Where you are is the one dark tile, like the dark card a page gives its main action.
                      backgroundColor: on ? theme.colors.primary : pressed ? theme.colors.surfaceVariant : theme.colors.surface,
                      borderColor: on ? theme.colors.primary : theme.colors.outlineVariant,
                    }]}
                  >
                    <Icon source={on ? r.focusedIcon : r.unfocusedIcon} size={22} color={ink} />
                    <Text variant="labelMedium" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.tileText, { color: ink }]}>{r.title}</Text>
                    {!!count && <Text variant="labelSmall" numberOfLines={1} style={{ color: on ? theme.colors.onPrimary : theme.colors.onSurfaceVariant, opacity: on ? 0.72 : 1 }}>{count}</Text>}
                  </Sink>
                );
              })}
            </View>
            <View style={styles.flex}>
              <ChatList
                onPicked={() => { setView('chat'); setChatsOpen(false); }}
                action={(
                  <IconButton
                    mode="contained" icon="plus" size={22} accessibilityLabel="New chat" disabled={busy}
                    containerColor={theme.colors.primary} iconColor={theme.colors.onPrimary}
                    style={styles.newChatSmall}
                    onPress={() => { startChat(); setChatsOpen(false); }}
                  />
                )}
              />
            </View>
          </Animated.View>
          <Animated.View style={[styles.flex, { opacity: slide.at }]}>
            <Pressable style={styles.scrim} onPress={() => setChatsOpen(false)} accessibilityLabel="Close menu" />
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  sidebar: { width: 292, paddingTop: 18, borderRightWidth: StyleSheet.hairlineWidth },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingBottom: 16 },
  brandIcon: { width: 30, height: 30, borderRadius: 9 },
  brandText: { fontFamily: FONT.semibold },
  newChat: { marginHorizontal: 12, marginBottom: 10, borderRadius: 14 },
  newChatInner: { height: 44, justifyContent: 'flex-start' },
  newChatSmall: { margin: 0, width: 40, height: 40, borderRadius: 12 },
  nav: { padding: 8, gap: 2, borderTopWidth: StyleSheet.hairlineWidth },
  navRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40, paddingHorizontal: 12, borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent',
  },
  sheetRow: { flex: 1, flexDirection: 'row' },
  sheet: { maxWidth: 360 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingBottom: 10 },
  pageBar: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 56, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  // Five tiles share a phone's width, so they keep every pixel for their names: "Settings" has to fit at 360 wide.
  tiles: { flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingBottom: 12 },
  // The slot is what the row sizes (five across, all one height); the tile fills it and is what sinks when pressed.
  tileSlot: { flex: 1, minWidth: 0 },
  tile: { flexGrow: 1, alignItems: 'center', gap: 2, paddingVertical: 9, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  tileText: { fontFamily: FONT.medium, letterSpacing: 0 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
});
