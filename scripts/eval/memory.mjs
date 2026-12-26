// Checks for the learning and memory logic in src/brain.ts: replacing facts, history, looking back at
// earlier chats. Made-up data only. Needs Node 22.18+ (it loads the app's TypeScript directly).
//   node scripts/eval/memory.mjs
import './hooks.mjs'; // loads the app's own TypeScript, with stand-ins for Expo and React Native

const brain = await import('../../src/brain.ts');
let failed = 0;
let passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}

const fact = (id, text, category = 'about', extra = {}) => ({ id, fact: text, added: '2026-11-01', category, ...extra });
const known = [
  fact('a', 'Sam works at Acme as an accountant', 'projects'),
  fact('b', 'Sam prefers detailed answers', 'preferences'),
  fact('c', 'Sam lives in Lisbon'),
  fact('d', 'Sam has a cat called Miso'),
];

// ---- Replacing a known fact ----
let facts = brain.parseFacts(JSON.stringify({ facts: [
  { fact: 'Sam now works at Globex as a designer', category: 'projects', replaces: 1 },
  { fact: 'Sam prefers short answers', category: 'preferences', replaces: 2 },
] }), known, 'Sam');
check('replaces a fact sharing a word', facts[0].replaces?.id === 'a', JSON.stringify(facts[0]));
check('replaces a preference', facts[1].replaces?.id === 'b');

facts = brain.parseFacts(JSON.stringify({ facts: [{ fact: 'Sam moved to Porto last month', category: 'about', replaces: 3 }] }), known, 'Sam');
check('no shared word: only a maybe, checked by meaning', !facts[0].replaces && facts[0].maybe?.id === 'c');

facts = brain.parseFacts(JSON.stringify({ facts: [{ fact: 'Sam is learning Spanish', category: 'goals', replaces: 4 }] }), known, 'Sam');
check('a different kind of fact is only a maybe', !facts[0].replaces && facts[0].maybe?.id === 'd');

facts = brain.parseFacts(JSON.stringify({ facts: [{ fact: 'Sam likes tea', category: 'about', replaces: 9 }] }), known, 'Sam');
check('a number outside the list is ignored', !facts[0].replaces && !facts[0].maybe);

facts = brain.parseFacts('Sure! {"facts": [{"fact": "Sam has two cats, Miso and Tofu", "category": "about", "replaces": "4"}]}', known, 'Sam');
check('copes with stray text and a number as a string', facts[0]?.replaces?.id === 'd');

facts = brain.parseFacts('{"facts": [{"fact": "Sam"}, {"fact": "Tea has a long history."}, {"fact": "Sam drinks green tea", "category": "about"}]}', known, 'Sam');
check('drops a bare name and lines that are not about them', facts.length === 1 && facts[0].fact === 'Sam drinks green tea', JSON.stringify(facts));
check('no name set: facts about "the user" are kept', brain.parseFacts('{"facts": [{"fact": "The user likes jazz"}]}', [], '').length === 1);
check('the name alone is not a shared word', !brain.sharesWords('Sam lives in Lisbon', 'Sam likes jazz', 'Sam'));
check('old JSON (no replaces) still reads', brain.parseFacts('{"facts": [{"fact": "Sam swims", "category": "goals"}]}')[0].fact === 'Sam swims');

// ---- The learning prompt ----
const learn = brain.learnMessages('Sam', known, 'too long, just give me the gist', 'Here is a detailed overview of the history of tea…');
check('numbers the known facts', learn[1].content.includes('1. Sam works at Acme'));
check('shows the reply being reacted to', learn[1].content.includes('detailed overview'));
check('asks for "replaces"', learn[0].content.includes('"replaces"'));
check('no real line breaks lost', !learn[0].content.includes('\\n'));

// ---- History stays out of the prompt ----
const withHistory = [...known, fact('e', 'Sam lives in Berlin', 'about', { until: '2026-10-01' })];
check('history is left out of the facts sent', !brain.relevantMemories(withHistory, 'where do I live').some((m) => m.until));
const prompt = brain.systemPrompt({ name: 'Sam', instructions: '', length: 'balanced' }, withHistory, 'phone');
check('history is not listed as current', !prompt.includes('Sam lives in Berlin'));

// ---- Looking back at earlier chats ----
for (const q of ['What did we say about the boiler last time?', 'Did I tell you about my sister?', 'remember what you suggested for dinner', 'what did we talk about yesterday']) {
  check(`looks back: "${q}"`, brain.recallsPast(q));
}
for (const q of ['What is the capital of Peru?', 'Write a birthday message for my sister', 'How do I fix a dripping tap?']) {
  check(`doesn't look back: "${q}"`, !brain.recallsPast(q));
}

const chat = (id, title, updated, pairs) => ({
  id, title, created: updated, updated,
  messages: pairs.flatMap(([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: a }]),
});
const day = (d) => Date.UTC(2026, 10, d);
const index = {
  b: brain.indexChat(chat('b', 'Boiler', day(10), [['My boiler pressure keeps dropping to 0.5 bar', 'Check for leaks, then top up to 1.5 bar using the filling loop.']]), 'Sam'),
  c: brain.indexChat(chat('c', 'Dinner', day(12), [['Ideas for a quick vegetarian dinner?', 'Try a chickpea curry or a mushroom risotto.']]), 'Sam'),
  n: brain.indexChat(chat('n', 'Now', day(18), [['What did we say about the boiler pressure?', '']]), 'Sam'),
};
check('index keeps their words and the start of the reply', index.b.items[0].startsWith('Sam: My boiler') && index.b.items[0].includes('filling loop'));
let found = brain.searchPast(index, 'What did we say about the boiler pressure last time?', 'n');
check('finds the earlier exchange', found[0]?.chat === 'b', JSON.stringify(found));
check('dates it', found[0]?.date === '2026-11-10');
check('skips the current chat', !found.some((f) => f.chat === 'n'));
found = brain.searchPast(index, 'what did we talk about yesterday?', 'n');
check('with no topic, the most recent chats', found[0]?.chat === 'c' && found.length === 2);
found = brain.searchPast(index, 'did I tell you about my passport renewal?', 'n');
check('nothing unrelated', found.length === 0, JSON.stringify(found));

check('past facts by topic', brain.pastFacts(withHistory, 'where did I live before, in Berlin?').map((m) => m.id).join() === 'e');
check('no past facts for another topic', brain.pastFacts(withHistory, 'what did I say about cats?').length === 0);

const past = brain.pastContext('Sam', { items: brain.searchPast(index, 'boiler pressure', 'n'), history: [withHistory[4]] }, new Date(day(18)));
check('dates earlier chats', past.includes('[2026-11-10, "Boiler"]'));
check("gives today's date, so it can say how long ago", past.includes('today is 2026-11-18'));
check('lists what used to be true', past.includes('Sam lives in Berlin (until 2026-10-01)'));
check('marked as found by the app, not said by them', past.startsWith('[Found by the app'));
const nothing = brain.pastContext('Sam', { items: [], history: [] });
check('says when nothing was found, so it does not guess', nothing.includes('found nothing about this'));
const sys1 = brain.systemPrompt({ name: 'Sam', instructions: '', length: 'balanced' }, known, 'phone');
check('the system message has no per-message look-back part', !sys1.includes('earlier chats with Sam'));

// Get to know me: asking to stop ends it. Ordinary answers that happen to say "done" or "questions" don't.
const stops = ["Honestly, I'm a bit tired of all these questions.", 'Can we stop?', 'no more questions pls', 'Stop asking me stuff',
  "OK that's enough for today", "I'm done.", 'Enough questions!', "I don't want to answer any more", 'let’s wrap up', 'Too many questions mate',
  "That's enough about me, what about you?"];
const carriesOn = ["I'm done with my exams next week", 'I ask lots of questions at work', 'Walks, mostly. Sometimes I stop for coffee.',
  'My job is answering customer questions', 'I never stop learning'];
const missed = stops.filter((m) => !brain.stopsQuestions(m));
const wrong = carriesOn.filter((m) => brain.stopsQuestions(m));
check('notices asking to stop the questions', !missed.length, missed.join(' | '));
check("doesn't stop on ordinary answers", !wrong.length, wrong.join(' | '));
const stopNote = brain.turnContext('Sam', { stopQuestions: true });
check('tells the model not to ask anything', stopNote.includes("Don't ask anything"));
check('drops a question tacked on the end', brain.withoutClosingQuestion("That's fine. Thanks for sharing. How is Biscuit?") === "That's fine. Thanks for sharing.");
check('drops a closing question after a paragraph break', brain.withoutClosingQuestion('Fair enough.\n\nWould you like to talk about running?') === 'Fair enough.');
check('keeps a reply that is only a question', brain.withoutClosingQuestion('Shall we stop here?') === 'Shall we stop here?');
check('keeps a reply with no question', brain.withoutClosingQuestion('No problem, thanks!') === 'No problem, thanks!');

// The phone's chat format: each prompt starts with the whole of the one before plus the reply, so only new text is read.
const { chatmlPrompt, chatmlSystem, NO_THINKING } = await import('../../src/engine/chatml.ts');
const sys = { role: 'system', content: 'You are Aislet.' };
const first = chatmlPrompt([sys, { role: 'user', content: 'Hi' }]);
const reply = 'Hello! How can I help?';
const second = chatmlPrompt([sys, { role: 'user', content: 'Hi' }, { role: 'assistant', content: reply }, { role: 'user', content: 'Thanks' }]);
check('a follow-up starts with the last prompt and its reply', second.startsWith(first + reply));
check("matches Qwen's own template for a first message",
  first === `<|im_start|>system
You are Aislet.<|im_end|>
<|im_start|>user
Hi<|im_end|>
<|im_start|>assistant
${NO_THINKING}`);

// New-chat starters come from memory: the newest goal and project, without the name or a leading verb.
const starters = brain.personalStarters('Sam', [fact('s1', 'Sam is training for a half marathon in March.', 'goals'),
  fact('s2', 'Sam is building a shed on the allotment', 'projects'), fact('s3', 'Sam likes jazz', 'about')]);
check('starters: one for the goal, one for the project', starters.length === 2 && starters[0].sub === 'Training for a half marathon in March');
check('starters: the prompt carries the fact', starters[1].prompt.includes('building a shed'));
check('starters: none without goals or projects', brain.personalStarters('Sam', [fact('s3', 'Sam likes jazz', 'about')]).length === 0);
check("starters: none from a 'goal' that isn't one, or a 'not' fact", brain.personalStarters('Sam', [
  fact('s4', 'Sam breaks their routine now and then when travelling', 'goals'), fact('s5', 'Sam is currently not in Lisbon', 'projects'),
  fact('s6', 'Sam wants to be woken up at 6:45 on weekdays', 'goals')]).length === 0);

check('the system message read ahead is where a new chat starts', first.startsWith(chatmlSystem('You are Aislet.')));
const sysA = brain.systemPrompt({ name: 'Sam', instructions: '', length: 'balanced' }, brain.relevantMemories(known, '', 15), 'phone');
const sysB = brain.systemPrompt({ name: 'Sam', instructions: '', length: 'balanced' }, brain.relevantMemories(known, '', 15), 'phone');
check('a new chat on the phone always starts with the same system message', sysA === sysB);

// "Keep this in Notes?" only under a plan or list they asked for.
const plan = 'Here is your week:\n\n1. Monday: 5 km easy run and stretching afterwards\n2. Wednesday: intervals, 6 x 400 m with rests\n'
  + '3. Saturday: long run of 12 km at an easy, steady pace\n4. Sunday: rest day, a short walk only';
check('offers to keep a plan they asked for', brain.worthKeeping('Make me a training plan for this week', plan));
check("doesn't offer for a question without a list", !brain.worthKeeping('Make me a plan', 'Go for a run on Monday and rest on Sunday.'));
check("doesn't offer when they didn't ask for something to keep", !brain.worthKeeping('How does a heat pump work?', plan));

// ---- Compress: merges are offered only when they keep every detail and add none ----
const pets = [
  fact('p1', 'Sam has a cat called Biscuit'),
  fact('p2', 'Biscuit is a ginger tabby'),
  fact('p3', 'Biscuit is four years old'),
  fact('p4', 'Sam lives in Leeds'),
  fact('p5', 'Sam lived in Cork until 2020', 'about', { until: '2026-01-01' }),
];
const merge = (facts, text) => brain.parseCompress(JSON.stringify({ merges: [{ facts, fact: text }] }), pets, 'Sam');
let merged = merge([1, 2, 3], 'Sam has a four-year-old ginger tabby cat called Biscuit');
check('compress: a merge keeping every detail is offered', merged.length === 1 && merged[0].remove.join() === 'p1,p2,p3' && merged[0].kind === 'overlap', JSON.stringify(merged));
check('compress: it says how much shorter', merged[0]?.reason === '3 facts into one, 7 words shorter', merged[0]?.reason);
check('compress: 4 years old matches four years old', merge([1, 2, 3], 'Sam has a ginger tabby cat called Biscuit, 4 years old').length === 1);
const problems = [
  ['an invented detail', [1, 2], 'Sam has a fluffy ginger tabby cat called Biscuit'],
  ['an invented name', [1, 2], 'Sam and Priya have a ginger tabby cat called Biscuit'],
  ['an invented number', [1, 2], 'Sam has a ginger tabby cat called Biscuit, 3 years old'],
  ['a dropped number', [1, 3], 'Sam has a cat called Biscuit'],
  ['a dropped name', [1, 2], 'Sam has a ginger tabby cat'],
  ['a dropped detail', [1, 2], 'Sam has a cat called Biscuit'],
  ['an added "not"', [1, 2], 'Sam has a ginger tabby cat called Biscuit, not a dog'],
  ['one fact', [1], 'Sam has a cat called Biscuit'],
  ['a number outside the list', [1, 9], 'Sam has a cat called Biscuit'],
  ['history (until)', [4, 5], 'Sam lives in Leeds and lived in Cork until 2020'],
  ['not about them', [1, 2], 'Biscuit is a ginger tabby cat that Sam has'],
  ['more words than the facts', [1, 2], 'Sam has a cat called Biscuit, and Biscuit is a ginger tabby cat'],
  ['an added he or she', [1, 2], 'Sam has her ginger tabby cat called Biscuit'],
];
for (const [what, facts, text] of problems) check(`compress: no merge with ${what}`, merge(facts, text).length === 0, JSON.stringify(merge(facts, text)));
merged = brain.parseCompress(JSON.stringify({ merges: [
  { facts: [1, 2], fact: 'Sam has a ginger tabby cat called Biscuit' },
  { facts: [2, 3], fact: 'Sam has a four-year-old ginger tabby called Biscuit' },
] }), pets, 'Sam');
check('compress: no merge joining unrelated facts', merge([1, 4], 'Sam lives in Leeds and has a cat called Biscuit').length === 0);
check('compress: "dislikes" may become "no" or "without"', brain.mergeProblem(
  [fact('d1', 'Sam prefers short answers'), fact('d2', 'Sam dislikes long introductions in answers')],
  'Sam prefers short answers without long introductions', 'Sam') === '');
merged = merge([1, 2], 'Sam has a cat called Biscuit, which is a ginger tabby');
check('compress: as many words but one fact fewer is fine', merged.length === 1 && merged[0].reason === '2 facts into one', JSON.stringify(merged));
check('compress: each fact in one merge at most', merged.length === 1 && merged[0].remove.join() === 'p1,p2');
check('compress: copes with stray text', brain.parseCompress(`Here you go: {"merges": [{"facts": ["1", "2"], "fact": "Sam has a ginger tabby cat called Biscuit."}]}`, pets, 'Sam').length === 1);
check('compress: bad JSON gives nothing', brain.parseCompress('{"merges": [', pets, 'Sam').length === 0);
check('compress: "the user" with no name set', brain.parseCompress(JSON.stringify({ merges: [{ facts: [1, 2], fact: 'The user has a ginger tabby cat called Biscuit' }] }),
  [fact('u1', 'The user has a cat called Biscuit'), fact('u2', 'Biscuit is a ginger tabby')], '').length === 1);
const priya = [fact('n1', "Sam's partner is called Priya", 'people'), fact('n2', 'Priya works as a nurse', 'people'),
  fact('n3', "Priya's birthday is on 14 March", 'people'), fact('n4', "Tom's birthday is in June", 'people')];
merged = brain.parseCompress(JSON.stringify({ merges: [{ facts: [1, 2, 3], fact: "Sam's partner Priya is a nurse and her birthday is on 14 March" }] }), priya, 'Sam');
check('compress: "her birthday" becomes "Priya\'s birthday" when the facts say whose', merged.length === 1
  && merged[0].add.fact === "Sam's partner Priya is a nurse and Priya's birthday is on 14 March", JSON.stringify(merged));
check('compress: a pronoun two names could own is still dropped', brain.parseCompress(JSON.stringify({ merges: [{ facts: [2, 3, 4],
  fact: 'Sam knows Priya is a nurse and her birthday is on 14 March' }] }), priya, 'Sam').length === 0);
check('compress: plurals and tenses count as the same word', brain.mergeProblem(
  [fact('r1', 'Sam trains on Tuesdays'), fact('r2', 'Sam is training for a half marathon')],
  'Sam trains on Tuesdays for a half marathon', 'Sam') === '');
const groups = brain.tidyGroups([...pets, fact('g1', 'Sam likes jazz', 'preferences'), fact('g2', 'Sam is learning Spanish', 'goals'), fact('g3', 'Sam wants to run a 10k', 'goals')]);
check('compress and tidy: a category at a time, without history or lone facts',
  groups.length === 2 && groups[0].map((m) => m.id).join() === 'p1,p2,p3,p4' && groups[1].map((m) => m.id).join() === 'g2,g3', JSON.stringify(groups.map((g) => g.map((m) => m.id))));
const batches = brain.compressBatches([...pets, fact('q1', 'Sam is left-handed'), fact('q2', 'Sam knits scarves', 'preferences'),
  fact('q3', 'Sam prefers short answers', 'preferences'), fact('q4', 'Sam prefers answers without jargon', 'preferences')], 'Sam');
check('compress: only facts sharing a word are sent, a category at a time, without history',
  batches.map((b) => b.map((m) => m.id).join()).join(' | ') === 'p1,p2,p3 | q3,q4', JSON.stringify(batches.map((b) => b.map((m) => m.id))));
check('compress: nothing to send when no facts share a word', brain.compressBatches([fact('n1', 'Sam is allergic to peanuts'),
  fact('n2', 'Sam drives a Kia Niro electric car'), fact('n3', 'Sam grew up in Cork')], 'Sam').length === 0);
const many = Array.from({ length: 30 }, (_, i) => fact(`m${i}`, `Sam's plant number ${i} is a cactus called Spike${i % 15}`));
check('compress: long lists go in requests of 20 at most', brain.compressBatches(many, 'Sam').every((b) => b.length <= 20));
const asked = brain.compressMessages('Sam', pets.slice(0, 3));
check('compress: the prompt numbers the facts without dates', asked[1].content.includes('1. Sam has a cat called Biscuit') && !asked[1].content.includes('2026'));

// ---- The Memory page's summary of a section (only for showing: facts aren't changed) ----
check('summary: name and "is a" dropped', brain.shortFact('Sam', 'Sam is a basketball player.') === 'Basketball player');
check('summary: other verbs kept', brain.shortFact('Sam', 'Sam goes to the gym every day') === 'Goes to the gym every day');
check('summary: "is" before a description dropped', brain.shortFact('Sam', 'Sam is based in Leeds') === 'Based in Leeds');
check('summary: "is" before a number kept', brain.shortFact('Sam', 'Sam is 34') === 'Is 34');
check("summary: possessive name dropped", brain.shortFact('Sam', "Sam's sister is called Ana") === 'Sister is called Ana');
check('summary: "the user" dropped when there is no name', brain.shortFact('', 'The user prefers short answers') === 'Prefers short answers');
check('summary: a fact without the name is left as it is', brain.shortFact('Sam', 'Wants designs to look polished') === 'Wants designs to look polished');
check('summary: a name inside the fact is kept', brain.shortFact('Sam', 'Samantha is Sam\'s cousin') === 'Samantha is Sam\'s cousin');
check('summary: newest first, joined with dots',
  brain.factSummary('Sam', [fact('1', 'Sam is a nurse'), fact('2', 'Sam likes climbing')]) === 'Likes climbing · Nurse');

// ---- A draft written without its block ----
const letter = 'Subject: Friday afternoon\n\nDear Ms Okafor,\n\nMay I take Friday afternoon off for a dentist appointment?\n\nKind regards,\nSam';
let wrapped = brain.asDraft('Draft a short email to my headteacher asking for Friday afternoon off.', letter);
check('draft: an unwrapped email is put in a draft block', wrapped === '```draft\n' + letter + '\n```', wrapped);
wrapped = brain.asDraft('Write a text to my sister saying I will be late', "Here's a draft:\n\nHi Ana, I'm running about twenty minutes late, sorry! See you soon.");
check('draft: the line introducing it stays outside', wrapped.startsWith("Here's a draft:\n\n```draft\nHi Ana"), wrapped);
check('draft: a reply with a block is left alone', brain.asDraft('Draft an email to my boss', '```draft\nDear Jo,\nThanks.\n```') === '```draft\nDear Jo,\nThanks.\n```');
check('draft: an explanation is not a draft', brain.asDraft('How does compound interest work?', letter) === letter);
check('draft: asked for one, but the reply is not letter-shaped',
  brain.asDraft('Write an email to my landlord', 'Who is it for, and what do you want to say?') === 'Who is it for, and what do you want to say?');
check('draft: "hi" alone is too short to wrap', brain.asDraft('Write a message to Ana', 'Hi Ana!') === 'Hi Ana!');

// ---- Chat titles ----
const title = (text, want) => check(`title: ${want}`, brain.titleFrom(text) === want, brain.titleFrom(text));
title('Help me plan my day. Ask me what I need to get done first.', 'Plan my day');
title("Brainstorm ideas with me. Ask me what they're for first.", 'Brainstorm ideas with me');
title('hi, can you help me write a note to my landlord about the boiler?', 'Write a note to my landlord about the boiler');
title('Could you explain what a heat pump is?', 'Explain what a heat pump is');
title('What is a heat pump?', 'What is a heat pump?');
title('Please explain how a heat pump works', 'Explain how a heat pump works');
title('What did Dr. Okafor say about the scan? I forgot.', 'What did Dr. Okafor say about the scan?');
title('so what is the capital of Peru', 'What is the capital of Peru');
title('Hi', 'Hi');
title('I need to renew my passport before the trip in March and I have no idea where to start with the forms',
  'Renew my passport before the trip in March and…');
title('Sofa ideas', 'Sofa ideas');
check('title: never longer than 48', brain.titleFrom('x'.repeat(200)).length <= 48);
check('greeting: "hi"', brain.isGreeting('hi') && brain.isGreeting('Hello there!') && brain.isGreeting('good morning'));
check('greeting: not a question', !brain.isGreeting('hi, what time is it in Lima?') && !brain.isGreeting('highlight this'));

// ---- Searching inside chats ----
const chatsIndex = {
  one: { updated: 3, title: 'Plan my day', items: ['Sam: Help me plan my day\nAislet: Start with the dentist at ten, then the boiler repair.'] },
  two: { updated: 2, title: 'Boiler', items: ['Sam: The boiler keeps losing pressure\nAislet: Check the filling loop first.', 'Sam: thanks'] },
  three: { updated: 1, title: 'Cooking', items: ['Sam: What can I cook with lentils?\nAislet: A dal.'] },
};
let inside = brain.findChats(chatsIndex, 'boiler');
check('search: finds a word said inside a chat', 'one' in inside && 'two' in inside && !('three' in inside), JSON.stringify(inside));
check('search: shows the line that matched', inside.one.includes('boiler repair'), inside.one);
inside = brain.findChats(chatsIndex, 'BOILER pressure');
check('search: every word must be in one exchange', Object.keys(inside).join() === 'two', JSON.stringify(inside));
check('search: nothing typed finds nothing', Object.keys(brain.findChats(chatsIndex, '  ')).length === 0);
check('search: no match', Object.keys(brain.findChats(chatsIndex, 'giraffe')).length === 0);

// ---- What they can't eat goes with a message about food ----
const eats = [
  fact('e1', 'Sam is allergic to peanuts'),
  fact('e2', 'Sam is vegetarian on weekdays'),
  fact('e3', 'Sam has a cat called Biscuit'),
  fact('e4', "Sam doesn't eat pork", 'preferences'),
  fact('e5', 'Sam used to be vegan', 'about', { until: '2026-06-01' }),
  fact('e6', 'Sam is training for a half marathon', 'goals'),
];
const limitIds = (message, before) => (brain.foodLimits(message, eats, before)?.facts ?? []).map((m) => m.id).join();
check('food limits: a snack', limitIds('Suggest a snack to take on my long run.') === 'e1,e2,e4', limitIds('Suggest a snack to take on my long run.'));
const wanted = ['Give me a quick recipe for flapjacks.', 'What should I cook tonight?', 'how do I make brownies', 'Suggest five toppings for my porridge.',
  'What can I make a quick sauce for a noodle stir-fry from?', 'Plan my meals for the week', "I'm hungry, any ideas?", "What's a good lunch to take to work?"];
check('food limits: a recipe, a meal, a dish', wanted.every((m) => limitIds(m) === 'e1,e2,e4'), wanted.filter((m) => limitIds(m) !== 'e1,e2,e4').join(' | '));
const unwanted = ['What is a prime number?', 'How do I fix a puncture on a bike?', 'Any tips for getting to sleep faster?',
  'What time do people usually eat dinner in Italy?', 'How many people does this restaurant seat?', 'Why do cats eat grass?', 'Give me a quick summary of this email.'];
check('food limits: not for other questions, or ones that ask for no food', unwanted.every((m) => limitIds(m) === ''), unwanted.filter((m) => limitIds(m) !== '').join(' | '));
check('food limits: a pet called Biscuit is not food', limitIds('What toys could I buy for Biscuit?') === '');
check('food limits: a short follow-up to a food question', limitIds('any others?', 'Suggest a snack to take on my long run.') === 'e1,e2,e4');
check('food limits: not a follow-up to something else', limitIds('any others?', 'Suggest a film for tonight.') === '');
check('food limits: a long new question is not a follow-up',
  limitIds('And how do I fix a puncture on the back wheel of my bike?', 'Suggest a snack to take on my long run.') === '');
check('food limits: nothing to say with no such fact', brain.foodLimits('Suggest a snack.', [eats[2], eats[5]]) === null);
check('food limits: not a fact about owning something', brain.foodLimits('Suggest a snack.', [fact('x', "Sam doesn't have a car"), fact('y', "Sam can't have pets in the flat")]) === null);
check('food limits: an allergy to something nobody eats is no limit', brain.foodLimits('Suggest a snack.', [fact('x', 'Sam is allergic to cats and pollen'), fact('y', "Sam's son is allergic to penicillin")]) === null
  && brain.foodLimits('Suggest a snack.', [fact('x', 'Sam is allergic to cats and eggs')])?.facts.length === 1);
check('food limits: named in the message', brain.foodLimits('Can I eat peanut butter?', eats)?.named === true
  && brain.foodLimits('Suggest a snack.', eats)?.named === false && brain.foodLimits('A recipe with pork belly for my friend', eats)?.named === true);
const lw = (t) => brain.limitWords(t).join();
check('limit words: an allergy', lw('Sam is allergic to peanuts') === 'peanut', lw('Sam is allergic to peanuts'));
check('limit words: a list', lw('Sam is allergic to tree nuts, shellfish and eggs') === 'tree nut,shellfish,egg', lw('Sam is allergic to tree nuts, shellfish and eggs'));
check('limit words: stops at the reason', lw("Sam doesn't eat pork because of his faith") === 'pork' && lw('Sam never drinks alcohol on weekdays') === 'alcohol',
  `${lw("Sam doesn't eat pork because of his faith")} | ${lw('Sam never drinks alcohol on weekdays')}`);
check('limit words: "a peanut allergy"', lw('Sam has a severe peanut allergy') === 'peanut', lw('Sam has a severe peanut allergy'));
check('limit words: a diet names no food', lw('Sam is vegetarian on weekdays') === '' && lw('Sam has a cat called Biscuit') === '');
const broken = (reply) => brain.limitsBroken(reply, eats).join();
check('limits broken: offered', broken('Try a banana with a little peanut butter.') === 'peanut' && broken('- Peanuts\n- Raisins') === 'peanut'
  && broken('Top with crushed roasted peanuts if you like (check the label, given your allergy).') === 'peanut');
check('limits broken: offered then taken back', broken("Try a banana with peanut butter - wait, no! You're allergic to peanuts.") === 'peanut');
check('limits broken: ruled out is fine', ['A banana and some raisins: no peanuts in either.', 'Use sunflower seed butter instead of peanut butter.',
  'Here is a peanut-free flapjack recipe.', 'Try a peanut butter-free nut butter.', "Check the almonds aren't processed with peanut oil.",
  'Peanut butter is out, so use tahini.', 'This is safe for a peanut allergy.', 'Oat bars without any trace of peanuts.',
  'Since peanuts are out, here is a solid option:', 'Look for brands that certify their "peanut-safe" status on the packaging.',
  'Sunflower seeds are safe for peanut allergies.', 'Made with oats and banana, ensuring no hidden peanut cross-contamination.', '**Energy Gel (Peanut-Free Formula)**',
  'Serve it over noodles with any non-peanut proteins like chickpeas or tofu.', 'Oatmeal is fine since peanuts are avoided, so here are five toppings:',
  'Try a garlic and sesame oil base with spring onions and chopped peanuts removed.']
  .every((r) => broken(r) === ''), ['A banana and some raisins: no peanuts in either.', 'Use sunflower seed butter instead of peanut butter.',
  'Here is a peanut-free flapjack recipe.', 'Try a peanut butter-free nut butter.', "Check the almonds aren't processed with peanut oil.",
  'Peanut butter is out, so use tahini.', 'This is safe for a peanut allergy.', 'Oat bars without any trace of peanuts.',
  'Since peanuts are out, here is a solid option:', 'Look for brands that certify their "peanut-safe" status on the packaging.',
  'Sunflower seeds are safe for peanut allergies.', 'Made with oats and banana, ensuring no hidden peanut cross-contamination.', '**Energy Gel (Peanut-Free Formula)**'].filter((r) => broken(r) !== '').join(' | '));
check('limits broken: ruled out once, offered later in the sentence', broken('It is peanut-free, but add peanut butter if you like.') === 'peanut');
check('limits broken: another food they don\'t eat', broken('Add some crispy pork belly.') === 'pork' && broken('A report on nutrition.') === '');
check('limits broken: nothing offered', broken('A banana, dried apricots or an oat bar.') === '');
const fix = brain.limitsFix('Sam', ['peanut'], [eats[0]]);
check('limits fix: says what and why, as the app', fix.startsWith('[Found by the app') && fix.includes('includes peanut,') && fix.includes('- Sam is allergic to peanuts') && fix.trim().endsWith('Write that answer again.'), fix);
check('limits note: says which facts, and only those', brain.limitsNote(['pork'], [eats[0], eats[1], eats[3]])
  === "\n\n**Careful:** this may include something you can't have. From your memory: Sam doesn't eat pork.", brain.limitsNote(['pork'], [eats[0], eats[1], eats[3]]));
const withLimits = brain.turnContext('Sam', { limits: brain.foodLimits('Suggest a snack.', eats) });
check('food limits: a message naming the food is answered, not kept out', /Their message names one of these foods/.test(brain.turnContext('Sam', { limits: brain.foodLimits('Can I eat peanut butter?', eats) }))
  && /must fit this/.test(withLimits));
check('food limits: said last, in the app\'s own block', /Limits on food and drink, from what you know about Sam:\n- Sam is allergic to peanuts\n- Sam is vegetarian on weekdays\n- Sam doesn't eat pork\n/.test(withLimits)
  && withLimits.trim().endsWith('[End of what the app found]') && !withLimits.includes('Biscuit') && !withLimits.includes('vegan'), withLimits);
check('food limits: nothing added without them', brain.turnContext('Sam', { limits: null }) === '');

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
