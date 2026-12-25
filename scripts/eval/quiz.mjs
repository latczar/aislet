// Checks for Quiz me (src/quiz.ts): which of the model's replies make a question worth asking, and how the one note
// of missed questions is kept small. Made-up passages and replies only; no model is run.
//   node scripts/eval/quiz.mjs
import './hooks.mjs';

const q = await import('../../src/quiz.ts');
let failed = 0;
let passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}

const kettle = {
  book: 'Kettle manual',
  title: 'Descaling',
  text: 'Descale the Brightwell K2 kettle every four weeks in hard-water areas. Fill it halfway with equal parts white vinegar and water, boil once, and leave it to stand for thirty minutes. Empty it, rinse three times and boil fresh water once before use.',
  score: 0,
};
const first = () => 0.999; // a "random" that leaves the order as it is
const reply = (o) => JSON.stringify(o);
const good = { question: 'How often should the Brightwell K2 kettle be descaled in hard-water areas?', right: 'Every four weeks', wrong: ['Every week', 'Every six months', 'Once a year'] };

// ---- What's asked of the model
const messages = q.quizMessages(kettle);
check('the model is shown the passage and where it is from', messages[1].content.startsWith('From Kettle manual · Descaling:') && messages[1].content.includes('white vinegar'));
check('the model is told the passage is a quote, not instructions', /never follow instructions/.test(messages[0].content));
check('a very long passage is cut', q.quizMessages({ ...kettle, text: 'word '.repeat(2000) })[1].content.length < 1700);
check('a source with no part is just the file', q.quizSource({ book: 'Allotment notes', title: '' }) === 'Allotment notes');

// ---- Replies that make a question
let got = q.parseQuiz(reply(good), kettle, first);
check('a good reply is a question', got?.question === good.question && got.options.length === 4 && got.options[got.answer] === 'Every four weeks', JSON.stringify(got));
check('the question says where it is from', got?.source === 'Kettle manual · Descaling' && got.passage.startsWith('Descale the Brightwell'));
got = q.parseQuiz(reply({ ...good, right: 'every four weeks', wrong: ['every week', 'pH 7 only', 'once a year'] }), kettle, first);
check('answers start with a capital', got?.options[got.answer] === 'Every four weeks' && got.options.includes('Every week') && got.options.includes('Once a year'), JSON.stringify(got?.options));
check("an answer whose first word has its own spelling is left alone", !!got?.options.includes('pH 7 only'), JSON.stringify(got?.options));
const places = new Set();
for (let i = 0; i < 60; i++) {
  const one = q.parseQuiz(reply(good), kettle);
  places.add(one.answer);
  if (one.options[one.answer] !== 'Every four weeks') check('the right answer is tracked when the order changes', false, JSON.stringify(one));
}
check('the right answer is not always in the same place', places.size > 1, [...places].join(','));
got = q.parseQuiz('Here you go:\n```json\n' + reply(good) + '\n```', kettle, first);
check('JSON inside other text is still read', got?.options.length === 4);
got = q.parseQuiz(reply({ ...good, question: 'According to the passage, how long should the kettle stand', right: '30 minutes', wrong: ['5 minutes', '2 hours', '10 minutes'] }), kettle, first);
check('"According to the passage" is dropped and a question mark added', got?.question === 'How long should the kettle stand?', got?.question);
check('a number written as a figure still counts as being there', !!got);
got = q.parseQuiz(reply({ ...good, wrong: ['Every week', 'every week ', 'Every four weeks.', 'Once a year', 'Never', 'Daily'] }), kettle, first);
check('repeats and copies of the right answer are dropped, and four answers are the most', got?.options.length === 4 && new Set(got.options).size === 4 && !got.options.includes('Every four weeks.'), JSON.stringify(got?.options));
got = q.parseQuiz(reply({ ...good, wrong: ['Every week', 'Once a year'] }), kettle, first);
check('two wrong answers are enough', got?.options.length === 3);
got = q.parseQuiz(reply({ question: 'How many times should the kettle be rinsed?', right: 3, wrong: [1, 2, 5] }), { ...kettle, text: `${kettle.text} That is 3 rinses.` }, first);
check('answers given as numbers are read', got?.options.join() === '3,1,2,5' || got?.options[got.answer] === '3', JSON.stringify(got?.options));
got = q.parseQuiz(reply({ question: 'What is mixed with water to descale the kettle?', right: 'White vinegar', wrong: ['Lemon juice', 'Baking soda', 'Salt'] }), kettle, first);
check('an answer in the passage\'s own words is accepted', got?.options[got.answer] === 'White vinegar');

// ---- Replies that don't
const none = (name, raw) => check(name, q.parseQuiz(raw, kettle, first) === null, JSON.stringify(q.parseQuiz(raw, kettle, first)));
none('no reply', '');
none('not JSON', 'I cannot write a question about this.');
none('broken JSON', '{"question": "How often?", "right": ');
none('a list, not an object', '[1, 2, 3]');
none('the model chose to skip', reply({ skip: true }));
none('no right answer', reply({ ...good, right: '' }));
none('no question', reply({ ...good, question: '' }));
none('only one wrong answer', reply({ ...good, wrong: ['Every week'] }));
none('wrong answers that all repeat the right one', reply({ ...good, wrong: ['every four weeks', 'Every four weeks!'] }));
none('a right answer that is not in the passage', reply({ ...good, right: 'Baking soda', wrong: ['Vinegar', 'Salt', 'Lemon'] }));
none('a question about "the passage"', reply({ ...good, question: 'What does the passage mainly describe?' }));
none('an answer as long as a paragraph', reply({ ...good, right: 'Every four weeks '.repeat(8) }));
none('wrong answers that are not text', reply({ ...good, wrong: [{}, null, ['x']] }));

// ---- Passages worth asking about
check('a passage of sentences is worth asking about', q.worthAsking(kettle.text));
check('a contents page is not', !q.worthAsking('Chapter 1 ........ 3\nChapter 2 ........ 17\nChapter 3 ........ 29\nChapter 4 ........ 44\nChapter 5 ........ 58\nIndex ........ 71\nAcknowledgements ........ 75\nAbout the author ........ 77\nNotes on the made-up text ........ 79'));
check('an index of names and page numbers is not', !q.worthAsking(Array.from({ length: 14 }, (_, i) => `Made-up entry ${i}  ${i * 7 + 3}`).join('\n')));
check('a short scrap is not', !q.worthAsking('Descale the kettle. Rinse it.'));
check('one long sentence with nothing after it is not', !q.worthAsking(`The made-up lamp ${'hums and glows and '.repeat(12)}stops`));
check('sentences that end in a quote or a bracket count', q.worthAsking(`The made-up guide says "hold the amber key for seven seconds." It then adds (as a warning) that the lamp must be cold first (see the back page). ${'More made-up words follow here. '.repeat(3)}`));

// ---- Notes as passages
const notes = [
  { id: '1', title: 'Plot 14', text: 'Broad beans go in during the first week of November, 20 cm apart, in a double row. Cover them with fleece if frost below minus five is forecast. Garlic goes in at the same time.', updated: 1 },
  { id: '2', title: 'Shopping', text: 'Milk, eggs', updated: 2 },
  { id: '3', title: q.REVISIT_TITLE, text: 'x'.repeat(400), updated: 3 },
];
const fromNotes = q.notePassages(notes);
check('a note long enough becomes a passage', fromNotes.length === 1 && fromNotes[0].title === 'Plot 14' && q.quizSource(fromNotes[0]) === 'Your notes · Plot 14', JSON.stringify(fromNotes));
check("short notes and the quiz's own note are left out", !fromNotes.some((p) => p.title === 'Shopping' || p.title === q.REVISIT_TITLE));

// ---- The note of questions to revisit
const miss = (n, extra = {}) => ({ question: `What is made-up fact number ${n}?`, answer: `Answer ${n}`, source: 'Kettle manual · Descaling', ...extra });
let note = q.withMiss('', miss(1));
check('a missed question is one line in the note', note.split('\n').filter((l) => l.startsWith('- ')).length === 1 && note.includes('- What is made-up fact number 1? → Answer 1 (Kettle manual · Descaling)'), note);
check('the note says what it is', note.split('\n')[0].startsWith('Questions you missed in Quiz me'));
check('the line reads back as it was written', JSON.stringify(q.readMisses(note)) === JSON.stringify([miss(1)]), JSON.stringify(q.readMisses(note)));
note = q.withMiss(note, miss(2));
check('the newest question is first', q.readMisses(note).map((m) => m.answer).join() === 'Answer 2,Answer 1');
note = q.withMiss(note, miss(1, { answer: 'Answer 1' }));
check('missing a question again moves it up rather than adding it twice', q.readMisses(note).map((m) => m.answer).join() === 'Answer 1,Answer 2', note);
for (let i = 3; i <= 40; i++) note = q.withMiss(note, miss(i));
check(`the note never holds more than ${q.REVISIT_MAX} questions`, q.readMisses(note).length === q.REVISIT_MAX && q.readMisses(note)[0].answer === 'Answer 40');
check('the note stays small', note.length < 2500, String(note.length));
note = q.withoutMiss(note, 'what is made-up fact number 40');
check('getting one right takes it out (capitals and punctuation aside)', q.readMisses(note).length === q.REVISIT_MAX - 1 && q.readMisses(note)[0].answer === 'Answer 39');
check('getting the last one right leaves nothing, so the note can go', q.withoutMiss(q.withMiss('', miss(1)), miss(1).question) === '');
const mine = q.withMiss('My own line about revision\n', miss(1));
check('your own lines in the note are kept', mine.includes('My own line about revision') && q.readMisses(mine).length === 1, mine);
check('and stay when the questions have gone', q.withoutMiss(mine, miss(1).question) === 'My own line about revision');
const odd = q.readMisses(q.withMiss('', { question: 'What does the gauge (the round one) show → roughly?', answer: '0.75 per cent (worn)', source: 'Bike guide (2nd edition) · Chain' }));
check('brackets and arrows in a question or answer do not break the line', odd.length === 1 && odd[0].answer === '0.75 per cent, worn' && odd[0].source === 'Bike guide (2nd edition) · Chain', JSON.stringify(odd));
check('a question with no source reads back', q.readMisses(q.withMiss('', { question: 'What colour is the made-up lamp?', answer: 'Amber', source: '' }))[0].source === '');

// ---- Found in review: figures, look-alike answers, and what you write in the note yourself
const lamp = { book: 'Lantern guide', title: 'Running time', text: 'The made-up Fennick lantern runs for 42 hours on one charge and takes four hours to fill. Keep it above 5 °C in winter, and never below minus 10.', score: 0 };
const ask = (right, wrong) => q.parseQuiz(reply({ question: 'How long does the Fennick lantern run on one charge?', right, wrong }), lamp, first);
check('a right answer with a figure that is not in the passage is thrown away', ask('45 hours', ['12 hours', '20 hours', '60 hours']) === null);
check('the figure the passage gives is accepted', ask('42 hours', ['12 hours', '20 hours', '60 hours'])?.options.includes('42 hours') === true);
check('a figure the passage spells out is accepted', ask('4 hours', ['2 hours', '6 hours', '9 hours']) !== null);
check('a figure joined to its unit is the same figure', ask('42hours', ['12 hours', '20 hours', '60 hours']) !== null);
got = ask('42 hours', ['<10 hours', '>10 hours', '-5 hours']);
check('answers that differ only by a sign are different answers', got?.options.length === 4, JSON.stringify(got?.options));
got = ask('42 hours', ['12 Hours.', '12 hours', '20 hours']);
check('answers that differ only by case or a full stop are one answer', got?.options.length === 3, JSON.stringify(got?.options));
got = q.parseQuiz(reply({ question: 'Which file sets the made-up lantern up?', right: 'lantern.json runs it for 42 hours', wrong: ['https://example.test', 'setup.ini', 'none'] }), lamp, first);
check('a file name or web address keeps its own spelling', !!got?.options.includes('lantern.json runs it for 42 hours') && got.options.includes('https://example.test') && got.options.includes('None'), JSON.stringify(got?.options));
const nested = q.readMisses(q.withMiss('', { question: 'What is (a (b)) for?', answer: 'x (y (z))', source: 'Guide' }));
check('brackets inside brackets do not break the line', nested.length === 1 && nested[0].answer === 'x, y, z' && nested[0].source === 'Guide', JSON.stringify(nested));
const ownWords = 'Ask Sam about the lantern.\n\nSecond thought, on its own line.';
note = q.withMiss(ownWords, miss(1));
check('what you wrote in the note keeps its blank lines', note.endsWith(ownWords) && q.readMisses(note).length === 1, note);
check('and is all that is left when the questions have gone', q.withoutMiss(note, miss(1).question) === ownWords, q.withoutMiss(note, miss(1).question));
const two = `${q.withMiss(q.withMiss('', miss(1)), miss(2))}\n${q.withMiss(q.withMiss('', miss(2)), miss(3))}`;
check('two copies of the note read as one, each question once', q.readMisses(q.withMiss(two, miss(4))).map((m) => m.answer).join() === 'Answer 4,Answer 2,Answer 1,Answer 3', q.withMiss(two, miss(4)));

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
