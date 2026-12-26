// A made-up library for scripts/eval/search.mjs: files with one clear answer each, among many that share their words.
// Every name, place and fact is invented.

/** [file name, [heading, text]...]. */
export const FILES = [
  ['Kettle manual', ['Descaling', 'Limescale builds up in hard water areas. To descale the kettle, fill it with equal parts water and white vinegar, leave it for one hour, then rinse it twice.'], ['Safety', 'Never run the kettle without its lid. The base must stay dry.'], ['Guarantee', 'The kettle is covered for three years. Keep the receipt, and register it within 28 days of purchase.']],
  ['Boiler guide', ['Low pressure', 'If the gauge reads below one bar, open the two filling valves under the boiler until it shows 1.5 bar, then close both.'], ['Error codes', 'E119 means the pressure is too low. E133 means no gas is reaching the burner. F28 means it could not light.'], ['Bleeding radiators', 'A radiator that is cold at the top has air in it. Turn the bleed key anticlockwise until water drips, then tighten it.']],
  ['Sunrise recipes', ['Boiled eggs', 'Lower the eggs into boiling water. Six minutes gives a soft yolk, nine a firm one. Cool them in cold water so they peel easily.'], ['Porridge', 'Use one cup of oats to two cups of milk and stir over a low heat for five minutes.'], ['Banana bread', 'Mash three ripe bananas, mix with 200 g of flour and one egg, and bake at 170 degrees for fifty minutes.'], ['Crème brûlée', 'Whisk the yolks with sugar, add warm cream, and bake the ramekins in a water bath. Melt the sugar on top with a blowtorch.']],
  ['Allotment diary', ['Tomatoes', 'Sowed the tomato seeds indoors in March and planted them out in June after the last frost. Pinch out the side shoots every week.'], ['Slugs', 'Copper tape round the pots kept the slugs off the lettuces. Beer traps worked less well.'], ['Compost', 'Turned the heap on Sunday. It needs more cardboard, as it is too wet and smells.'], ['Pruning', 'Pruned the apple trees in January while they were dormant, taking out crossing branches.']],
  ['Tenancy notes', ['Deposit', 'The deposit was £1,150 and is held by the made-up Harbour Deposit Scheme. It should be returned within ten days of agreeing any deductions.'], ['Notice', 'Either side must give two months of notice in writing. The earliest leaving date is 14 August.'], ['Repairs', 'Report leaks to Marlow Lettings on the same day. The landlord pays for the washing machine, the tenant for light bulbs.']],
  ['Car handbook', ['Tyres', 'Front tyres take 33 psi and the rear ones 36 psi when cold. Check them monthly and before long journeys.'], ['Battery', 'If the car will not start, connect the red jump lead to the positive terminal first and the black one to bare metal.'], ['Bulbs', 'The headlight takes an H7 bulb. Do not touch the glass with your fingers.'], ['Servicing', 'Services are due every 12,000 miles or once a year, whichever comes first.']],
  ['Lisbon trip', ['Trams', 'Tram 28 is packed by ten in the morning, so ride it before nine. Pickpockets work the busy stops.'], ['Food', 'Café Moinho does the best custard tarts, two for three euros. Closed on Mondays.'], ['Getting there', 'The airport bus takes 35 minutes and tickets are bought from the driver.']],
  ['First aid basics', ['Burns', 'Hold a burn under cool running water for twenty minutes. Do not use ice or butter. Cover it loosely with cling film.'], ['Nosebleeds', 'Lean forward and pinch the soft part of the nose for ten minutes.'], ['Choking', 'Give up to five back blows, then up to five abdominal thrusts, and call for help.'], ['Sprains', 'Rest the ankle, apply ice wrapped in a towel for fifteen minutes, and keep it raised.']],
  ['Router setup', ['Wi-Fi password', 'The Wi-Fi name and password are printed on the sticker under the router. Hold the small button for ten seconds to reset it.'], ['Slow internet', 'Move the router off the floor and away from the microwave, then restart it. Use the 5 GHz network in the same room.'], ['Lights', 'A steady blue light means it is connected. Flashing orange means it is looking for the line.']],
  ['TV guide', ['Tuning', 'Press Home, then Channels, then Scan to retune the TV. It takes about four minutes.'], ['No sound', 'If there is no sound, check that the soundbar is on HDMI 2 and that Mute is off.']],
  ['Cat care', ['Feeding', 'Feed an adult cat two small meals a day, about 60 g of dry food in all. Leave fresh water out.'], ['Vaccinations', 'Kittens have their first injections at nine weeks and the second three weeks later, then a yearly booster.'], ['Fleas', 'Treat the cat every month and wash its bedding at 60 degrees. Hoover the skirting boards.']],
  ['Sewing machine', ['Threading', 'Wind the bobbin first. Take the thread through the tension discs, down to the hook, and through the needle from front to back.'], ['Skipped stitches', 'A blunt or bent needle makes the machine skip stitches. Fit a new one with the flat side to the back.']],
  ['Running plan', ['Week one', 'Run for one minute and walk for two, eight times over, three days a week.'], ['Injuries', 'Shin splints usually come from doing too much too soon. Rest for a week and replace shoes after 500 miles.'], ['Race day', 'The Fenwick half marathon starts at 9.30 by the bandstand. Bags are left in the sports hall.']],
  ['Bike repairs', ['Punctures', 'Take the wheel off, lever out the inner tube, find the hole in a bowl of water, then roughen it and stick on a patch.'], ['Brakes', 'If the brakes squeal, clean the rims and toe in the pads by a millimetre.'], ['Chain', 'Wipe the chain and oil it every 100 miles, or after riding in the rain.']],
  ['Paint and decorating', ['Damp', 'Treat mould with a fungicidal wash and let the wall dry for two days before painting over it.'], ['Gloss', 'Sand lightly between coats of gloss, and leave sixteen hours before the second coat.'], ['Coverage', 'One litre of emulsion covers about 12 square metres.']],
  ['Meeting minutes May', ['Hall roof', 'Priya will get three quotes for the hall roof by 6 June. The leak is above the stage.'], ['Money', 'The committee has £2,340 in the bank after paying for the insurance.'], ['Summer fair', 'The fair is on 19 July. Tom is booking the bouncy castle and Ana is running the cake stall.']],
  ['Coffee machine', ['Cleaning', 'Run the cleaning cycle once a month with one tablet. Wipe the steam wand straight after frothing milk.'], ['Grind', 'If the coffee comes out too fast, set the grinder finer. If it drips, set it coarser.']],
  ['Knots', ['Bowline', 'The bowline makes a loop that will not slip. The rabbit comes out of the hole, round the tree and back down the hole.'], ['Clove hitch', 'The clove hitch ties a rope to a post quickly, but it can work loose.']],
  ['Baby sleep notes', ['Naps', 'At six months most babies nap three times a day, about three hours in all.'], ['Teething', 'A chilled teething ring helps sore gums. Avoid gels with numbing medicine in them.']],
  ['Fridge freezer', ['Defrosting', 'Switch it off, prop the door open and put towels down. Defrost the freezer when the ice is 5 mm thick.'], ['Temperature', 'Keep the fridge at 4 degrees and the freezer at minus 18.'], ['Noise', 'A gurgling sound is normal: it is the coolant moving. Loud rattling usually means it is not level.']],
];

/** [what they type, the file, words that must be in the passage found]. */
export const ASKED = [
  ['how do I descale the kettle', 'Kettle manual', 'white vinegar'],
  ['descaling a kettle', 'Kettle manual', 'white vinegar'],
  ['is my kettle still under guarantee?', 'Kettle manual', 'three years'],
  ['what does error E119 mean', 'Boiler guide', 'E119'],
  ['boiler pressure is low, what do I do?', 'Boiler guide', 'pressure'],
  ['my radiator is cold at the top', 'Boiler guide', 'bleed key'],
  ['how do you bleed a radiator', 'Boiler guide', 'bleed key'],
  ['how long should I boil an egg for', 'Sunrise recipes', 'soft yolk'],
  ['how much milk for porridge', 'Sunrise recipes', 'oats'],
  ['what temperature do you bake banana bread at?', 'Sunrise recipes', '170 degrees'],
  ['creme brulee', 'Sunrise recipes', 'blowtorch'],
  ['when did I plant the tomatoes', 'Allotment diary', 'June'],
  ['how do I stop slugs eating my lettuce', 'Allotment diary', 'Copper tape'],
  ['when should I prune an apple tree', 'Allotment diary', 'January'],
  ['why does the compost smell', 'Allotment diary', 'cardboard'],
  ['how much was my deposit', 'Tenancy notes', '1,150'],
  ['how much notice do I have to give to leave the flat', 'Tenancy notes', 'two months'],
  ['who do I report a leak to', 'Tenancy notes', 'Marlow'],
  ['tyre pressure for the front tyre', 'Car handbook', '33 psi'],
  ["car won't start, how do I connect jump leads", 'Car handbook', 'positive terminal'],
  ['what bulb does the headlight need', 'Car handbook', 'H7'],
  ['how often should the car be serviced', 'Car handbook', '12,000'],
  ['best time to ride tram 28', 'Lisbon trip', 'before nine'],
  ['cafe moinho', 'Lisbon trip', 'custard tarts'],
  ['how do I treat a burn', 'First aid basics', 'twenty minutes'],
  ['what to do for a nosebleed', 'First aid basics', 'Lean forward'],
  ['sprained ankle', 'First aid basics', 'keep it raised'],
  ["where's the wifi password", 'Router setup', 'sticker'],
  ['what does a flashing orange light on the router mean', 'Router setup', 'looking for the line'],
  ['how do I retune the TV', 'TV guide', 'Scan'],
  ['tv', 'TV guide', 'TV'],
  ['TV has no sound', 'TV guide', 'soundbar'],
  ['how much should I feed my cat', 'Cat care', '60 g'],
  ['when do kittens get vaccinated', 'Cat care', 'nine weeks'],
  ['getting rid of fleas', 'Cat care', 'bedding'],
  ['sewing machine keeps skipping stitches', 'Sewing machine', 'bent needle'],
  ['how do I thread the sewing machine', 'Sewing machine', 'bobbin'],
  ['what time does the half marathon start', 'Running plan', '9.30'],
  ['fixing a puncture', 'Bike repairs', 'inner tube'],
  ['how often should I oil my bike chain', 'Bike repairs', '100 miles'],
  ['squealing brakes', 'Bike repairs', 'toe in'],
  ['can I paint over mould', 'Paint and decorating', 'fungicidal'],
  ['how many square metres does a litre of paint cover', 'Paint and decorating', '12 square'],
  ['who is booking the bouncy castle', 'Meeting minutes May', 'Tom'],
  ['how much money does the committee have', 'Meeting minutes May', '2,340'],
  ['coffee dripping too slowly, change the grind?', 'Coffee machine', 'coarser'],
  ['how do I tie a bowline', 'Knots', 'rabbit'],
  ['how many naps does a six month old baby need', 'Baby sleep notes', 'three times'],
  ['when should I defrost the freezer', 'Fridge freezer', '5 mm'],
  ['what temperature should the fridge be', 'Fridge freezer', '4 degrees'],
];

/** The same, mistyped as on a phone. */
export const MISTYPED = [
  ['descale ketle', 'Kettle manual', 'white vinegar'],
  ['bananna bread', 'Sunrise recipes', '170 degrees'],
  ['raditor cold', 'Boiler guide', 'bleed key'],
  ['tomatos', 'Allotment diary', 'tomato'],
  ['vacination kittens', 'Cat care', 'nine weeks'],
  ['deposti', 'Tenancy notes', '1,150'],
  ['puncutre', 'Bike repairs', 'inner tube'],
  ['bowlin knot', 'Knots', 'rabbit'],
];

/** Asked in a chat, these have nothing to do with the library: offering a file would be a nuisance. */
export const UNRELATED = [
  'what is the capital of Australia', 'write a birthday message for my sister', 'how do black holes form', 'tell me a joke about penguins',
  'should I learn Spanish or French first', 'who wrote Pride and Prejudice', 'explain compound interest simply', 'what is the plot of Hamlet',
  'help me plan a budget for next month', 'how far away is the moon', 'what are good names for a dog', 'summarise the causes of the first world war',
  'why is the sky blue', 'give me ideas for a date night', 'convert 40 miles to kilometres', 'what should I wear to an interview',
  'how do vaccines work in the body', 'what time is it in Tokyo', 'how do I write a for loop in Python', 'is it going to rain in Leeds tomorrow',
];

/** Ordinary writing that shares the files' words, so finding the right one takes more than one word in common. */
export function noise(count) {
  let seed = 7;
  const pick = (list) => list[(seed = (seed * 1103515245 + 12345) % 2147483648) % list.length];
  const who = ['Mr Fenwick', 'The neighbour', 'Aunt Jo', 'The caretaker', 'A visitor', 'Our driver', 'The baker', 'Nadia', 'The team', 'My cousin'];
  const did = ['left', 'moved', 'talked about', 'looked for', 'forgot', 'photographed', 'borrowed', 'sold', 'wanted', 'mentioned', 'painted', 'cleaned', 'started with', 'changed', 'needed'];
  const what = ['the kettle', 'a cold radiator', 'an old boiler', 'a boiled egg', 'some milk', 'the bread', 'a tomato plant', 'the apple tree', 'the front door', 'a flat tyre', 'the car', 'a tram ticket',
    'the first bus', 'a burn on the table', 'the router', 'the TV', 'the cat', 'a sewing box', 'the half marathon', 'a bike', 'the chain', 'some paint', 'the hall', 'the money', 'a coffee', 'the rope', 'the baby', 'the freezer',
    'the wall', 'the light', 'the washing machine', 'a long letter', 'the summer fair', 'the time', 'the temperature', 'a password'];
  const when = ['on Monday', 'in the morning', 'after lunch', 'for a month', 'last year', 'before the rain', 'at the weekend', 'every day', 'by the window', 'in the kitchen', 'near the station', 'at work', 'for the first time', 'over the winter'];
  const more = ['It took much longer than anyone thought.', 'Nobody knew what to do next.', 'That was the best part of the day.', 'We should do it again next year.', 'It did not start well.', 'There was no need to hurry.', 'It means a lot to them.', 'They had to give it back.'];
  return Array.from({ length: count }, (_, n) => [`Journal ${String(n + 1).padStart(3, '0')}`, ...Array.from({ length: 6 }, (_x, k) => [
    `Entry ${k + 1}`, Array.from({ length: 7 }, () => `${pick(who)} ${pick(did)} ${pick(what)} ${pick(when)}. ${pick(more)}`).join(' '),
  ])]);
}

// ---- A second set, written on 26 Dec 2026 after the rules were settled, to see how they do on questions they were
// never adjusted for. Don't tune against these: add a third set instead.

export const LATER_FILES = [
  ['Washing machine', ['Programmes', 'Cottons at 40 degrees takes two hours. The quick wash takes thirty minutes and suits a half load.'], ['Filter', 'Clean the filter every three months. It is behind the small flap at the bottom right. Put a tray under it first.'], ['Smells', 'Run an empty hot wash with soda crystals once a month, and leave the door open between washes.']],
  ['Passport renewal', ['Photos', 'The photo must be taken within the last month, against a plain light background, with no glasses.'], ['Cost', 'Renewing online costs less than by post. Allow ten weeks before you travel.'], ['Countersigning', 'A first adult passport needs someone who has known you for two years to confirm the photo.']],
  ['Sourdough notes', ['Starter', 'Feed the starter with equal weights of flour and water every day. It is ready when it doubles in six hours.'], ['Baking', 'Bake in a lidded pot at 230 degrees for 25 minutes, then take the lid off for 20 more.'], ['Troubleshooting', 'A dense loaf usually means the dough was under-proved. Give it longer in a warm place.']],
  ['Garden pond', ['Algae', 'Green water clears if you add barley straw in spring and shade a third of the surface with lilies.'], ['Frogs', 'Leave one shallow sloping side so frogs and hedgehogs can climb out.'], ['Winter', 'Float a ball on the pond so a hole stays open in the ice. Never smash the ice.']],
  ['Guitar practice', ['Tuning', 'The strings from thickest to thinnest are E, A, D, G, B and E. Tune up to the note, not down to it.'], ['Chords', 'Learn G, C, D and E minor first. Change between two of them for one minute a day.'], ['Sore fingers', 'Fingertips hurt for the first two weeks. Play little and often, and they harden.']],
  ['Camping checklist', ['Tent', 'Pitch the tent with its back to the wind and peg the corners first. Pack the mallet and a spare guy line.'], ['Cooking', 'One small gas canister lasts two people about three days. Keep it out of the sun.'], ['Rain', 'Dig nothing. Choose higher ground and keep the inner tent from touching the flysheet.']],
  ['Dog training', ['Recall', 'Call the dog once, in a happy voice, and reward it every time it comes back. Never call it to tell it off.'], ['Pulling', 'Stop walking the moment the lead goes tight, and set off again when it slackens.'], ['Barking', 'Reward quiet, not noise. Teach "speak" first, then "enough".']],
  ['Home insurance', ['Excess', 'The excess is £250 on each claim, and £1,000 for subsidence.'], ['Claims', 'Ring the made-up Tidewell helpline within 30 days and keep damaged items until they have been seen.'], ['Cover', 'Bikes are covered up to £600 each if they are locked to something fixed.']],
];

export const LATER = [
  ['how long is the quick wash', 'Washing machine', 'thirty minutes'],
  ['where is the washing machine filter', 'Washing machine', 'small flap'],
  ['washing machine smells bad', 'Washing machine', 'soda crystals'],
  ['can I wear glasses in my passport photo', 'Passport renewal', 'no glasses'],
  ['how long before travelling should I renew my passport', 'Passport renewal', 'ten weeks'],
  ['who can countersign a passport', 'Passport renewal', 'two years'],
  ['how often do I feed my sourdough starter', 'Sourdough notes', 'every day'],
  ['what oven temperature for sourdough', 'Sourdough notes', '230 degrees'],
  ['why is my loaf so dense', 'Sourdough notes', 'under-proved'],
  ['pond water has gone green', 'Garden pond', 'barley straw'],
  ['what should I do when the pond freezes over', 'Garden pond', 'ball'],
  ['helping frogs get out of the pond', 'Garden pond', 'sloping side'],
  ['what notes are guitar strings tuned to', 'Guitar practice', 'E, A, D, G'],
  ['which chords should a beginner learn first', 'Guitar practice', 'E minor'],
  ['my fingers hurt from playing guitar', 'Guitar practice', 'two weeks'],
  ['which way should the tent face', 'Camping checklist', 'back to the wind'],
  ['how long does a gas canister last', 'Camping checklist', 'three days'],
  ['camping in the rain', 'Camping checklist', 'higher ground'],
  ["my dog won't come back when called", 'Dog training', 'happy voice'],
  ['how to stop the dog pulling on the lead', 'Dog training', 'goes tight'],
  ['stop my dog barking', 'Dog training', 'Reward quiet'],
  ["what's the excess on my home insurance", 'Home insurance', '250'],
  ['how do I make an insurance claim', 'Home insurance', 'Tidewell'],
  ['is my bike insured', 'Home insurance', '600'],
];

export const LATER_UNRELATED = [
  'what is the tallest mountain in Africa', 'recommend a film for tonight', 'how do I ask for a pay rise', 'translate good morning into Italian',
  'what causes the northern lights', 'write a limerick about a goat', 'how many calories are in an avocado', 'explain how a rainbow forms',
  'what is the population of Canada', 'ideas for a ten year old boy who likes space', 'how does a bill become law', 'why do cats purr',
];
