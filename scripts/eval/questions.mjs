// Checks for the question a day: which questions come next (src/questions.ts) and the notification's link
// (src/dailyQuestion.ts). Made-up data only. Needs Node 22.18+ (it loads the app's TypeScript directly).
//   node scripts/eval/questions.mjs
import './hooks.mjs'; // loads the app's own TypeScript, with stand-ins for Expo and React Native

const q = await import('../../src/questions.ts');
const daily = await import('../../src/dailyQuestion.ts');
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
const ids = (list) => list.map((x) => x.id);

// ---- The list itself ----
const all = q.QUESTIONS;
check('question ids are unique', new Set(ids(all)).size === all.length);
check('question texts are unique', new Set(all.map((x) => x.text)).size === all.length);
check('every question fits the notification (200 characters)', all.every((x) => x.text.length <= 200));
check('every question asks something', all.every((x) => x.text.includes('?')), all.filter((x) => !x.text.includes('?')).map((x) => x.id).join());
check('every part of memory has questions', ['about', 'preferences', 'goals', 'people', 'projects'].every((c) => all.some((x) => x.category === c)));
check('no American spellings', !all.some((x) => /\b(favorite|color|humor|organize|center)\b/i.test(x.text)));

// ---- Picking ----
let next = q.nextQuestions([], [], '');
check('seven at a time by default', next.length === 7);
check('an empty memory takes turns between the parts', next.slice(0, 5).map((x) => x.category).join() === 'about,preferences,goals,people,projects',
  next.map((x) => x.category).join());
check('no question twice in one batch', new Set(ids(next)).size === next.length);

const memories = [
  fact('a', 'Sam works at Acme as an accountant', 'projects'),
  fact('b', 'Sam prefers short answers', 'preferences'),
  fact('c', 'Sam has a cat called Miso', 'people'),
  fact('d', 'Sam lives in Lisbon'),
  fact('e', 'Sam is learning Spanish', 'goals'),
  fact('f', 'Sam used to have a dog', 'people', { until: '2026-10-01' }),
];
next = q.nextQuestions(memories, [], 'Sam', 40);
const got = new Set(ids(next));
check('skips what memory already answers: work', !got.has('work'));
check('skips what memory already answers: length', !got.has('length'));
check('skips what memory already answers: pets', !got.has('pets'));
check('skips what memory already answers: area', !got.has('area'));
check('skips what memory already answers: learning', !got.has('learning'));
const skips = (text, category, id) => !q.nextQuestions([fact('x', text, category)], [], 'Sam', 80).some((x) => x.id === id);
check('skips: British English answers the spelling question', skips('Sam prefers British English', 'preferences', 'spelling'));
check('skips: a vegetarian answers the food question', skips('Sam is vegetarian', 'about', 'food-avoid'));
check('skips: a planner answers how they keep track', skips('Sam plans their day in a paper planner', 'preferences', 'planning'));
check('skips: a garden answers the home project question', skips('Sam is redoing the garden this spring', 'projects', 'home-project'));
check('skips: a long-term aim answers the few-years question', skips('Sam wants to run their own studio in five years', 'goals', 'few-years'));
check('does not skip on an unrelated fact', !skips('Sam likes jazz', 'about', 'food-avoid'));
check('a fact no longer true answers nothing', q.nextQuestions([fact('f', 'Sam has a dog', 'people', { until: '2026-10-01' })], [], '', 40).some((x) => x.id === 'pets'));
check('a name in Settings answers "what should I call you"', !got.has('name') && q.nextQuestions([], [], '', 40).some((x) => x.id === 'name'));
check('"a cat called Miso" does not answer the name question', q.nextQuestions([fact('c', 'Sam has a cat called Miso', 'people')], [], '', 40).some((x) => x.id === 'name'));

const fewest = q.nextQuestions([
  fact('1', 'Sam is a nurse'), fact('2', 'Sam enjoys climbing'), fact('3', 'Sam speaks Portuguese'),
  fact('4', 'Sam prefers a casual tone', 'preferences'), fact('5', 'Sam likes examples', 'preferences'),
  fact('6', 'Sam wants to run a marathon', 'goals'),
  fact('7', 'Sam has a sister called Ana', 'people'),
], [], 'Sam', 3);
check('the part of memory with the fewest facts goes first', fewest[0].category === 'projects', fewest.map((x) => x.category).join());

const asked = ['work', 'free-evening', 'name', 'length'];
next = q.nextQuestions([], asked, '', 40);
check('questions already asked wait until the rest have been', !next.some((x) => asked.includes(x.id)));
const everyId = ids(all);
next = q.nextQuestions([], everyId, '', 40);
check('once every question has been asked, it starts again', next.length > 0);
check('but not with the ten most recent', !next.some((x) => everyId.slice(-10).includes(x.id)));
check('asks for fewer when fewer are left', q.nextQuestions([], everyId.slice(0, -2), '', 7).length === 2);

// ---- Asking more about what it already knows ----
const now = new Date('2026-12-03T20:00:00Z');
const known2 = [
  fact('g1', 'Sam is learning Python towards a job in data', 'goals'),
  fact('p1', 'Sam is building a shed in the garden', 'projects'),
  fact('pr', 'Sam prefers short answers', 'preferences'),
  fact('old', 'Sam used to live in Leeds', 'about', { until: '2026-11-20' }),
  { id: 'new', fact: 'Sam has a sister called Ana', added: '2026-12-02', category: 'people' },
  fact('long', `Sam ${'really '.repeat(20)}likes long walks`),
  fact('nick', 'Sam goes by Sammy, short for Samantha'),
  fact('kid', 'Sam has a daughter called Ana', 'people'),
];
const follows = q.followUps(known2, 'Sam', now);
check('follow-up: never about their name', !follows.some((x) => x.id === 'follow:nick'));
check('follow-up: someone "called" something still counts', follows.some((x) => x.id === 'follow:kid'));
check('follow-up: asks how a goal is going', follows.some((x) => x.id === 'follow:g1' && x.text === 'You told me: "Learning Python towards a job in data". How\'s it going?'), JSON.stringify(follows.map((x) => x.text)));
check('follow-up: projects ask what is next', follows.some((x) => x.id === 'follow:p1' && /what's next\?$/.test(x.text)));
check('follow-up: never about preferences', !follows.some((x) => x.id === 'follow:pr'));
check('follow-up: never about something no longer true', !follows.some((x) => x.id === 'follow:old'));
check('follow-up: not about a fact learnt in the last few days', !follows.some((x) => x.id === 'follow:new'));
check('follow-up: not when the fact is too long to quote', !follows.some((x) => x.id === 'follow:long'));
check('follow-up: fits the notification', follows.every((x) => x.text.length <= 200));
let mixed = q.nextQuestions(known2, [], 'Sam', 7, now);
check('every third question is a follow-up', mixed[2].id.startsWith('follow:') && !mixed[0].id.startsWith('follow:') && !mixed[1].id.startsWith('follow:'),
  mixed.map((x) => x.id).join());
check('no question twice in a mixed batch', new Set(ids(mixed)).size === mixed.length);
mixed = q.nextQuestions(known2, ['follow:g1', 'follow:p1'], 'Sam', 40, now);
check('a follow-up already asked is never asked again', !mixed.some((x) => x.id === 'follow:g1' || x.id === 'follow:p1'));
mixed = q.nextQuestions(known2, ids(all), 'Sam', 7, now);
check('when the list is used up, follow-ups still come', mixed.some((x) => x.id.startsWith('follow:')));
check('questionId finds a follow-up by its text', q.questionId(follows[0].text, known2, 'Sam') === follows[0].id);
check('questionId: a follow-up about a fact since forgotten is null', q.questionId(follows[0].text, [], 'Sam') === null);

check('questionId finds a question by its text', q.questionId(all[3].text) === all[3].id);
check('questionId: unknown text is null', q.questionId('What is your bank PIN?') === null);

// ---- Times ----
check('parseTime reads 20:30', JSON.stringify(q.parseTime('20:30')) === '{"hour":20,"minute":30}');
check('parseTime reads 8:00', JSON.stringify(q.parseTime('8:00')) === '{"hour":8,"minute":0}');
check('parseTime: nonsense is 19:00', JSON.stringify(q.parseTime('25:99')) === '{"hour":19,"minute":0}' && q.parseTime('').hour === 19);
check('every offered time can be read', q.QUESTION_TIMES.every((t) => `${String(q.parseTime(t).hour).padStart(2, '0')}:${String(q.parseTime(t).minute).padStart(2, '0')}` === t));

// ---- The notification's link ----
const token = '0123456789abcdef0123456789abcdef';
check('link: the notification\'s own link', daily.isQuestionLink(`aislet://question?k=${token}`, token));
check('link: a wrong token is ignored', !daily.isQuestionLink('aislet://question?k=ffffffffffffffffffffffffffffffff', token));
check('link: anything extra is ignored', !daily.isQuestionLink(`aislet://question?k=${token}&q=hi`, token));
check('link: the widget\'s links are not questions', !daily.isQuestionLink(`aislet://new?k=${token}`, token));
check('link: no token on the phone means no link works', !daily.isQuestionLink(`aislet://question?k=${token}`, ''));
check('link: not supported off Android', daily.questionSupported === false && daily.takeAnswers().length === 0);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
