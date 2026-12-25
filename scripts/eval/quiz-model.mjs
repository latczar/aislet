// How often a real model's first try gives a usable Quiz me question, and how long it takes. Needs Ollama running.
// Made-up passages only (the kind of thing people keep: a manual, garden notes, a recipe, a service guide).
//   node scripts/eval/quiz-model.mjs [--model qwen3.5:4b] [--url http://localhost:11434] [--runs 2] [--show]
import './hooks.mjs';

const q = await import('../../src/quiz.ts');
const opt = { url: 'http://localhost:11434', model: 'qwen3.5:9b', runs: 2, show: false };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--show') opt.show = true;
  else if (a.startsWith('--')) opt[a.slice(2)] = /^\d+$/.test(process.argv[i + 1]) ? Number(process.argv[++i]) : process.argv[++i];
}

const PASSAGES = [
  ['Kettle manual', 'Descaling', 'Descale the Brightwell K2 kettle every four weeks in hard-water areas. Fill it halfway with equal parts white vinegar and water, boil once, and leave it to stand for thirty minutes. Empty it, rinse three times and boil fresh water once before use.'],
  ['Kettle manual', 'Safety cut-out', 'If the kettle is switched on with too little water, the cut-out stops it. Let it cool for fifteen minutes, then refill above the minimum line. The cut-out resets by itself once the base has cooled.'],
  ['Allotment notes', '', 'Broad beans go in during the first week of November, 20 cm apart, in a double row. Cover them with fleece if frost below minus five is forecast. Garlic is planted at the same time, pointed end up, 15 cm apart. Lift it in July when the leaves turn yellow.'],
  ['Bike service guide', 'Chain', 'Wipe and oil the chain every 150 km, or after any wet ride. Replace it when a chain checker shows 0.75 per cent wear. A worn chain wears out the cassette, which costs four times as much to replace.'],
  ['Bike service guide', 'Tyre pressure', 'Road tyres run best between 80 and 100 psi. Check the pressure once a week, as inner tubes lose air slowly. Wider gravel tyres want far less: 35 to 45 psi is usual.'],
  ['Sourdough starter guide', '', 'A starter is fed once a day at room temperature. Discard all but 50 grams, then stir in 50 grams of strong white flour and 50 grams of water at about 26 degrees. It is ready to bake with when it has doubled in size, which usually takes between four and six hours after a feed.'],
  ['Sourdough starter guide', '', 'Keep the starter in a glass jar with the lid resting on top, never screwed down, so that gas can escape. If a grey liquid collects on the surface, the starter is hungry: pour the liquid off and feed it. A starter kept in the fridge only needs feeding once a week.'],
  ['Your notes', 'Boiler', 'The boiler pressure should sit between 1.0 and 1.5 bar when the heating is off. If it drops below 0.8, open the filling loop under the boiler until the needle reaches 1.2, then close both taps. The engineer who serviced it in March said the expansion vessel may need replacing next year.'],
  ['Tent instructions', 'Pitching', 'Peg out the four corners first, with the door facing away from the wind. Thread the two long poles through the red sleeves and the short pole through the blue sleeve. Guy lines go on last; tighten them again after an hour, because the fabric stretches when it gets damp.'],
  ['Contents', '', 'Chapter 1 ........ 3\nChapter 2 ........ 17\nChapter 3 ........ 29\nChapter 4 ........ 44\nChapter 5 ........ 58\nIndex ........ 71\nAcknowledgements ........ 75\nAbout the author ........ 77\nNotes ........ 79'],
];

let usable = 0;
let tries = 0;
let ms = 0;
for (let run = 0; run < opt.runs; run++) {
  for (const [book, title, text] of PASSAGES) {
    const passage = { book, title, text, score: 0 };
    const started = Date.now();
    const res = await fetch(`${opt.url}/api/chat`, {
      method: 'POST',
      body: JSON.stringify({
        model: opt.model, messages: q.quizMessages(passage), stream: false, think: false, format: 'json',
        options: { num_ctx: 8192, temperature: 0, num_predict: 220, seed: 42 + run },
      }),
    });
    const raw = (await res.json()).message?.content ?? '';
    const took = Date.now() - started;
    const made = q.parseQuiz(raw, passage, () => 0.999);
    const skip = book === 'Contents'; // nothing here to ask: passing it over is the right result
    if (!skip) {
      tries++;
      ms += took;
      if (made) usable++;
    }
    const mark = skip ? (made ? 'ASKED ' : 'passed') : made ? 'ok    ' : 'NONE  ';
    console.log(`${mark} ${(took / 1000).toFixed(1)}s  ${q.quizSource(passage)}${made ? `: ${made.question} → ${made.options[made.answer]} | ${made.options.filter((_, i) => i !== made.answer).join(' / ')}` : ''}`);
    if (!made && (opt.show || !skip)) console.log(`         reply: ${raw.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
}
console.log(`\n${opt.model}: ${usable}/${tries} first tries usable, ${(ms / tries / 1000).toFixed(1)}s each on average`);
