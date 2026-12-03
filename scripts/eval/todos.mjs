// Checks for follow-ups (src/todos.ts): which messages offer a reminder, and how it's worded. Made-up messages only.
//   node scripts/eval/todos.mjs
import './hooks.mjs';

const t = await import('../../src/todos.ts');
let failed = 0;
let passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}
const is = (message, expected) => {
  const got = t.todoFrom(message);
  check(`"${message}" → ${expected === null ? 'nothing' : `"${expected}"`}`, got === expected, `got ${JSON.stringify(got)}`);
};

// Offered
is('I need to renew my passport', 'Renew your passport');
is('Ugh, I have to call the dentist tomorrow.', 'Call the dentist tomorrow');
is("I've got to send the invoice to Priya", 'Send the invoice to Priya');
is('I really need to back up my laptop, but I keep forgetting', 'Back up your laptop');
is("Don't worry, I mustn't forget to water the plants", 'Water the plants');
is('i should book the MOT for the car', 'Book the MOT for the car');
is('I need to pick up the parcel because it goes back on Friday', 'Pick up the parcel');

// Not offered: questions, requests for help, thinking, too vague or too long
is('Do I need to renew my passport?', null);
is('What should I cook tonight?', null);
is('Can you help me write the email I need to send to Sam', null);
is('Write a cover letter, I need to apply for this job', null);
is('I need to know how compound interest works', null);
is('I need to decide between the two flats', null);
is('I need to sleep', null);
is('I should go to bed', null);
is('I need to', null);
is('The shop said you have to bring a receipt', null);
is(`I need to ${'do this and that and the other thing '.repeat(3)}`, null);
is('', null);

// Times
const evening = t.reminderTimes(new Date('2026-12-03T10:00:00'));
check('morning: this evening, tomorrow and next week', evening.map((x) => x.label).join() === 'This evening,Tomorrow,Next week');
check('this evening is 19:00 today', new Date(evening[0].at).getHours() === 19 && new Date(evening[0].at).getDate() === 3);
check('tomorrow is 09:00 the next day', new Date(evening[1].at).getHours() === 9 && new Date(evening[1].at).getDate() === 4);
check('next week is a week today at 09:00', new Date(evening[2].at).getDate() === 10);
check('after 6pm there is no "this evening"', t.reminderTimes(new Date('2026-12-03T18:30:00')).map((x) => x.label).join() === 'Tomorrow,Next week');
check('across the month end', new Date(t.reminderTimes(new Date('2026-12-31T20:00:00'))[0].at).getMonth() === 0);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
