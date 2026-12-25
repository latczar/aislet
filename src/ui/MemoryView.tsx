import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { ActivityIndicator, Button, Checkbox, Dialog, Divider, IconButton, Portal, Searchbar, Snackbar, Text, useTheme } from 'react-native-paper';
import { PageTitle } from './PageTitle';
import { CATEGORIES, type TidyChange, factSummary } from '../brain';
import { questionSupported } from '../dailyQuestion';
import { QuestionRows } from './QuestionRows';
import { type TidyUndo, useStore } from '../store';
import type { Memory } from '../types';
import { Field } from './Field';
import { confirm } from './confirm';
import { FeatureCard, INK, Pill, SectionLabel } from './libraryBits';
import { Card, Empty, MoreRow, Row, RowIcon } from './rows';
import { FACT_COLOURS, FONT, RADIUS, SPACE } from './theme';

/** Facts a section shows before "Show all": the newest ones. */
const SHOWN = 5;
/** Beyond this many current facts, a search box helps find one. */
const SEARCH_FROM = 20;
/** From this many facts, a section starts as one short summary, with "Show each fact" to see, edit or forget them. */
const SUMMARY_FROM = 4;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A fact's date (kept as 2026-12-20) as it's said: 20 Dec 2026. */
function niceDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : day;
}

/** One suggested change: what goes, what replaces it and why. */
function TidyItem({ change, memories, checked, onToggle }: { change: TidyChange; memories: Memory[]; checked: boolean; onToggle: () => void }) {
  const theme = useTheme();
  const removed = memories.filter((m) => change.remove.includes(m.id));
  const kept = memories.find((m) => m.id === change.keep);
  const kind = { duplicate: 'Duplicate', contradiction: 'Out of date', overlap: 'Merge' }[change.kind];
  return (
    <View style={styles.tidyItem}>
      <Checkbox.Android status={checked ? 'checked' : 'unchecked'} onPress={onToggle} accessibilityLabel={`${kind}: apply this change`} />
      <View style={styles.flex}>
        <Text variant="labelLarge" style={{ color: theme.colors.primary }} onPress={onToggle}>{kind}</Text>
        {removed.map((m) => (
          <Text key={m.id} variant="bodyMedium" style={[styles.struck, { color: theme.colors.onSurfaceVariant }]}>{m.fact}</Text>
        ))}
        {change.add && <Text variant="bodyMedium" style={{ fontFamily: FONT.medium }}>→ {change.add.fact}</Text>}
        {kept && <Text variant="bodyMedium">Keeps: {kept.fact}</Text>}
        {!!change.reason && <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{change.reason}</Text>}
      </View>
    </View>
  );
}

export function MemoryView({ onStartInterview, inBar }: { onStartInterview: () => void; inBar?: boolean }) {
  const theme = useTheme();
  const {
    memories, addMemory, removeMemory, editMemory, proposeTidy, proposeCompress, applyTidy, undoTidy, settings, updateSettings, startInterview,
    status, busy,
  } = useStore();
  const [fact, setFact] = useState('');
  // Which suggestions are being looked for, or shown: Tidy up's or Compress's. They share the dialog.
  const [working, setWorking] = useState<'tidy' | 'compress' | null>(null);
  const [mode, setMode] = useState<'tidy' | 'compress'>('tidy');
  const [changes, setChanges] = useState<TidyChange[] | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [undo, setUndo] = useState<TidyUndo | null>(null);
  // Sections folded away (what's no longer true starts folded), and sections showing all their facts.
  // The tools (get to know me, tidy up, compress) start folded once there are facts, so the facts come first.
  const [folded, setFolded] = useState<Set<string>>(() => new Set(memories.length ? ['earlier', 'tools'] : ['earlier']));
  const [showAll, setShowAll] = useState<Set<string>>(() => new Set());
  // Long sections show a summary until "Show each fact" lists them one by one.
  const [listed, setListed] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  // The fact being reworded, and its new wording.
  const [editing, setEditing] = useState<Memory | null>(null);
  const [wording, setWording] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const startEdit = (m: Memory) => { setEditing(m); setWording(m.fact); setEditOpen(true); };
  const saveEdit = async () => {
    if (!editing || !wording.trim()) return;
    try {
      if (await editMemory(editing.id, wording)) {
        setEditOpen(false);
        show('Fact updated.');
      } else show('You already have a fact that says that.');
    } catch {
      show("Couldn't save the change. Try again.");
    }
  };
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const matches = (m: Memory) => terms.every((t) => m.fact.toLowerCase().includes(t));
  const flip = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const current = memories.filter((m) => !m.until).length;
  const chosen = changes?.filter((_, i) => picked[i]) ?? [];
  const toolsFolded = folded.has('tools') && !working; // never folded away while it's looking

  const add = async () => {
    if (await addMemory(fact)) setFact('');
  };

  const show = (message: string, canUndo: TidyUndo | null = null) => {
    setUndo(canUndo);
    setToast(message);
  };

  const suggest = async (kind: 'tidy' | 'compress') => {
    setWorking(kind);
    setUndo(null);
    try {
      const found = await (kind === 'tidy' ? proposeTidy() : proposeCompress());
      if (!found.length) {
        show(kind === 'tidy' ? 'All tidy: no duplicates or out-of-date facts found.' : 'Nothing to merge: no related facts found.');
      } else {
        setMode(kind);
        setPicked(found.map(() => true));
        setChanges(found);
      }
    } catch (e) {
      show((e as Error).message || "Couldn't check your memory just now.");
    } finally {
      setWorking(null);
    }
  };

  const apply = async () => {
    const n = chosen.length;
    const merged = chosen.reduce((sum, c) => sum + c.remove.length, 0);
    const done = await applyTidy(chosen);
    setChanges(null);
    show(mode === 'compress'
      ? `Merged ${merged} facts into ${n}.`
      : `Tidied: ${n} ${n === 1 ? 'change' : 'changes'} made.`, done);
  };

  const putBack = async (done: TidyUndo) => {
    try {
      await undoTidy(done);
      show('Put back as it was.');
    } catch {
      show("Couldn't undo. Try again.");
    }
  };

  return (
    <View style={styles.flex}>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <PageTitle inBar={inBar}>Memory</PageTitle>
      {/* The page's one dark card: what this is, and the quickest thing to do here, which is to tell it something. */}
      <FeatureCard
        icon="brain"
        title="What it knows about you"
        about={`Learnt from your chats and feedback like "shorter, please". Undo anything it learns, or remove it here.${settings.learn ? '' : ' Learning is off (Settings → Memory).'}`}
      >
        <View style={styles.addRow}>
          <TextInput
            style={[styles.addBox, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
            placeholder="Add a fact about you"
            placeholderTextColor="rgba(250, 250, 250, 0.55)"
            selectionColor="rgba(250, 250, 250, 0.45)"
            cursorColor={INK}
            value={fact}
            onChangeText={setFact}
            onSubmitEditing={add}
            returnKeyType="done"
          />
          <Pill label="Add" onPress={add} disabled={!fact.trim()} />
        </View>
      </FeatureCard>

      <View style={styles.group}>
      <SectionLabel
        icon="tune-variant" folded={toolsFolded} onPress={() => setFolded((f) => flip(f, 'tools'))}
        accessibilityLabel="Get to know me, tidy up and compress"
      >
        Get to know me, tidy up and compress
      </SectionLabel>
      {!toolsFolded && (
      <Card>
        <Row
          title="Get to know me"
          description="A short chat where it asks about you, one question at a time"
          left={(p) => <RowIcon {...p} icon="account-heart-outline" />}
          right={(p) => (
            <Button
              mode="contained-tonal"
              compact
              style={p.style}
              disabled={!status?.ready || busy}
              onPress={() => { onStartInterview(); startInterview(); }}
            >
              Start
            </Button>
          )}
        />
        {questionSupported && (
          <>
            <Divider />
            <QuestionRows onToast={(message) => show(message)} />
          </>
        )}
        <Divider />
        <Row
          title="Tidy up memory"
          description={working === 'tidy' ? 'Looking for duplicates and out-of-date facts…' : 'Finds duplicates and out-of-date facts. You approve each change.'}
          left={(p) => <RowIcon {...p} icon="broom" />}
          right={(p) => (working === 'tidy'
            ? <ActivityIndicator size={18} style={[p.style, styles.tidySpinner]} accessibilityLabel="Tidying" />
            : (
              <Button mode="contained-tonal" compact style={p.style} disabled={!status?.ready || busy || current < 2} onPress={() => suggest('tidy')}>
                Tidy up
              </Button>
            ))}
        />
        <Divider />
        <Row
          title="Compress memory"
          description={working === 'compress' ? 'Looking for related facts to merge…' : 'Merges related facts into fewer, shorter ones. You approve each merge.'}
          left={(p) => <RowIcon {...p} icon="call-merge" />}
          right={(p) => (working === 'compress'
            ? <ActivityIndicator size={18} style={[p.style, styles.tidySpinner]} accessibilityLabel="Compressing" />
            : (
              <Button mode="contained-tonal" compact style={p.style} disabled={!status?.ready || busy || current < 2} onPress={() => suggest('compress')}>
                Compress
              </Button>
            ))}
        />
      </Card>
      )}
      </View>

      {(current > SEARCH_FROM || searching) && (
        <Searchbar
          placeholder="Search your facts"
          value={query}
          onChangeText={setQuery}
          elevation={0}
          inputStyle={styles.searchInput}
          style={[styles.search, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}
        />
      )}
      {searching && !memories.some(matches) && (
        <Text variant="bodyMedium" style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>No facts match "{query.trim()}".</Text>
      )}

      {memories.length === 0 ? (
        <Card>
          <Empty icon="brain" title="Nothing yet" about={'Start "Get to know me", tell it about yourself in any chat, or add a fact above.'} />
        </Card>
      ) : (
        [
          ...CATEGORIES.map((c) => ({ ...c, group: memories.filter((m) => !m.until && (m.category ?? 'about') === c.id) })),
          // Facts a newer one replaced (an old job, an old address): kept so questions about the past can use them.
          { id: 'earlier', title: 'No longer true', icon: 'history', group: memories.filter((m) => m.until) },
        ].map(({ id, title, icon, group: all }) => {
          const group = searching ? all.filter(matches) : all; // a search shows every match, unfolded
          if (!group.length) return null;
          const isFolded = !searching && folded.has(id);
          const newest = [...group].reverse(); // newest first, so what it just learnt is never hidden
          const long = !searching && newest.length > SHOWN + 1; // hiding a single fact behind a button isn't worth it
          const shown = long && !showAll.has(id) ? newest.slice(0, SHOWN) : newest;
          const canSummarise = !searching && id !== 'earlier' && group.length >= SUMMARY_FROM;
          const summary = canSummarise && !listed.has(id);
          const switchView = (label: string, icon: string) => (
            <>
              <Divider />
              <MoreRow label={label} icon={icon} onPress={() => setListed((l) => flip(l, id))} />
            </>
          );
          return (
            <View key={id} style={styles.group}>
              <SectionLabel
                icon={icon} colour={FACT_COLOURS[id]?.[theme.dark ? 1 : 0]} count={group.length}
                folded={isFolded} onPress={() => setFolded((f) => flip(f, id))}
                accessibilityLabel={`${title}, ${group.length} ${group.length === 1 ? 'fact' : 'facts'}`}
              >
                {title}
              </SectionLabel>
              {!isFolded && summary && (
                <Card>
                  <Text variant="bodyMedium" style={styles.summary}>{factSummary(settings.name, group)}</Text>
                  {switchView(`Show each fact (${group.length})`, 'chevron-down')}
                </Card>
              )}
              {!isFolded && !summary && (
                <Card>
                  {shown.map((m, i) => (
                    <View key={m.id}>
                      {i > 0 && <Divider />}
                      <View style={styles.fact}>
                        <View style={styles.factText}>
                          <Text variant="bodyMedium" style={[styles.factLine, !!m.until && { color: theme.colors.onSurfaceVariant }]}>{m.fact}</Text>
                          <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                            {m.until ? `${niceDay(m.added)} to ${niceDay(m.until)}` : niceDay(m.added)}
                          </Text>
                        </View>
                        <IconButton
                          icon="pencil-outline"
                          size={18}
                          iconColor={theme.colors.onSurfaceVariant}
                          style={styles.iconAction}
                          accessibilityLabel="Edit this fact"
                          onPress={() => startEdit(m)}
                        />
                        <IconButton
                          icon="close"
                          size={18}
                          iconColor={theme.colors.onSurfaceVariant}
                          style={styles.iconAction}
                          accessibilityLabel="Forget this"
                          onPress={async () => {
                            if (await confirm('Forget this?', m.fact, 'Forget')) removeMemory(m.id);
                          }}
                        />
                      </View>
                    </View>
                  ))}
                  {long && (
                    <>
                      <Divider />
                      <MoreRow
                        label={showAll.has(id) ? 'Show fewer' : `Show all ${group.length}`}
                        icon={showAll.has(id) ? 'chevron-up' : 'chevron-down'}
                        onPress={() => setShowAll((a) => flip(a, id))}
                      />
                    </>
                  )}
                  {canSummarise && switchView('Show as a summary', 'chevron-up')}
                </Card>
              )}
            </View>
          );
        })
      )}
    </ScrollView>

      <Portal>
        <Dialog visible={!!changes} onDismiss={() => setChanges(null)} style={styles.dialog}>
          <Dialog.Title style={{ fontFamily: FONT.semibold }}>{mode === 'compress' ? 'Suggested merges' : 'Suggested changes'}</Dialog.Title>
          <Dialog.ScrollArea style={styles.dialogScroll}>
            <ScrollView contentContainerStyle={styles.tidyList}>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                Untick anything you want to keep as it is. Nothing changes until you apply.
              </Text>
              {changes?.map((c, i) => (
                <TidyItem
                  key={i} change={c} memories={memories} checked={!!picked[i]}
                  onToggle={() => setPicked((p) => p.map((v, j) => (j === i ? !v : v)))}
                />
              ))}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setChanges(null)}>Cancel</Button>
            <Button mode="contained" disabled={!chosen.length} onPress={apply}>
              {chosen.length ? `Apply ${chosen.length}` : 'Apply'}
            </Button>
          </Dialog.Actions>
        </Dialog>
        <Dialog visible={editOpen} onDismiss={() => setEditOpen(false)} style={styles.dialog}>
          <Dialog.Title style={{ fontFamily: FONT.semibold }}>Edit this fact</Dialog.Title>
          <Dialog.Content>
            <Field
              mode="outlined"
              multiline
              autoFocus
              value={wording}
              onChangeText={setWording}
              accessibilityLabel="The fact"
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setEditOpen(false)}>Cancel</Button>
            <Button mode="contained" disabled={!wording.trim() || wording.trim() === editing?.fact} onPress={saveEdit}>Save</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
      <Snackbar
        visible={!!toast}
        onDismiss={() => setToast(null)}
        duration={undo ? 8000 : 3500}
        action={undo ? { label: 'Undo', onPress: () => { void putBack(undo); } } : undefined}
      >
        {toast}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACE.page, gap: SPACE.gap, width: '100%', maxWidth: 760, alignSelf: 'center' },
  // The add-a-fact box sits on the dark card: a see-through field with the Add button beside it.
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexGrow: 1, flexBasis: '100%' },
  addBox: {
    flex: 1, minWidth: 0, height: 40, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 0, fontSize: 15, fontFamily: FONT.regular, color: INK,
    backgroundColor: 'rgba(255, 255, 255, 0.10)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  iconAction: { margin: 0 },
  fact: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6, paddingVertical: 8, minHeight: 52 },
  factText: { flex: 1, gap: 2, paddingRight: 4 },
  factLine: { lineHeight: 20 },
  summary: { paddingHorizontal: 16, paddingVertical: 12, lineHeight: 21 },
  flex: { flex: 1 },
  empty: { padding: 4 },
  group: { gap: 6 },
  tidySpinner: { marginRight: 22 },
  dialog: { maxWidth: 560, width: '92%', alignSelf: 'center', maxHeight: '85%' },
  dialogScroll: { paddingHorizontal: 0 },
  tidyList: { paddingHorizontal: 20, paddingVertical: 12, gap: 14 },
  tidyItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  struck: { textDecorationLine: 'line-through' },
  search: { height: 48, borderRadius: RADIUS.field, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { minHeight: 48, fontSize: 15, paddingVertical: 0 },
});
