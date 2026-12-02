// The question a day: which question to ask next. Picked by rules from a fixed list, not by the model, so it costs
// nothing on a phone, works with the AI switched off, and never asks anything odd. A question is skipped when
// memory already answers it, and the parts of memory with the fewest facts are asked about first.
import type { Memory, MemoryCategory } from './types';

export interface DailyQuestion {
  id: string;
  text: string;
  category: MemoryCategory;
  known?: RegExp; // a current fact matching this already answers the question
}

export const QUESTIONS: DailyQuestion[] = [
  // About you
  { id: 'work', category: 'about', text: 'What do you do for work or study?',
    known: /\b(works?|working|job|employed|studies|studying|student|career|retired)\b/i },
  { id: 'free-evening', category: 'about', text: "What do you enjoy doing when you've got a free evening?",
    known: /\b(enjoys?|hobb(?:y|ies)|likes to|loves to|free time|spare time)\b/i },
  { id: 'weekend', category: 'about', text: 'What does a good weekend look like for you?', known: /\bweekends?\b/i },
  { id: 'morning', category: 'about', text: 'Are you more of a morning person or a night owl?',
    known: /\b(morning person|night owl|early riser|wakes? up|gets? up)\b/i },
  { id: 'listening', category: 'about', text: 'What have you been listening to lately?',
    known: /\b(music|listens?|band|album|podcasts?|songs?)\b/i },
  { id: 'enjoyed', category: 'about', text: "What's the last book, film or series you really enjoyed?",
    known: /\b(books?|novels?|films?|movies?|series|reads?|reading|watch(?:es|ing)?)\b/i },
  { id: 'meal', category: 'about', text: "What's a meal you never get tired of?",
    known: /\b(food|meals?|cooks?|cooking|dish|vegetarian|vegan)\b/i },
  { id: 'languages', category: 'about', text: 'Which languages do you speak?', known: /\b(speaks?|languages?|fluent|bilingual)\b/i },
  { id: 'good-at', category: 'about', text: "What's something you're good at that people might not guess?", known: /\bgood at\b/i },
  { id: 'area', category: 'about', text: 'Whereabouts are you based? A town or area is plenty.',
    known: /\b(lives?|living|based|moved) (?:in|near|to)\b/i },

  // Preferences
  { id: 'name', category: 'preferences', text: 'What would you like me to call you?',
    known: /\b((?:prefers|wants|likes) to be called|goes by|nickname)\b/i },
  { id: 'length', category: 'preferences', text: 'Do you like answers short and to the point, or with more detail?',
    known: /\b(short|shorter|brief|concise|detailed|longer)\b/i },
  { id: 'tone', category: 'preferences', text: 'Should I keep things casual, or a bit more formal?',
    known: /\b(casual|formal|tone|professional)\b/i },
  { id: 'lists', category: 'preferences', text: 'Do you prefer step-by-step lists or a plain paragraph?',
    known: /\b(lists?|bullets?|bullet points|paragraphs?|step-by-step)\b/i },
  { id: 'units', category: 'preferences', text: 'Metric or imperial: kilometres or miles, Celsius or Fahrenheit?',
    known: /\b(metric|imperial|celsius|fahrenheit|miles|kilometres|kilometers)\b/i },
  { id: 'examples', category: 'preferences', text: 'When you learn something new, do examples or explanations help more?',
    known: /\b(examples?|learns? best|explanations?)\b/i },
  { id: 'humour', category: 'preferences', text: 'Is a bit of humour welcome in my answers, or would you rather I kept it straight?',
    known: /\b(humou?r|jokes?|funny)\b/i },

  // Goals
  { id: 'this-year', category: 'goals', text: "What's one thing you'd like to get done this year?",
    known: /\b(this year|goal|aims? to|plans? to|hopes? to)\b/i },
  { id: 'learning', category: 'goals', text: 'Is there anything you\'re trying to learn at the moment?',
    known: /\b(learning|studying|course|lessons?)\b/i },
  { id: 'habit', category: 'goals', text: 'Is there a habit you\'re trying to build or break?',
    known: /\b(habits?|routine|quit(?:ting)?|cut(?:ting)? down)\b/i },
  { id: 'active', category: 'goals', text: 'Are you working towards anything active, like a run, a sport or a fitness goal?',
    known: /\b(runs?|running|marathon|gym|fitness|trains?|training|sports?|swims?|swimming|cycles?|cycling)\b/i },
  { id: 'looking-forward', category: 'goals', text: 'What are you looking forward to in the next few weeks?', known: /\blooking forward\b/i },
  { id: 'travel', category: 'goals', text: "Where's somewhere you'd love to go that you haven't been yet?",
    known: /\b(travel|trip|holiday|wants? to (?:go|visit))\b/i },

  // People
  { id: 'household', category: 'people', text: 'Who do you live with? Family, housemates, pets, or just you?',
    known: /\b(lives with|lives alone|partner|wife|husband|housemates?|flatmates?|children|kids|sons?|daughters?)\b/i },
  { id: 'pets', category: 'people', text: 'Do you have any pets?', known: /\b(pets?|dogs?|cats?|rabbits?|hamsters?|parrots?)\b/i },
  { id: 'close', category: 'people', text: 'Who are the people you talk to most?',
    known: /\b(friends?|mum|mom|dad|brother|sister|parents?)\b/i },
  { id: 'dates', category: 'people', text: "Are there any birthdays or dates you'd like me to remember?", known: /\b(birthday|anniversary)\b/i },
  { id: 'team', category: 'people', text: 'Who do you work with most closely?',
    known: /\b(colleagues?|manager|boss|team|co-?workers?)\b/i },

  // Projects and work
  { id: 'current', category: 'projects', text: 'What are you working on at the moment, at work or at home?',
    known: /\b(working on|projects?|building|renovating)\b/i },
  { id: 'tools', category: 'projects', text: 'Which apps or tools do you use most day to day?', known: /\b(uses|apps?|tools?|software)\b/i },
  { id: 'side', category: 'projects', text: 'Have you got a side project, or something you make for fun?',
    known: /\b(side project|makes|making|knits?|paints?|crafts?)\b/i },
  { id: 'busy', category: 'projects', text: "What's usually the busiest part of your week?", known: /\b(busy|busiest)\b/i },
  { id: 'stuck', category: 'projects', text: "Is there anything you're stuck on that I could help with?" },
];

const ORDER: MemoryCategory[] = ['about', 'preferences', 'goals', 'people', 'projects'];
/** After every question has been asked, start again, but not with the most recent ones. */
const NOT_AGAIN_SO_SOON = 10;

/** The id of a question as it was asked, or null for one not on the list (an old version's, say). */
export function questionId(text: string): string | null {
  return QUESTIONS.find((q) => q.text === text)?.id ?? null;
}

/**
 * The next `count` questions to ask: none that memory already answers, none asked before until every one has been
 * (then not the last few), and the parts of memory with the fewest facts first, taking turns between them.
 * `asked` is question ids, oldest first. `name` is their name from Settings, which answers "what should I call you".
 */
export function nextQuestions(memories: Memory[], asked: string[], name: string, count = 7): DailyQuestion[] {
  const facts = memories.filter((m) => !m.until);
  const open = QUESTIONS.filter((q) => !(q.known && facts.some((m) => q.known!.test(m.fact))) && !(q.id === 'name' && name.trim()));
  const everAsked = new Set(asked);
  let pool = open.filter((q) => !everAsked.has(q.id));
  if (!pool.length) {
    const recent = new Set(asked.slice(-NOT_AGAIN_SO_SOON));
    pool = open.filter((q) => !recent.has(q.id));
  }
  const size = (c: MemoryCategory) => facts.filter((m) => (m.category ?? 'about') === c).length;
  const turns = ORDER
    .map((c, i) => ({ c, i, n: size(c), qs: pool.filter((q) => q.category === c) }))
    .filter((t) => t.qs.length)
    .sort((a, b) => a.n - b.n || a.i - b.i);
  const out: DailyQuestion[] = [];
  for (let round = 0; out.length < count && turns.some((t) => t.qs.length > round); round++) {
    for (const t of turns) {
      if (out.length < count && t.qs[round]) out.push(t.qs[round]);
    }
  }
  return out;
}

/** "19:00" → { hour: 19, minute: 0 }; anything unreadable is 19:00. */
export function parseTime(time: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  const hour = m ? Number(m[1]) : NaN;
  const minute = m ? Number(m[2]) : NaN;
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 ? { hour, minute } : { hour: 19, minute: 0 };
}

/** The times offered in Settings. */
export const QUESTION_TIMES = ['08:00', '12:30', '18:00', '19:00', '20:30', '21:30'];
