import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Icon, IconButton, Searchbar, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { type ChatIndex, findChats } from '../brain';
import { useStore } from '../store';
import type { ChatSummary } from '../types';
import { tap } from './actions';
import { confirm } from './confirm';
import { Row, RowIcon } from './rows';
import { registerFocus } from './shortcuts';
import { FONT } from './theme';

/** The PC has a mouse and a wide list, so each row keeps its three buttons. A phone row has one, which opens a list of choices (as holding the row does). */
const POINTER = Platform.OS === 'web';

function group(chats: ChatSummary[]): [string, ChatSummary[]][] {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const day = 86_400_000;
  const buckets: Record<string, ChatSummary[]> = { Pinned: [], Today: [], Yesterday: [], 'Previous 7 days': [], Older: [] };
  for (const c of [...chats].sort((a, b) => b.updated - a.updated)) {
    if (c.pinned) buckets.Pinned.push(c);
    else if (c.updated >= startOfToday) buckets.Today.push(c);
    else if (c.updated >= startOfToday - day) buckets.Yesterday.push(c);
    else if (c.updated >= startOfToday - 7 * day) buckets['Previous 7 days'].push(c);
    else buckets.Older.push(c);
  }
  return Object.entries(buckets).filter(([, list]) => list.length);
}

/** `action` is a button to sit beside the search box (the phone's New chat), so the two share one row. */
export function ChatList({ onPicked, action }: { onPicked?: () => void; action?: React.ReactNode }) {
  const theme = useTheme();
  const { chats, chat, openChat, deleteChat, pinChat, archiveChats, searchIndex } = useStore();
  const [query, setQuery] = useState('');
  // The chat whose choices are showing (phone). It stays set while the dialog closes, so its rows don't empty first.
  const [picked, setPicked] = useState<ChatSummary | null>(null);
  const [choosing, setChoosing] = useState(false);
  // The row under the mouse (laptop): its buttons show only then, and on the open chat, so titles keep the room.
  const [hovered, setHovered] = useState<string | null>(null);
  const choose = (c: ChatSummary) => { tap(); setPicked(c); setChoosing(true); };
  const q = query.trim().toLowerCase();
  // What the chats say, read once when a search starts and again when a chat changes: typing only filters it.
  const [index, setIndex] = useState<ChatIndex | null>(null);
  const searching = !!q;
  useEffect(() => {
    if (!searching) { setIndex(null); return undefined; }
    let live = true;
    searchIndex().then((i) => { if (live) setIndex(i); }).catch(() => undefined); // titles are still searched
    return () => { live = false; };
  }, [searching, chats, searchIndex]);
  const [showArchived, setShowArchived] = useState(false);
  const search = useRef<{ focus(): void }>(null);
  const searchable = chats.length > 4 || !!action;
  useEffect(() => (searchable ? registerFocus('search', () => search.current?.focus()) : undefined), [searchable]);
  const { groups, archived, inside } = useMemo(() => {
    const terms = q.split(/\s+/).filter(Boolean);
    // A chat matches when its title, or one thing said in it, holds every word typed.
    const inside = index && terms.length ? findChats(index, q) : {};
    const found = terms.length
      ? chats.filter((c) => { const t = c.title.toLowerCase(); return terms.every((w) => t.includes(w)) || c.id in inside; })
      : chats;
    return {
      groups: group(found.filter((c) => !c.archived)),
      archived: found.filter((c) => c.archived).sort((a, b) => b.updated - a.updated),
      inside,
    };
  }, [chats, q, index]);
  const muted = { color: theme.colors.onSurfaceVariant };

  const row = (c: ChatSummary) => {
    const open = c.id === chat?.id;
    const tools = POINTER && (open || hovered === c.id);
    return (
    <TouchableRipple
      key={c.id}
      onPress={() => { openChat(c.id); onPicked?.(); }}
      onLongPress={POINTER ? undefined : () => choose(c)}
      {...(POINTER ? { onHoverIn: () => setHovered(c.id), onHoverOut: () => setHovered((h) => (h === c.id ? null : h)) } : null)}
      style={[styles.row, open && { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}
      borderless
    >
      <View style={styles.rowInner}>
        <View style={styles.title}>
          <Text variant="bodyMedium" numberOfLines={1} style={[open && styles.openTitle, c.archived && muted]}>{c.title}</Text>
          {!!inside[c.id] && <Text variant="bodySmall" numberOfLines={1} style={muted}>{inside[c.id]}</Text>}
        </View>
        {!tools && c.pinned && !c.archived && (
          <View style={styles.pinMark}><Icon source="pin" size={15} color={theme.colors.onSurfaceVariant} /></View>
        )}
        {!POINTER && (
          <IconButton
            icon="dots-vertical"
            size={18}
            iconColor={theme.colors.onSurfaceVariant}
            style={styles.rowAction}
            accessibilityLabel="Chat choices"
            onPress={() => choose(c)}
          />
        )}
        {tools && !c.archived && (
          <IconButton
            icon={c.pinned ? 'pin' : 'pin-outline'}
            size={16}
            iconColor={c.pinned ? theme.colors.primary : theme.colors.onSurfaceVariant}
            style={styles.rowTool}
            accessibilityLabel={c.pinned ? 'Unpin chat' : 'Pin chat'}
            onPress={() => { tap(); pinChat(c.id, !c.pinned); }}
          />
        )}
        {tools && <IconButton
          icon={c.archived ? 'archive-arrow-up-outline' : 'archive-arrow-down-outline'}
          size={16}
          iconColor={theme.colors.onSurfaceVariant}
          style={styles.rowTool}
          accessibilityLabel={c.archived ? 'Unarchive chat' : 'Archive chat'}
          onPress={() => { tap(); archiveChats([c.id], !c.archived); }}
        />}
        {tools && <IconButton
          icon="trash-can-outline"
          size={16}
          iconColor={theme.colors.onSurfaceVariant}
          style={styles.rowTool}
          accessibilityLabel="Delete chat"
          onPress={async () => {
            if (await confirm('Delete this chat?', c.title)) deleteChat(c.id);
          }}
        />}
      </View>
    </TouchableRipple>
    );
  };

  return (
    <View style={styles.flex}>
      {searchable && (
        <View style={styles.top}>
          <Searchbar
            ref={search as never}
            placeholder="Search chats"
            value={query}
            onChangeText={setQuery}
            style={[styles.search, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}
            inputStyle={styles.searchInput}
            elevation={0}
          />
          {action}
        </View>
      )}
      {!chats.length ? (
        <Text variant="bodyMedium" style={[styles.empty, muted]}>Your chats will appear here.</Text>
      ) : !groups.length && !archived.length ? (
        <Text variant="bodyMedium" style={[styles.empty, muted]}>No chats match “{query}”.</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {!groups.length && !query.trim() && (
            <Text variant="bodyMedium" style={[styles.empty, muted]}>All your chats are archived.</Text>
          )}
          {groups.map(([label, list]) => (
            <View key={label}>
              <Text variant="labelMedium" style={[styles.section, styles.sectionText, muted]}>{label}</Text>
              {list.map(row)}
            </View>
          ))}
          {archived.length > 0 && (
            <View>
              <View style={styles.archivedHead}>
                <TouchableRipple
                  onPress={() => { tap(); setShowArchived((s) => !s); }}
                  style={styles.archivedToggle}
                  borderless
                  accessibilityRole="button"
                  accessibilityLabel={`${showArchived ? 'Hide' : 'Show'} archived chats`}
                >
                  <Text variant="labelMedium" style={[styles.sectionText, muted]}>
                    Archived ({archived.length}) {showArchived ? '▾' : '▸'}
                  </Text>
                </TouchableRipple>
                {showArchived && archived.length > 1 && (
                  <Button compact mode="text" onPress={() => { tap(); archiveChats(archived.map((c) => c.id), false); }}>
                    Unarchive all
                  </Button>
                )}
              </View>
              {(showArchived || !!query.trim()) && archived.map(row)}
            </View>
          )}
        </ScrollView>
      )}
      {/* On a phone the chat list is itself inside a Modal, where a Paper dialog (a Portal at the app's root) would
          open behind it. So this is a Modal of its own, like the attach menu: a tap outside or Back closes it. */}
      <Modal visible={choosing} transparent animationType="fade" onRequestClose={() => setChoosing(false)} statusBarTranslucent>
        <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={() => setChoosing(false)} accessibilityLabel="Close the chat choices" />
        <View style={styles.choicesWrap} pointerEvents="box-none">
          <Surface elevation={3} style={[styles.choices, { backgroundColor: theme.colors.elevation.level3 }]}>
            <Text variant="titleMedium" numberOfLines={2} style={styles.choicesTitle}>{picked?.title}</Text>
            {picked && !picked.archived && (
              <Row
                title={picked.pinned ? 'Unpin' : 'Pin to the top'}
                accessibilityLabel={picked.pinned ? 'Unpin chat' : 'Pin chat'}
                left={(p) => <RowIcon {...p} icon={picked.pinned ? 'pin-off-outline' : 'pin-outline'} />}
                onPress={() => { setChoosing(false); pinChat(picked.id, !picked.pinned); }}
              />
            )}
            {picked && (
              <Row
                title={picked.archived ? 'Unarchive' : 'Archive'}
                accessibilityLabel={picked.archived ? 'Unarchive chat' : 'Archive chat'}
                description={picked.archived ? undefined : 'Kept, but out of the list'}
                left={(p) => <RowIcon {...p} icon={picked.archived ? 'archive-arrow-up-outline' : 'archive-arrow-down-outline'} />}
                onPress={() => { setChoosing(false); archiveChats([picked.id], !picked.archived); }}
              />
            )}
            {picked && (
              <Row
                title="Delete"
                accessibilityLabel="Delete chat"
                titleStyle={{ color: theme.colors.error }}
                left={(p) => <RowIcon {...p} icon="trash-can-outline" color={theme.colors.error} />}
                onPress={async () => {
                  setChoosing(false);
                  if (await confirm('Delete this chat?', picked.title)) deleteChat(picked.id);
                }}
              />
            )}
            <Button onPress={() => setChoosing(false)} style={styles.cancel}>Cancel</Button>
          </Surface>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 6 },
  search: { flex: 1, height: 40, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { minHeight: 40, fontSize: 14, paddingVertical: 0 },
  list: { paddingHorizontal: 8, paddingBottom: 12 },
  section: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4 },
  sectionText: { fontFamily: FONT.semibold, letterSpacing: 0.2 },
  row: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' },
  rowInner: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 4, minHeight: 40 },
  title: { flex: 1, paddingVertical: 4 },
  openTitle: { fontFamily: FONT.medium },
  rowAction: { margin: 0 },
  rowTool: { margin: 0, width: 30, height: 30 },
  pinMark: { paddingHorizontal: 6 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.4)' },
  choicesWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  choices: { width: '100%', maxWidth: 420, borderRadius: 24, paddingTop: 20, paddingBottom: 8 },
  choicesTitle: { fontFamily: FONT.semibold, paddingHorizontal: 20, paddingBottom: 8 },
  cancel: { alignSelf: 'flex-end', marginRight: 12, marginTop: 4 },
  empty: { padding: 16 },
  archivedHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8 },
  archivedToggle: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
});
