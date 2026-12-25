import React, { useCallback, useEffect, useState } from 'react';
import { AppState, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Divider, IconButton, List, Surface, Text, useTheme } from 'react-native-paper';
import { type Reminder, cancelReminder, listReminders, remindersSupported, whenLabel } from '../reminders';
import { useBackCloses } from './back';
import { PageTitle } from './PageTitle';
import { useStore } from '../store';
import type { Note } from '../types';
import { Field } from './Field';
import { confirm, formatWhen } from './confirm';
import { FONT } from './theme';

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

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text variant="headlineSmall" style={styles.h1}>{note.id ? 'Edit note' : 'New note'}</Text>
      <Field mode="outlined" label="Title" value={title} onChangeText={setTitle} />
      <Field
        mode="outlined"
        label="Note"
        value={text}
        onChangeText={setText}
        multiline
        style={styles.body}
        placeholder="Anything you want your assistant to know: plans, lists, how-tos…"
      />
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
    <Surface style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]} elevation={0}>
      <List.Subheader>Reminders</List.Subheader>
      {items.map((r) => (
        <View key={r.id}>
          <Divider />
          <List.Item
            style={styles.tight}
            title={r.text}
            titleNumberOfLines={2}
            description={r.due ? 'Due now' : whenLabel(r.at)}
            left={(p) => <List.Icon {...p} icon={r.due ? 'bell-ring-outline' : 'bell-outline'} />}
            right={() => (
              <IconButton
                icon="check" accessibilityLabel={`Done: ${r.text}`}
                onPress={() => { cancelReminder(r.id).catch(() => undefined).finally(reload); }}
              />
            )}
          />
        </View>
      ))}
    </Surface>
  );
}

/** `open` is the id of a note to open straight away (one the Library's search found); `onOpened` says it's been taken. */
export function NotesView({ inBar, open, onOpened }: { inBar?: boolean; open?: string | null; onOpened?: () => void }) {
  const theme = useTheme();
  const { notes } = useStore();
  const [editing, setEditing] = useState<Partial<Note> | null>(null);
  useEffect(() => {
    if (!open) return;
    const note = notes.find((n) => n.id === open);
    if (note) setEditing(note);
    onOpened?.();
  }, [open, notes, onOpened]);

  if (editing) return <Editor note={editing} onDone={() => setEditing(null)} />;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <PageTitle inBar={inBar}>Notes</PageTitle>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Your assistant searches these when they help answer you.
          </Text>
        </View>
        <Button mode="contained" icon="plus" onPress={() => setEditing({})}>New note</Button>
      </View>
      <RemindersCard />
      <Surface style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]} elevation={0}>
        {notes.length === 0 ? (
          <Text variant="bodyMedium" style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>
            No notes yet. Add things like routines, plans or lists you want it to know.
          </Text>
        ) : (
          notes.map((n, i) => (
            <View key={n.id}>
              {i > 0 && <Divider />}
              <List.Item
                style={styles.tight}
                title={n.title}
                description={`${formatWhen(n.updated)} · ${n.text.replace(/\s+/g, ' ').slice(0, 80)}`}
                descriptionNumberOfLines={1}
                left={(p) => <List.Icon {...p} icon="note-text-outline" />}
                onPress={() => setEditing(n)}
              />
            </View>
          ))
        )}
      </Surface>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12, width: '100%', maxWidth: 760, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  h1: { fontFamily: FONT.semibold },
  card: { borderRadius: 16, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  tight: { paddingVertical: 4 }, // half Paper's own row padding, like Row in rows.tsx
  body: { minHeight: 240 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  empty: { padding: 16 },
});
