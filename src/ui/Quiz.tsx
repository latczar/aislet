// Quiz me, on the Library page: a few quick questions made from your own files and notes by the AI you already have,
// and a look back at the ones you missed. Nothing is downloaded or stored for it but one short note (src/quiz.ts).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { Button, Icon, IconButton, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import type { LibraryHit } from '../library';
import { type Miss, QUIZ_LENGTH, type QuizQuestion, REVISIT_TITLE, readMisses } from '../quiz';
import { useStore } from '../store';
import { tap } from './actions';
import { FeatureCard, Marked, Pill, tint } from './libraryBits';
import { FONT, STATUS_COLOURS } from './theme';

type Phase = 'writing' | 'asking' | 'answered' | 'done' | 'empty' | 'failed';
const LETTERS = ['A', 'B', 'C', 'D'];
/** Words too common to be worth marking in the passage when they're part of the right answer. */
const SMALL_WORDS = new Set('about after before every from have into more most only over than that their them then there they this until were when with your'.split(' '));

/** Green for right and red for wrong: the two colours the quiz adds, each used only for that. */
function useMarks() {
  const theme = useTheme();
  return {
    right: STATUS_COLOURS.ready,
    rightText: theme.dark ? '#4ADE80' : '#15803D',
    rightWash: tint(STATUS_COLOURS.ready, theme.dark ? 0.22 : 0.11),
    wrong: theme.colors.error,
    wrongWash: theme.dark ? 'rgba(242, 184, 181, 0.14)' : 'rgba(179, 38, 30, 0.07)',
  };
}

/** The questions you've missed, as the note keeps them. */
export function useMisses(): Miss[] {
  const { notes } = useStore();
  // A phone and a laptop can each have made the note before they synced: both are read, as one.
  const text = notes.filter((n) => n.title === REVISIT_TITLE).map((n) => n.text).join('\n');
  return useMemo(() => readMisses(text), [text]);
}

/** The way in, on the Library page. The five dots are the five questions. */
export function QuizCard({ title, about, misses, onStart, onRevisit }: {
  title: string; about: string; misses: number; onStart?: () => void; onRevisit: () => void;
}) {
  const dots = (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: QUIZ_LENGTH }, (_, i) => <View key={i} style={[styles.dot, { opacity: 0.22 + i * 0.14 }]} />)}
    </View>
  );
  return (
    <FeatureCard icon="head-question-outline" title={title} about={about} corner={dots}>
      {onStart && <Pill icon="play" label="Start" onPress={onStart} accessibilityLabel="Start the quiz" />}
      {misses > 0 && <Pill icon="history" label={`Revisit ${misses}`} onPress={onRevisit} outline accessibilityLabel="Revisit the questions you missed" />}
    </FeatureCard>
  );
}

/** One bar a question: green or red once answered, dark for the one you're on. */
function Progress({ marks, total, at }: { marks: boolean[]; total: number; at: number }) {
  const theme = useTheme();
  const colours = useMarks();
  return (
    <View style={styles.progress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={[styles.bar, {
            backgroundColor: i < marks.length ? (marks[i] ? colours.right : colours.wrong) : i === at ? theme.colors.onSurface : theme.colors.outlineVariant,
          }]}
        />
      ))}
    </View>
  );
}

function Frame({ title, count, marks, total, at, onClose, children }: {
  title: string; count?: string; marks?: boolean[]; total?: number; at?: number; onClose: () => void; children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Surface style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]} elevation={0}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text variant="labelLarge" numberOfLines={1} style={[styles.kicker, { color: theme.colors.onSurfaceVariant }]}>{title}</Text>
        </View>
        {!!count && <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>{count}</Text>}
        <IconButton icon="close" size={20} style={styles.close} accessibilityLabel="Close the quiz" onPress={onClose} />
      </View>
      {marks && total !== undefined && <Progress marks={marks} total={total} at={at ?? -1} />}
      {children}
    </Surface>
  );
}

/** Grey bars where the question and its answers will be, breathing gently while the AI writes them. */
function Writing({ label }: { label: string }) {
  const theme = useTheme();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const native = Platform.OS !== 'web';
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: native }),
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const bar = { backgroundColor: theme.colors.surfaceVariant };
  return (
    <View style={styles.body} accessibilityLabel={label}>
      <Animated.View style={[styles.ghosts, { opacity: pulse }]}>
        <View style={[styles.ghostLine, bar, { width: '92%' }]} />
        <View style={[styles.ghostLine, bar, { width: '58%' }]} />
        {[0, 1, 2, 3].map((i) => <View key={i} style={[styles.ghostOption, bar]} />)}
      </Animated.View>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{label}</Text>
    </View>
  );
}

/** Five questions from your files and notes, or from one file when `book` is given. */
export function Quiz({ book, onClose, onRevisit }: { book?: string; onClose: () => void; onRevisit: () => void }) {
  const theme = useTheme();
  const colours = useMarks();
  const { quizPassages, quizQuestion, quizMissed, status } = useStore();
  const [phase, setPhase] = useState<Phase>('writing');
  const [current, setCurrent] = useState<QuizQuestion | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [asked, setAsked] = useState(0);
  const [marks, setMarks] = useState<boolean[]>([]); // each answer so far: right or not
  const [round, setRound] = useState(0);
  const [showPassage, setShowPassage] = useState(false);
  const queue = useRef<LibraryHit[]>([]);
  const ahead = useRef<Promise<QuizQuestion | null> | null>(null); // the next question, written while you answer this one
  const live = useRef(0); // which round is running: a closed or restarted one stops writing questions
  const ready = !!status?.ready;
  const score = marks.filter(Boolean).length;
  const missed = marks.length - score;

  // One question from the next passage that gives one. A passage can give nothing worth asking (a contents page, or
  // an answer the model made up, which is thrown away), so a few are tried before giving up.
  const write = useCallback(async (mine: number): Promise<QuizQuestion | null> => {
    for (let tries = 0; tries < 3 && live.current === mine; tries++) {
      const passage = queue.current.shift();
      if (!passage) return null;
      const made = await quizQuestion(passage).catch(() => null);
      if (made) return made;
    }
    return null;
  }, [quizQuestion]);

  const show = useCallback((q: QuizQuestion, number: number, mine: number) => {
    setCurrent(q);
    setPicked(null);
    setShowPassage(false);
    setAsked(number);
    setPhase('asking');
    ahead.current = number < QUIZ_LENGTH ? write(mine) : null;
  }, [write]);

  useEffect(() => {
    const mine = ++live.current;
    setPhase('writing');
    setAsked(0);
    setMarks([]);
    ahead.current = null;
    (async () => {
      const found = await quizPassages(book).catch(() => [] as LibraryHit[]);
      if (live.current !== mine) return;
      if (!found.length) return setPhase('empty');
      queue.current = found;
      const first = await write(mine);
      if (live.current !== mine) return;
      if (first) show(first, 1, mine);
      else setPhase('failed');
    })();
    return () => { live.current++; };
  }, [round, book, quizPassages, write, show]);

  const pick = (i: number) => {
    if (!current || phase !== 'asking') return;
    tap();
    setPicked(i);
    setPhase('answered');
    setMarks((m) => [...m, i === current.answer]);
    if (i !== current.answer) quizMissed(current).catch(() => undefined);
  };

  const next = async () => {
    const mine = live.current;
    if (asked >= QUIZ_LENGTH || !ahead.current) return setPhase('done');
    setPhase('writing');
    const q = await ahead.current;
    if (live.current !== mine) return;
    if (q) show(q, asked + 1, mine);
    else setPhase('done'); // nothing more to ask from: finish with what was answered
  };

  const muted = { color: theme.colors.onSurfaceVariant };
  const title = book ? `Quiz · ${book}` : 'Quiz me';
  // The words of the right answer, marked in the passage once you've answered.
  const answerWords = useMemo(
    () => (current ? current.options[current.answer].toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => (w.length > 3 && !SMALL_WORDS.has(w)) || /\d/.test(w)) : []),
    [current],
  );

  // The passage as it reads best under "From <file> · <part>": without a first line that only names the file or the
  // part again.
  const passageText = useMemo(() => {
    if (!current) return '';
    const lines = current.passage.trim().split('\n');
    const first = lines[0].replace(/^#+\s*/, '').trim().toLowerCase();
    const named = current.source.toLowerCase().split(' · ').some((part) => part.trim() === first);
    if (lines.length > 1 && (/^#+\s/.test(lines[0]) || named)) lines.shift();
    return lines.join('\n').replace(/^#+\s*/gm, '').trim();
  }, [current]);

  if (phase === 'empty' || phase === 'failed') {
    return (
      <Frame title={title} onClose={onClose}>
        <View style={[styles.body, styles.centre]}>
          <Icon source={phase === 'empty' ? 'book-plus-outline' : 'cloud-question-outline'} size={36} color={theme.colors.onSurfaceVariant} />
          <Text variant="titleMedium" style={styles.centreText}>{phase === 'empty' ? 'Nothing to ask about yet' : 'No question this time'}</Text>
          <Text variant="bodyMedium" style={[styles.centreText, muted]}>
            {phase === 'empty'
              ? 'Add a file or two, or write a longer note, and try again.'
              : ready
                ? "Aislet couldn't write a question from these just now. Try again, or try another file."
                : "The AI isn't ready yet. Try again in a moment."}
          </Text>
          {phase === 'failed' && <Button mode="contained" onPress={() => setRound((r) => r + 1)}>Try again</Button>}
        </View>
      </Frame>
    );
  }

  if (phase === 'done') {
    const all = missed === 0;
    return (
      <Frame title={title} marks={marks} total={Math.max(marks.length, 1)} onClose={onClose}>
        <View style={[styles.body, styles.centre]}>
          <View style={styles.scoreRow} accessibilityLabel={`You got ${score} of ${asked} right`}>
            <Text style={[styles.score, { color: theme.colors.onSurface }]}>{score}</Text>
            <Text style={[styles.scoreOf, muted]}>/ {asked}</Text>
          </View>
          <Text variant="titleMedium" style={styles.centreText}>
            {all ? (asked > 1 ? `All ${asked} right` : 'Right first time') : score >= asked / 2 ? 'Good going' : 'Worth another look'}
          </Text>
          <Text variant="bodyMedium" style={[styles.centreText, muted]}>
            {all
              ? 'Nothing to revisit.'
              : `${missed === 1 ? 'The one you missed is' : `The ${missed} you missed are`} kept in your note "${REVISIT_TITLE}".`}
          </Text>
          <View style={[styles.actions, styles.actionsCentre]}>
            <Button mode="contained" icon="replay" onPress={() => setRound((r) => r + 1)}>Play again</Button>
            {!all && <Button mode="contained-tonal" icon="history" onPress={onRevisit}>Revisit</Button>}
            <Button mode="text" onPress={onClose}>Done</Button>
          </View>
        </View>
      </Frame>
    );
  }

  if (phase === 'writing' || !current) {
    return (
      <Frame title={title} count={asked ? `${asked} of ${QUIZ_LENGTH}` : undefined} marks={marks} total={QUIZ_LENGTH} at={marks.length} onClose={onClose}>
        <Writing label={asked ? 'Writing the next question…' : 'Writing your first question…'} />
      </Frame>
    );
  }

  const answered = phase === 'answered';
  const gotIt = picked === current.answer;
  return (
    <Frame title={title} count={`${asked} of ${QUIZ_LENGTH}`} marks={marks} total={QUIZ_LENGTH} at={answered ? -1 : asked - 1} onClose={onClose}>
      <View style={styles.body}>
        <Text style={[styles.question, { color: theme.colors.onSurface }]}>{current.question}</Text>
        <View style={styles.options}>
          {current.options.map((option, i) => {
            const right = answered && i === current.answer;
            const wrong = answered && i === picked && i !== current.answer;
            const dim = answered && !right && !wrong;
            return (
              <TouchableRipple
                key={`${asked}-${i}`}
                onPress={() => pick(i)}
                disabled={answered}
                borderless
                accessibilityRole="button"
                accessibilityLabel={`${option}${right ? ', right answer' : wrong ? ', your answer, not right' : ''}`}
                style={[
                  styles.option,
                  { borderColor: right ? colours.right : wrong ? colours.wrong : theme.colors.outlineVariant, backgroundColor: theme.colors.surface },
                  right && { backgroundColor: colours.rightWash },
                  wrong && { backgroundColor: colours.wrongWash },
                  dim && styles.dim,
                ]}
              >
                <View style={styles.optionRow}>
                  <View
                    style={[
                      styles.letter,
                      { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surfaceVariant },
                      right && { backgroundColor: colours.right, borderColor: colours.right },
                      wrong && { backgroundColor: colours.wrong, borderColor: colours.wrong },
                    ]}
                  >
                    {right ? <Icon source="check" size={16} color="#FFFFFF" />
                      : wrong ? <Icon source="close" size={16} color={theme.colors.onError} />
                        : <Text variant="labelMedium" style={[styles.letterText, muted]}>{LETTERS[i] ?? ''}</Text>}
                  </View>
                  <Text variant="bodyLarge" style={[styles.flex, styles.optionText, { color: theme.colors.onSurface }]}>{option}</Text>
                </View>
              </TouchableRipple>
            );
          })}
        </View>
        {answered && (
          <>
            <View style={styles.verdict}>
              <Icon source={gotIt ? 'check-circle' : 'close-circle'} size={20} color={gotIt ? colours.right : colours.wrong} />
              <Text variant="titleSmall" style={[styles.verdictText, { color: gotIt ? colours.rightText : colours.wrong }]}>{gotIt ? 'Right' : 'Not quite'}</Text>
              {!gotIt && <Text variant="bodySmall" style={[styles.flex, muted]} numberOfLines={1}>Kept in "{REVISIT_TITLE}"</Text>}
            </View>
            <TouchableRipple
              onPress={() => setShowPassage((s) => !s)} onLongPress={() => undefined} // holding selects words; it mustn't close the passage
              borderless style={[styles.source, { backgroundColor: theme.colors.surfaceVariant }]}
              accessibilityRole="button" accessibilityLabel={`From ${current.source}. ${showPassage ? 'Hide' : 'Show'} the passage`}
            >
              <View style={styles.sourceIn}>
                <View style={styles.sourceHead}>
                  <Icon source="book-open-page-variant-outline" size={16} color={theme.colors.onSurfaceVariant} />
                  <Text variant="labelLarge" numberOfLines={1} style={[styles.flex, { color: theme.colors.onSurface }]}>From {current.source}</Text>
                  <Icon source={showPassage ? 'chevron-up' : 'chevron-down'} size={18} color={theme.colors.onSurfaceVariant} />
                </View>
                {showPassage && <Marked text={passageText} terms={answerWords} variant="bodyMedium" style={[styles.passage, muted]} selectable />}
              </View>
            </TouchableRipple>
            <Button mode="contained" icon={asked >= QUIZ_LENGTH ? 'flag-checkered' : 'arrow-right'} contentStyle={styles.nextIn} style={styles.next} onPress={next}>
              {asked >= QUIZ_LENGTH ? 'Finish' : 'Next'}
            </Button>
          </>
        )}
      </View>
    </Frame>
  );
}

/** The questions you missed, one at a time: think, look at the answer, and say whether you knew it. Knowing it takes it out of the note. */
export function Revisit({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const colours = useMarks();
  const { quizLearnt } = useStore();
  const now = useMisses();
  const [cards] = useState(now); // as they were when you started: the note changes as you go
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [marks, setMarks] = useState<boolean[]>([]);
  const muted = { color: theme.colors.onSurfaceVariant };
  const card = cards[at];
  const known = marks.filter(Boolean).length;

  const move = (knew: boolean) => {
    tap();
    if (knew) quizLearnt(card.question).catch(() => undefined);
    setMarks((m) => [...m, knew]);
    setShown(false);
    setAt((a) => a + 1);
  };

  if (!card) {
    return (
      <Frame title="Revisit" marks={marks} total={Math.max(cards.length, 1)} onClose={onClose}>
        <View style={[styles.body, styles.centre]}>
          <Icon source={known === cards.length ? 'check-decagram-outline' : 'history'} size={36} color={known === cards.length && cards.length ? colours.right : theme.colors.onSurfaceVariant} />
          <Text variant="titleMedium" style={styles.centreText}>
            {!cards.length ? 'Nothing to revisit' : known === cards.length ? 'You knew them all' : `You knew ${known} of ${cards.length}`}
          </Text>
          <Text variant="bodyMedium" style={[styles.centreText, muted]}>
            {!cards.length ? 'You have no missed questions.'
              : known === cards.length ? 'Nothing is left to revisit.'
                : `The rest stay in your note "${REVISIT_TITLE}".`}
          </Text>
          <Button mode="contained" onPress={onClose}>Done</Button>
        </View>
      </Frame>
    );
  }
  return (
    <Frame title="Revisit" count={`${at + 1} of ${cards.length}`} marks={marks} total={cards.length} at={at} onClose={onClose}>
      <View style={styles.body}>
        <Text style={[styles.question, { color: theme.colors.onSurface }]}>{card.question}</Text>
        {shown ? (
          <>
            <View style={[styles.option, { borderColor: colours.right, backgroundColor: colours.rightWash }]}>
              <View style={styles.optionRow}>
                <View style={[styles.letter, { backgroundColor: colours.right, borderColor: colours.right }]}>
                  <Icon source="check" size={16} color="#FFFFFF" />
                </View>
                <Text variant="bodyLarge" style={[styles.flex, styles.optionText, { color: theme.colors.onSurface }]}>{card.answer}</Text>
              </View>
            </View>
            {!!card.source && (
              <View style={styles.sourceHead}>
                <Icon source="book-open-page-variant-outline" size={16} color={theme.colors.onSurfaceVariant} />
                <Text variant="bodySmall" style={[styles.flex, muted]}>From {card.source}</Text>
              </View>
            )}
            <View style={styles.actions}>
              <Button mode="contained" icon="check" style={styles.flex} onPress={() => move(true)}>I knew it</Button>
              <Button mode="contained-tonal" style={styles.flex} onPress={() => move(false)}>Not yet</Button>
            </View>
          </>
        ) : (
          <>
            <Text variant="bodyMedium" style={muted}>Say it to yourself, then check.</Text>
            <Button mode="contained" icon="eye-outline" contentStyle={styles.nextIn} style={styles.next} onPress={() => setShown(true)}>Show the answer</Button>
          </>
        )}
      </View>
    </Frame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The way in
  dots: { flexDirection: 'row', gap: 4, alignSelf: 'flex-start', paddingTop: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FAFAFA' },
  // The game
  card: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 18, paddingRight: 6, paddingTop: 6 },
  kicker: { fontFamily: FONT.semibold, letterSpacing: 0.2 },
  close: { margin: 0 },
  progress: { flexDirection: 'row', gap: 5, paddingHorizontal: 18, paddingBottom: 6 },
  bar: { flex: 1, height: 5, borderRadius: 3 },
  body: { paddingHorizontal: 18, paddingBottom: 18, paddingTop: 10, gap: 12 },
  question: { fontFamily: FONT.semibold, fontSize: 20, lineHeight: 27, letterSpacing: -0.1 },
  options: { gap: 8 },
  option: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, minHeight: 52, justifyContent: 'center' },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionText: { lineHeight: 22 },
  dim: { opacity: 0.5 },
  letter: { width: 28, height: 28, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  letterText: { fontFamily: FONT.semibold },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 2 },
  verdictText: { fontFamily: FONT.semibold },
  source: { borderRadius: 14 },
  sourceIn: { paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  sourceHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  passage: { lineHeight: 21 },
  next: { borderRadius: 14 },
  nextIn: { flexDirection: 'row-reverse', paddingVertical: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 2 },
  actionsCentre: { justifyContent: 'center' },
  // Waiting, and the ends
  ghosts: { gap: 10 },
  ghostLine: { height: 18, borderRadius: 6 },
  ghostOption: { height: 50, borderRadius: 14 },
  centre: { alignItems: 'center', gap: 8, paddingTop: 18, paddingBottom: 22 },
  centreText: { textAlign: 'center', fontFamily: FONT.medium },
  scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  score: { fontFamily: FONT.bold, fontSize: 56, lineHeight: 62, letterSpacing: -1.5 },
  scoreOf: { fontFamily: FONT.medium, fontSize: 22, lineHeight: 30 },
});
