// Checks for the word rules every search without AI uses (src/words.ts). No model.
//   node scripts/eval/words.mjs
import './hooks.mjs';

const w = await import('../../src/words.ts');
let failed = 0;
let passed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
};
const finds = (typed, written) => check(`"${typed}" finds "${written}"`, w.wordForms(typed).includes(w.wordsOf(written).join(' ')), w.wordForms(typed).join(' '));
const apart = (typed, written) => check(`"${typed}" doesn't find "${written}"`, !w.wordForms(typed).includes(written), w.wordForms(typed).join(' '));

for (const [a, b] of [
  ['egg', 'eggs'], ['boil', 'boiled'], ['boil', 'boiling'], ['descale', 'descaling'], ['tomato', 'tomatoes'], ['baby', 'babies'], ['skip', 'skipped'],
  ['skip', 'skipping'], ['bake', 'baking'], ['stitch', 'stitches'], ['box', 'boxes'], ['shelf', 'shelves'], ['knife', 'knives'], ['burn', 'burns'],
  ['tyre', 'tyres'], ['prune', 'pruned'], ['vaccinate', 'vaccination'], ['vaccinated', 'vaccinations'], ['fry', 'fried'], ['fry', 'frying'], ['drip', 'dripping'],
  ['travel', 'travelled'], ['stop', 'stopped'], ['sprained', 'sprains'], ['squealing', 'squeal'], ['service', 'serviced'], ['child', 'children'],
  ['wifi', 'Wi-Fi'], ['fridge', 'refrigerator'], ['class', 'classes'], ['bus', 'buses'], ['glass', 'glasses'], ['fall', 'falling'],
]) { finds(a, b); finds(b, a); }
finds('creme', 'Crème');
finds('Café', 'cafe');
finds('installation', 'install');
finds('E119', 'e119');
finds('nosebleed', 'nosebleeds');
finds('bed', 'beds');
finds('speed', 'speeding');
for (const [a, b] of [
  ['news', 'new'], ['evening', 'even'], ['caring', 'car'], ['wages', 'wag'], ['thing', 'th'], ['string', 'str'], ['bus', 'bu'], ['glass', 'glas'], ['need', 'ne'],
  ['baking', 'bak'], ['this', 'thi'], ['h7', 'h7s'], ['analysis', 'analysi'], ['station', 'st'], ['ration', 'r'],
]) apart(a, b);
check('the word itself comes first', w.wordForms('descaling')[0] === 'descaling');

const share = (words, text) => w.matchOf(w.asked(words.split(' ')), text);
check('every word there, in other forms', share('boil egg', 'Boiled eggs: six minutes.').share === 1);
check('half of them there', share('boil kettle', 'Boiled eggs').share === 0.5);
check('a word inside another is not that word', share('car', 'cardboard').share === 0);
check('ordinary words count for less', Math.abs(share('best tram', 'The tram leaves').share - 1 / 1.3) < 1e-9);
check('ordinary words alone say nothing', !share('best time', 'The best time of day').telling && share('best time', 'The best time of day').share === 1);
check('two words side by side', share('front tyre', 'Front tyres take 33 psi').pairs === 1);
check('two words apart', share('front tyre', 'the front door and a flat tyre').pairs === 0);
check('a form of two words', share('wifi password', 'The Wi-Fi password').share === 1);
check('words with accents', share('creme brulee', 'Crème brûlée').share === 1);
check('words of two letters', share('tv', 'Retune the TV').share === 1);
check('nothing asked', share('', 'anything').share === 0);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
