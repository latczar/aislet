import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Button, Divider, IconButton, Text, useTheme } from 'react-native-paper';
import { type Reminder, cancelReminder, listReminders, remindersSupported, whenLabel } from '../reminders';
import { useBackCloses } from './back';
import { PageTitle } from './PageTitle';
import { useStore } from '../store';
import type { Note } from '../types';
import { confirm, formatWhen } from './confirm';
import { FeatureCard, Pill, SectionLabel } from './libraryBits';
import { Card, Empty, Row, RowIcon } from './rows';
import { Appear } from './motion';
import { FONT, SPACE, STATUS_COLOURS } from './theme';

function Editor({ note, onDone }: { note: Partial<Note>; onDone: () => void }) {
  const theme = useTheme();
  const { saveNote, deleteNote } = useStore();
  const [title, setTitle] = useState(note.title ?? '');
  const [text, setText] = useState(note.text ?? '');
  const [saving, setSaving] = useState(false);
  // Back keeps what was written (as notes apps do) and closes the editor, rather than leaving the page and losing it.
  const keepAndClose = useCallback(() => {
    const changed = title !== (note.title ?? '') || text !== (note.text ?? '');
    if (changed && text.trim()) saveNote({ id: note.id, title, text }).catch(() => undefined);
    onDone();
  }, [title, text, note, saveNote, onDone]);
  useBackCloses(true, keepAndClose);
  const plain = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text variant="headlineSmall" style={styles.h1}>{note.id ? 'Edit note' : 'New note'}</Text>
      {/* One sheet of paper: the title, a rule, then the note itself. */}
      <Card>
        <TextInput
          style={[styles.titleBox, { color: theme.colors.onSurface }, plain]}
          placeholder="Title"
          placeholderTextColor={theme.colors.onSurfaceDisabled}
          cursorColor={theme.colors.primary}
          value={title}
          onChangeText={setTitle}
        />
        <Divider />
        <TextInput
          style={[styles.body, { color: theme.colors.onSurface }, plain]}
          placeholder="Anything you want your assistant to know: plans, lists, how-tos…"
          placeholderTextColor={theme.colors.onSurfaceVariant}
          cursorColor={theme.colors.primary}
          value={text}
          onChangeText={setText}
          multiline
          textAlignVertical="top"
        />
      </Card>
      <View style={styles.actions}>
        {note.id && (
          <Button
            textColor={theme.colors.error}
            onPress={async () => {
              if (await confirm('Delete this note?', title)) {
                await deleteNote(note.id!);
                onDone();
              }
            }}
          >
            Delete
          </Button>
        )}
        <View style={styles.flex} />
        <Button onPress={onDone}>Cancel</Button>
        <Button
          mode="contained"
          loading={saving}
          disabled={!text.trim() || saving}
          onPress={async () => {
            setSaving(true);
            await saveNote({ id: note.id, title, text });
            setSaving(false);
            onDone();
          }}
        >
          Save
        </Button>
      </View>
    </ScrollView>
  );
}

/** Reminders set from a chat ("Remind you to …?"), soonest first, each with Done. Hidden when there are none. */
function RemindersCard() {
  const theme = useTheme();
  const [items, setItems] = useState<Reminder[]>(() => listReminders());
  const reload = useCallback(() => setItems(listReminders()), []);
  // Done or Tomorrow on a notification changes the list while the app is in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') reload(); });
    return () => sub.remove();
  }, [reload]);
  if (!remindersSupported || !items.length) return null;
  return (
    <View style={styles.group}>
      <SectionLabel count={items.length}>Reminders</SectionLabel>
      <Card>
        {items.map((r, i) => (
          <View key={r.id}>
            {i > 0 && <Divider />}
            <Row
              title={r.text}
              titleNumberOfLines={2}
              description={r.due ? 'Due now' : whenLabel(r.at)}
              // Amber only when it's due: the one row here that wants something from you.
              left={(p) => <RowIcon {...p} icon={r.due ? 'bell-ring-outline' : 'bell-outline'} color={r.due ? STATUS_COLOURS.problem : undefined} />}
              right={(p) => (
                <IconButton
                  icon="check" size={20} style={[p.style, styles.done]} iconColor={theme.colors.onSurfaceVariant}
                  accessibilityLabel={`Done: ${r.text}`}
                  onPress={() => { cancelReminder(r.id).catch(() => undefined).finally(reload); }}
                />
              )}
            />
          </View>
        ))}
      </Card>
    </View>
  );
}

/** `open` is the id of a note to open straight away (one the Library's search found); `onOpened` says it's been taken. */
export function NotesView({ inBar, open, onOpened }: { inBar?: boolean; open?: string | null; onOpened?: () => void }) {
  const { notes } = useStore();
  const [editing, setEditing] = useState<Partial<Note> | null>(null);
  useEffect(() => {
    if (!open) return;
    const note = notes.find((n) => n.id === open);
    if (note) setEditing(note);
    onOpened?.();
  }, [open, notes, onOpened]);

  if (editing) return <Appear from="right" distance={24} style={styles.flex}><Editor note={editing} onDone={() => setEditing(null)} /></Appear>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <PageTitle inBar={inBar}>Notes</PageTitle>
      <FeatureCard icon="note-edit-outline" title="Things worth keeping" about="Your assistant searches these when they help answer you.">
        <Pill icon="plus" label="New note" onPress={() => setEditing({})} />
      </FeatureCard>
      <RemindersCard />
      {notes.length === 0 ? (
        <Card>
          <Empty icon="note-text-outline" title="No notes yet" about="Add things like routines, plans or lists you want it to know." />
        </Card>
      ) : (
        <View style={styles.group}>
          <SectionLabel count={notes.length}>Your notes</SectionLabel>
          <Card>
            {notes.map((n, i) => (
              <View key={n.id}>
                {i > 0 && <Divider style={styles.inset} />}
                <Row
                  title={n.title}
                  description={`${formatWhen(n.updated)} · ${n.text.replace(/\s+/g, ' ').slice(0, 80)}`}
                  descriptionNumberOfLines={1}
                  left={(p) => <RowIcon {...p} icon="note-text-outline" />}
                  onPress={() => setEditing(n)}
                />
              </View>
            ))}
          </Card>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACE.page, gap: SPACE.gap, width: '100%', maxWidth: 760, alignSelf: 'center' },
  h1: { fontFamily: FONT.semibold },
  group: { gap: 6 },
  inset: { marginLeft: 62 },
  done: { margin: 0 },
  titleBox: { fontFamily: FONT.semibold, fontSize: 18, paddingHorizontal: 16, paddingVertical: 12, minHeight: 50 },
  body: { fontFamily: FONT.regular, fontSize: 16, lineHeight: 24, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, minHeight: 240 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
});
