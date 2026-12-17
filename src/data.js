// Game data: species, hunts, shop. Numbers are starting values, tuned in play.

export const SPECIES = {
  doe:      { name: 'Spotted Deer', model: 'doe', value: 100, height: 1.2, heavy: false, rare: false, walk: 1.2, run: 9,
              clips: { idle: /Stand_Idle_02/, breathe: /Stand_Breathing_01/, graze: /Stand_Eating_01/, walk: /^Walk$/, trot: /^Trot$/, run: /^Run$/, hit: /Hit_Stand_L01/ } },
  stag:     { name: 'Sambar Stag', model: 'stag', value: 250, height: 1.75, heavy: false, rare: false, walk: 1.3, run: 9,
              clips: { idle: /Stand_Breathing_01/, breathe: /Stand_Breathing_01/, graze: /Stand_Eating_01/, walk: /^Walk$/, trot: /^Trot$/, run: /^Run$/, hit: /Hit_Stand_L01/ } },
  boar:     { name: 'Wild Boar', model: 'boar', value: 150, height: 0.85, heavy: false, rare: false, walk: 1.1, run: 6.5,
              clips: { idle: /Boar_Idle/, breathe: /Boar_Breathing/, graze: /Boar_Idle/, walk: /WalkFast/, run: /WalkFast/ }, walkScale: 0.65, runScale: 1.7 },
  buffalo:  { name: 'Water Buffalo', model: 'buffalo', value: 500, height: 1.6, heavy: true, rare: false, walk: 1.0, run: 6,
              clips: { idle: /Buffalo_Idle/, breathe: /Buffalo_Idle/, graze: /Buffalo_Idle/, walk: /WalkFast/, run: /WalkFast/ }, walkScale: 0.7, runScale: 1.6 },
  croc:     { name: 'Mugger Crocodile', model: 'croc', value: 600, height: 0.55, heavy: false, rare: false, walk: 0.6, run: 3.5, small: true,
              clips: { idle: /Alligator_Idle/, breathe: /Alligator_Idle/, graze: /Alligator_Idle/, walk: /Trot_F/, run: /Trot_F/ }, walkScale: 0.6, runScale: 1.5 },
  panther:  { name: 'Black Panther', model: 'tiger', coat: 'black', value: 2000, height: 0.78, heavy: false, rare: true, walk: 1.3, run: 10,
              clips: { idle: /Idle/, breathe: /Idle/, graze: /Idle/, walk: /Walk/, trot: /Trot/, run: /Gallop/, roar: /Roar/ } },
  tiger:    { name: 'Bengal Tiger', model: 'tiger', value: 3000, height: 1.05, heavy: true, rare: true, walk: 1.2, run: 10,
              clips: { idle: /Idle/, breathe: /Idle/, graze: /Idle/, walk: /Walk/, trot: /Trot/, run: /Gallop/, roar: /Roar/ } },
  white:    { name: 'White Tiger', model: 'tiger', coat: 'white', value: 10000, height: 1.1, heavy: true, rare: true, legend: true, walk: 1.1, run: 10,
              clips: { idle: /Idle/, breathe: /Idle/, graze: /Idle/, walk: /Walk/, trot: /Trot/, run: /Gallop/, roar: /Roar/ } },
  elephant: { name: 'Elephant (protected)', model: 'elephant', value: -1000, height: 3.1, heavy: true, protected: true, walk: 1.1, run: 4,
              clips: { idle: /Idle/, breathe: /Idle/, graze: /Eating/, walk: /Walk/, run: /Run/ } },
};

// Habitat zones of the current map (x, z in metres from the hide, which looks towards +z). Filled by setMap from maps.js.
export const ZONES = {};

// Each hunt is played on its own map (index into MAPS). Each spawn: [species, zone, count, options].
// Rare animals get a delay (seconds) and walk a trail across; 'cross' herds walk across the valley at depth z.
export const HUNTS = [
  { id: 'dawn', map: 0, name: 'Dawn at the Waterhole', time: 'Dawn · mist on the water', preset: 'dawn', target: 400, duration: 300, ammo: 8, wind: [1.5, 0.6],
    intro: 'They say the tiger of Tiger Ridge drinks here at first light. Listen for the alarm calls.',
    objectives: [{ id: 'vitals', text: 'Make 2 vital shots', n: 2 }, { id: 'nomiss', text: 'Finish without a miss' }],
    spawns: [['doe', 'nearClearing', 4], ['stag', 'nearClearing', 1], ['boar', 'riverWest', 3], ['doe', 'riverEast', 3], ['stag', 'farMeadow', 1], ['boar', 'tallGrass', 2],
      ['tiger', 'farMeadow', 1, { delay: 60, trail: ['farMeadow', 'riverEast', 'tallGrass'] }]] }, // the tiger of Tiger Ridge comes down to drink
  { id: 'noon', map: 1, name: 'Noon on the Plains', time: 'Noon · hot, clear, heat haze', preset: 'noon', target: 1200, duration: 300, ammo: 8, wind: [2.5, 1.2],
    intro: 'Open plains, long shots. Mind the drop past 200 metres.',
    objectives: [{ id: 'kill:buffalo', text: 'Take a buffalo' }, { id: 'long', text: 'Hit a shot over 200 m', d: 200 }],
    spawns: [['buffalo', 'tallBelt', 3], ['doe', 'farPlain', 4], ['doe', 'herdFlat', 3], ['boar', 'nearRise', 2], ['boar', 'nullahWest', 2], ['stag', 'treeLine', 1], ['stag', 'farPlain', 1], ['elephant', 'farPlain', 2, { path: 'cross', z: 205 }]] },
  { id: 'dusk', map: 2, name: 'Dusk in the Gorge', time: 'Dusk · long shadows, gusty wind', preset: 'dusk', target: 2500, duration: 330, ammo: 8, wind: [4, 2.5],
    intro: 'A black panther hunts the gorge at dusk. Watch the woods on the left.',
    objectives: [{ id: 'kill:panther', text: 'Take the black panther' }, { id: 'vitals', text: 'Make 3 vital shots', n: 3 }],
    spawns: [['panther', 'westWoods', 1, { delay: 35, trail: ['westWoods', 'gorgeFloor', 'eastScree'] }], ['boar', 'rimBelow', 3], ['doe', 'poolSide', 4], ['stag', 'farGorge', 2], ['buffalo', 'gorgeFloor', 2]] },
  { id: 'monsoon', map: 3, name: 'Monsoon in the Marsh', time: 'Monsoon · heavy rain, thunder', preset: 'monsoon', target: 3000, duration: 330, ammo: 8, wind: [3, 2], rain: true,
    intro: 'Buffalo in the flood, crocodiles in the shallows. Elephants cross beyond the lake.',
    objectives: [{ id: 'oneshot:buffalo', text: 'Drop a buffalo with one shot' }, { id: 'noelephant', text: 'Never hit an elephant' }],
    spawns: [['buffalo', 'eastShore', 3], ['buffalo', 'southShore', 2], ['croc', 'westShore', 2], ['croc', 'farShore', 1], ['doe', 'nearMeadow', 3], ['boar', 'palmEdge', 2], ['elephant', 'farShore', 3, { path: 'cross', z: 268 }], ['tiger', 'palmEdge', 1, { delay: 50, trail: ['palmEdge', 'westShore', 'nearMeadow'] }]] },
  { id: 'night', map: 4, name: 'Night in Bamboo Hollow', time: 'Night · moonlight, thermal scope', preset: 'night', target: 4000, duration: 360, ammo: 8, wind: [1.5, 0.8], thermal: true, final: true,
    intro: 'The last hunt. A tiger walks the hollow tonight. Thermal scope: T.',
    objectives: [{ id: 'kill:tiger', text: 'Take the tiger' }, { id: 'ammoleft', text: 'Finish with ammo left' }],
    spawns: [['tiger', 'bambooEdge', 1, { delay: 25, trail: ['bambooEdge', 'farGlade', 'eastGlade'] }], ['white', 'shrineYard', 1, { delay: 190, trail: ['shrineYard', 'farGlade', 'poolBank'], slow: true }],
      ['boar', 'nearGlade', 4], ['boar', 'poolBank', 3], ['doe', 'eastGlade', 4], ['stag', 'farGlade', 2]] },
];

export const SHOP = [
  { id: 'scope8', name: '8x Scope', price: 300, text: 'Zoom up to 8x (you start with 4x).' },
  { id: 'scope12', name: '12x Scope', price: 1200, text: 'Zoom up to 12x with finer range marks.', needs: 'scope8' },
  { id: 'stock', name: 'Steady Stock', price: 500, text: 'Sway reduced by 40%.' },
  { id: 'suppressor', name: 'Suppressor', price: 800, text: 'Scare radius 150 m → 60 m. Quieter shot.' },
  { id: 'rangefinder', name: 'Rangefinder', price: 400, text: 'Exact range on tags, drop marks in the scope.' },
  { id: 'windreader', name: 'Wind Reader', price: 600, text: 'Exact wind speed and direction in the scope.' },
  { id: 'heavy', name: 'Heavy Rifle .375', price: 2000, text: 'One-shot drops on buffalo and tigers. A bit more sway.' },
  { id: 'thermal', name: 'Thermal Scope', price: 1500, text: 'White-hot thermal view in any hunt (free at night).' },
];

// The gear fitted to the rifle: owned and not taken off at the outfitter (equipped[id] === false), one scope at a time (the 12x over the 8x).
export function gearOf(save) {
  const o = save.owned || {}, e = save.equipped || {}, g = {}; for (const it of SHOP) g[it.id] = !!o[it.id] && e[it.id] !== false;
  if (g.scope12) g.scope8 = false; return g;
}

export const RANKS = [[0, 'Tracker'], [8, 'Marksman'], [13, 'Ghost']]; // of 15 stars
