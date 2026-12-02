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
