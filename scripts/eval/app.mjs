// The app's own code, loaded under Node: the prompt builder and the Ollama engine.
import './hooks.mjs';
import { MEMORIES, SETTINGS } from './cases.mjs';

export const brain = await import('../../src/brain.ts');
export const deviceActions = await import('../../src/deviceActions.ts');
const { actionsFor } = deviceActions;
export const { createOllamaEngine } = await import('../../src/engine/ollama.ts');

const HISTORY = 20; // messages of the current chat the model sees, as in src/store.tsx

/**
 * Build the messages as src/store.tsx does when a message is sent in a chat: the system message (the facts chosen
 * at the chat's first message, here the case's question), then the history, then the latest message with what the
 * app adds to it (notes, library passages, web results, how to set alarms).
 */
/** Answers written again because they offered a food the person can't have (see `afterReply`). */
export const rewrites = [];

/** As src/store.tsx does after a reply: a card asked for with a reply but missing is asked for alone, and events go
 * on the day the ask named. */
export async function afterReply(c, answer, chat, messages = []) {
  const recentAsks = (c.history ?? []).filter((m) => m.role === 'user').slice(-2).map((m) => m.content);
  // An answer that offers a food they can't have is written again without it, once (`rewrites` counts them).
  const limits = c.mode === 'interview' ? null : brain.foodLimits(c.ask, (c.memories ?? MEMORIES).filter((m) => !m.until), recentAsks[recentAsks.length - 1]);
  const offered = limits && !limits.named ? brain.limitsBroken(answer, limits.facts) : [];
  if (offered.length) {
    rewrites.push({ id: c.id, offered, first: answer });
    let again = '';
    await chat([...messages, { role: 'assistant', content: answer }, { role: 'user', content: brain.limitsFix((c.settings ?? SETTINGS).name ?? SETTINGS.name, offered, limits.facts) }],
      (token) => { again += token; }, brain.MAX_TOKENS[c.settings?.length ?? SETTINGS.length]);
    answer = brain.stripThinking(again).trim() || answer;
    const still = brain.limitsBroken(answer, limits.facts);
    if (still.length) answer += brain.limitsNote(still, limits.facts);
  }
  const wanted = c.actions === 'auto' ? actionsFor(c.ask, recentAsks) : c.actions;
  if (deviceActions.missingCard(wanted, answer)) {
    let line = '';
    await chat(deviceActions.cardOnlyMessages(c.ask), (token) => { line += token; });
    answer = deviceActions.withCard(answer, brain.stripThinking(line));
  }
  return wanted ? deviceActions.eventsOnDayAsked(answer, c.ask) : answer;
}

export function buildMessages(c, memories = c.memories ?? MEMORIES) {
  // Asked to stop a "get to know me" chat: it becomes an ordinary chat, and the app says so with the message.
  const stopping = c.mode === 'interview' && brain.stopsQuestions(c.ask);
  if (stopping) c = { ...c, mode: undefined };
  const history = c.history ?? [];
  const recentAsks = history.filter((m) => m.role === 'user').slice(-2).map((m) => m.content);
  const query = [...recentAsks, c.ask].join('\n');
  const current = memories.filter((m) => !m.until);
  const picked = brain.relevantMemories(current, query, c.mode === 'interview' ? 80 : brain.MEMORY_LIMIT);
  const chosen = new Set(picked.map((m) => m.id));
  const rest = current.filter((m) => !chosen.has(m.id));
  const extra = c.mode === 'interview' ? [] : brain.moreMemories(rest, query, new Set());
  const settings = { ...SETTINGS, ...c.settings, webSearch: c.webSearch ?? c.settings?.webSearch ?? SETTINGS.webSearch };
  const where = c.where ?? 'laptop';
  const web = c.mode === 'interview' ? null : (c.web ?? null);
  const prompt = brain.systemPrompt(settings, picked, where, where === 'phone');
  const system = { role: 'system', content: c.mode === 'interview' ? `${prompt}\n\n${brain.interviewPrompt(settings.name)}` : prompt };
  // actions: 'auto' decides as the phone does (src/store.tsx), from this message and the two asks before it.
  const actions = c.actions === 'auto' ? actionsFor(c.ask, recentAsks) : c.actions;
  const limits = c.mode === 'interview' ? null : brain.foodLimits(c.ask, current, recentAsks[recentAsks.length - 1]);
  const added = brain.turnContext(settings.name, { notes: c.notes, library: c.library, reading: c.reading, web, actions, memories: extra, stopQuestions: stopping, messages: c.texts, limits });
  return [system, ...history.slice(-HISTORY), { role: 'user', content: added ? `${added}\n\n${c.ask}` : c.ask }];
}
