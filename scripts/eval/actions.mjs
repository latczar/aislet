// Checks for alarm, timer and event cards (src/deviceActions.ts): which replies give a card, and what the chat shows
// instead of the action line. Made-up replies only; no model. (cases/actions.mjs checks what a model writes.)
//   node scripts/eval/actions.mjs
import './hooks.mjs';

const d = await import('../../src/deviceActions.ts');
let failed = 0;
let passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}
/** The reply gives these kinds of card, the chat shows this text, and this many lines couldn't be read. */
const is = (name, reply, kinds, text, unreadable = 0, streaming = false) => {
  const got = d.parseActions(reply, streaming);
  const seen = { kinds: got.actions.map((a) => a.kind).join(), text: got.text, unreadable: got.unreadable };
  const want = { kinds: kinds.join(), text, unreadable };
  check(name, JSON.stringify(seen) === JSON.stringify(want), `got ${JSON.stringify(seen)}`);
};
const EVENT = '[[event 2030-01-15 10:00 | 30m | Dentist]]';

// On a line of its own, as asked for
is('an action on its own line', `Here it is: tap the card to set it.\n${EVENT}`, ['event'], 'Here it is: tap the card to set it.');
is('in bold, with words after it', 'Ready.\n**[[alarm 07:00 | Wake up]]** with days written as mon tue', ['alarm'], 'Ready.');
is('in a list', 'Ready.\n- [[timer 10m | Eggs]]', ['timer'], 'Ready.');
is('in a numbered list', 'Ready.\n1. [[timer 10m | Eggs]]\n2. [[alarm 07:00 | Wake up]]', ['timer', 'alarm'], 'Ready.');
is('one that can\'t be read is dropped and counted', 'Ready.\n[[alarm soon | Wake up]]', [], 'Ready.', 1);
is('a kind that doesn\'t exist is dropped and counted', 'Ready.\n[[song 07:00 | Wake up]]', [], 'Ready.', 1);

// After a few words on the same line, as the phone's 4B wrote it on 25 Dec 2026
is('after a short lead-in', `Here is the event: ${EVENT}`, ['event'], 'Here is the event:');
is('after a whole sentence', 'Here it is: tap the card to set it. [[alarm 06:45 | Wake up]]', ['alarm'], 'Here it is: tap the card to set it.');
is('after a lead-in, in bold', `Here is the event: **${EVENT}**`, ['event'], 'Here is the event:');
is('after a lead-in in a list', '- Eggs: [[timer 10m | Eggs]]\n- Tea: [[timer 4m | Tea]]', ['timer', 'timer'], '- Eggs:\n\n- Tea:');
is('two on one line', 'The alarm: [[alarm 07:00 | Wake up]] and the timer: [[timer 10m | Eggs]]', ['alarm', 'timer'], 'The alarm:');
is('a claim before it is taken out', `I've added it to your calendar: ${EVENT}`, ['event'], '');
is('a line after it stays', `Here is the event: ${EVENT}\nBring your card.`, ['event'], 'Here is the event:\n\nBring your card.');

// Mentioned, not proposed: the text stays as it was
for (const text of [
  'See [[event planning]] and [[timer ideas]] in your notes.',
  'Write [[alarm HH:MM | label]] on a line of its own.',
  'Your note links to [[Dentist]].',
  'The line is `[[alarm 07:00 | Wake up]]`.',
]) is(`left alone: ${text}`, text, [], text);

// While it's being written, the half-written line doesn't flash up
is('half-written, on its own line', 'Ready.\n[[event 2030-01-15 10', [], 'Ready.', 0, true);
is('half-written, after a lead-in', 'Here is the event: [[event 2030-01-15 10', [], 'Here is the event:', 0, true);
is('half-written, with one bracket closed', 'Here is the event: [[event 2030-01-15 10:00 | 30m | Dentist]', [], 'Here is the event:', 0, true);

// The other places that read action lines
const asked = 'Add the dentist to my calendar tomorrow at 10.';
const now = new Date(2030, 0, 13, 9, 0);
check('an event after a lead-in moves to the day asked for', d.eventsOnDayAsked(`Here is the event: ${EVENT}`, asked, now).includes('[[event 2030-01-14 10:00'));
check('a reply without a wrong day is left as it was', d.eventsOnDayAsked('See [[event planning]].', asked, now) === 'See [[event planning]].');
check('a card asked for alone counts after a lead-in', d.withCard('Dear Sam, Tuesday is fine.', `Here is the event: ${EVENT}`) === `Dear Sam, Tuesday is fine.\n\n${EVENT}`);
check('a reply with its card after a lead-in isn\'t missing one', !d.missingCard('with-writing', `Here is the event: ${EVENT}`));
check('copying leaves the line out', d.shownText(`Here is the event: ${EVENT}`) === 'Here is the event:');

console.log(`${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
