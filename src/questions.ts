// The question a day: which question to ask next. Picked by rules from a fixed list, not by the model, so it costs
// nothing on a phone, works with the AI switched off, and never asks anything odd. A question is skipped when
// memory already answers it, and the parts of memory with the fewest facts are asked about first.
import { shortFact } from './brain';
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
  { id: 'weekday', category: 'about', text: 'What does a typical weekday look like for you?',
    known: /\b(typical day|weekdays?|commutes?|commuting|works? from home|shifts?)\b/i },
  { id: 'unwind', category: 'about', text: 'How do you like to unwind after a long day?', known: /\b(unwinds?|relax(?:es|ing)?)\b/i },
  { id: 'grew-up', category: 'about', text: 'Where did you grow up?', known: /\b(grew up|born in|originally from)\b/i },
  { id: 'food-avoid', category: 'about', text: 'Are there any foods you avoid, or a way of eating you stick to? Handy for recipe ideas.',
    known: /\b(vegetarian|vegan|pescatarian|halal|kosher|gluten|dairy|allergic|doesn't eat|does not eat|avoids)\b/i },
  { id: 'proud', category: 'about', text: "What's something you've done recently that you're proud of?", known: /\bproud\b/i },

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
  { id: 'spelling', category: 'preferences', text: 'Should I write in British or American English?', known: /\b(british|american|us|uk) english\b/i },
  { id: 'feedback', category: 'preferences', text: 'When you ask what I think of your work, do you want it blunt or gentle?',
    known: /\b(blunt|gentle|honest feedback|direct feedback|criticism)\b/i },
  { id: 'emoji', category: 'preferences', text: 'Do you like emojis in replies, or would you rather I left them out?', known: /\bemojis?\b/i },
  { id: 'suggestions', category: 'preferences', text: 'When I suggest books, food or places, should I stick to what you like, or surprise you now and then?',
    known: /\b(surprise|recommendations?|suggestions?)\b/i },
  { id: 'avoid-topics', category: 'preferences', text: "Is there anything you'd rather I didn't bring up?",
    known: /\b(rather not (?:talk|hear)|doesn't want to (?:talk|hear)|avoid (?:talking|mentioning))\b/i },
  { id: 'planning', category: 'preferences', text: 'How do you keep track of your day: a to-do list, a calendar, or in your head?',
    known: /\b(to-?do lists?|calendar|planner|plans? (?:their|his|her) day)\b/i },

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
  { id: 'few-years', category: 'goals', text: "Where would you like to be in a few years' time?",
    known: /\b(in (?:a few|two|three|five|\d) years|long[- ]term|career goal)\b/i },
  { id: 'meaning-to', category: 'goals', text: "Is there something you keep meaning to start but haven't yet?",
    known: /\b(keeps? meaning to|putting off|procrastinat\w*)\b/i },
  { id: 'challenge', category: 'goals', text: "What's the biggest challenge on your plate at the moment?",
    known: /\b(challenge|struggl(?:es|ing) with|finds? it hard)\b/i },

  // People
  { id: 'household', category: 'people', text: 'Who do you live with? Family, housemates, pets, or just you?',
    known: /\b(lives with|lives alone|partner|wife|husband|housemates?|flatmates?|children|kids|sons?|daughters?)\b/i },
  { id: 'pets', category: 'people', text: 'Do you have any pets?', known: /\b(pets?|dogs?|cats?|rabbits?|hamsters?|parrots?)\b/i },
  { id: 'close', category: 'people', text: 'Who are the people you talk to most?',
    known: /\b(friends?|mum|mom|dad|brother|sister|parents?)\b/i },
  { id: 'dates', category: 'people', text: "Are there any birthdays or dates you'd like me to remember?", known: /\b(birthday|anniversary)\b/i },
  { id: 'team', category: 'people', text: 'Who do you work with most closely?',
    known: /\b(colleagues?|manager|boss|team|co-?workers?)\b/i },
  { id: 'presents', category: 'people', text: 'Who do you usually buy presents for? I can help with ideas when the time comes.',
    known: /\b(presents?|gifts?)\b/i },
  { id: 'advice', category: 'people', text: 'Is there anyone whose advice you really trust?', known: /\b(mentor|advice|looks up to)\b/i },

  // Projects and work
  { id: 'current', category: 'projects', text: 'What are you working on at the moment, at work or at home?',
    known: /\b(working on|projects?|building|renovating)\b/i },
  { id: 'tools', category: 'projects', text: 'Which apps or tools do you use most day to day?', known: /\b(uses|apps?|tools?|software)\b/i },
  { id: 'side', category: 'projects', text: 'Have you got a side project, or something you make for fun?',
    known: /\b(side project|makes|making|knits?|paints?|crafts?)\b/i },
  { id: 'busy', category: 'projects', text: "What's usually the busiest part of your week?", known: /\b(busy|busiest)\b/i },
  { id: 'stuck', category: 'projects', text: "Is there anything you're stuck on that I could help with?" },
  { id: 'enjoy-work', category: 'projects', text: 'Which part of your work do you enjoy most?',
    known: /\b(enjoys? (?:the|their|his|her|its) work|favourite part)\b/i },
  { id: 'hand-with', category: 'projects', text: 'What kind of task would you most like a hand with, at work or at home?',
    known: /\b(wants help with|needs help with|would like help with)\b/i },
  { id: 'home-project', category: 'projects', text: 'Is there anything you\'re fixing up or organising at home?',
    known: /\b(renovat\w*|decorat\w*|garden(?:ing)?|DIY|fixing up)\b/i },
];

const ORDER: MemoryCategory[] = ['about', 'preferences', 'goals', 'people', 'projects'];
/** After every question has been asked, start again, but not with the most recent ones. */
const NOT_AGAIN_SO_SOON = 10;
/** Every this many questions, one asks more about something it already knows, when there's one to ask about. */
const FOLLOW_UP_EVERY = 3;
/** A fact is followed up only once it's a few days old, so it doesn't ask about what was said yesterday. */
const FOLLOW_UP_AFTER_DAYS = 3;
const MAX_FOLLOWED = 90; // a fact shortened to more than this is too long to quote in a notification
const NOT_FOLLOWED = /\b(?:goes by|known as|nickname|(?:first |last |full )?name(?:'s| is)|pronouns?|years old|aged? \d|birthday|born)\b/i;

/** Asking more about a fact, by its part of memory. Preferences are how to answer, so they aren't followed up. */
const FOLLOW_UP: Partial<Record<MemoryCategory, (fact: string) => string>> = {
  about: (f) => `You told me: "${f}". What's the story there?`,
  goals: (f) => `You told me: "${f}". How's it going?`,
  projects: (f) => `You told me: "${f}". How's it going, and what's next?`,
  people: (f) => `You told me: "${f}". What else should I know?`,
};

/**
 * Follow-up questions about what memory already knows, so it learns more than the fixed list can: one per current
 * fact at most (its id is the fact's), oldest facts first, none about a fact learnt in the last few days.
 */
export function followUps(memories: Memory[], name: string, now = new Date()): DailyQuestion[] {
  const before = new Date(now.getTime() - FOLLOW_UP_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10);
  const out: DailyQuestion[] = [];
  for (const m of memories) {
    const category = m.category ?? 'about';
    const ask = FOLLOW_UP[category];
    if (!ask || m.until || m.added > before) continue;
    // Who they are on paper (a name, pronouns, an age, a birthday) has no story to follow up.
    if (NOT_FOLLOWED.test(m.fact)) continue;
    const short = shortFact(name, m.fact).replace(/"/g, "'");
    if (short.length > MAX_FOLLOWED) continue;
    out.push({ id: `follow:${m.id}`, text: ask(short), category });
  }
  return out;
}

/** The id of a question as it was asked, or null for one that's no longer on offer (an old version's, a fact since forgotten). */
export function questionId(text: string, memories: Memory[] = [], name = ''): string | null {
  return QUESTIONS.find((q) => q.text === text)?.id
    ?? followUps(memories, name, new Date('9999-12-31')).find((q) => q.text === text)?.id // a fact of any age
    ?? null;
}

/**
 * The next `count` questions to ask: none that memory already answers, none asked before until every one has been
 * (then not the last few), and the parts of memory with the fewest facts first, taking turns between them. Every
 * third is a follow-up about something it already knows, when there's one it hasn't asked; a follow-up is never asked
 * twice. `asked` is question ids, oldest first. `name` is their name from Settings, which answers "what should I call you".
 */
export function nextQuestions(memories: Memory[], asked: string[], name: string, count = 7, now = new Date()): DailyQuestion[] {
  const everAskedIds = new Set(asked);
  const follows = followUps(memories, name, now).filter((q) => !everAskedIds.has(q.id));
  const fresh = listQuestions(memories, asked, name, count);
  const out: DailyQuestion[] = [];
  while (out.length < count && (fresh.length || follows.length)) {
    const followTurn = (out.length + 1) % FOLLOW_UP_EVERY === 0;
    const next = (followTurn && follows.length) || !fresh.length ? follows.shift() : fresh.shift();
    if (next) out.push(next);
  }
  return out;
}

/** The next questions from the fixed list (see nextQuestions). */
function listQuestions(memories: Memory[], asked: string[], name: string, count: number): DailyQuestion[] {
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
