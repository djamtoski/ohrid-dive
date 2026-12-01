import * as THREE from 'three';

// Every colour in the app lives here, once per look. "illustrated" is the inked,
// blue diver's painting. "realistic" takes its colours from photographs of the bay.

export const UI = {
  ink: '#0b2a45',
  mist: '#e6f4f7',
  coral: '#ff7a59',
  aqua: '#7fd6cf',
};

const illustrated = {
  realism: 0,
  /** how strongly thatch, plank, stone and ground textures are drawn */
  detail: 0.4,
  sky: { zenith: '#4a9fd4', horizon: '#c2e5f4', cloud: '#f4fbfd', sun: '#fff6e3' },
  light: { sun: '#fff4e2', sunPower: 2.0, sky: '#cfe8ff', ground: '#8fb6ae', fillPower: 1.7 },
  water: {
    shallow: '#7fd6cf', mid: '#146c8c', deep: '#08324f', foam: '#effcfd', caustic: '#bff6ea',
    // how fast each colour channel is lost per metre of water: red goes first
    absorb: [0.17, 0.05, 0.032] as [number, number, number],
    /** the colour of the lake body seen from above, from shallow to deep */
    shelf: '#7fd6cf', open: '#146c8c', abyss: '#0d4a6b',
  },
  ink: { color: '#0b2a45', strength: 0.82 },
  mountain: { forest: '#3d7688', rock: '#8fb0bd', haze: '#a6d0e0' },
  land: {
    deepBed: '#334f5e', rockBed: '#4d6b74', sand: '#b9c9ac', weedBed: '#7ea68c', pebble: '#c9d3c8',
    grass: '#7fb597', dryGrass: '#a5c4a6', hill: '#4f9486', cliff: '#a9bcc0', soil: '#9db4ac',
  },
  site: {
    thatch: '#7b929c', thatchDark: '#5f7886', hutWall: '#d7e6e6', timber: '#41606f', door: '#17405c',
    plank: '#a9bdbc', plankDark: '#7f9696', pile: '#566a70', stone: '#c4d3d4', stoneDark: '#97adb1',
    roofDark: '#2f5a72', paving: '#d5e2de', road: '#e0eae6', dirt: '#b4c5ba', cabinWall: '#dbe9ee',
    roofs: { red: '#3f7f93', rust: '#356d86', blue: '#4b8f9c', grey: '#7e9aa6', green: '#3f8b7a' },
    umbrella: '#ff7a59', reed: '#a8c39a', shoreRock: '#c3d1d2', gazebo: '#ff7a59',
  },
  nature: {
    conifer: ['#2b655f', '#336f66', '#2f6a68'],
    leaves: ['#3f8b7a', '#4f9486', '#5fa58f', '#37796f', '#6fb096'],
    scrub: ['#6f9b92', '#86ab9e', '#5f8c86'],
    trunk: '#4a5f63',
    weeds: ['#3d8f6f', '#57a878', '#2f7766', '#7bb583'],
    rocks: ['#617c84', '#536f7a', '#728b8e'],
    sponge: ['#4fbf8f', '#68cfa0'],
    amphora: '#c9a58c',
    fish: ['#cfe9ee', '#9fd0dc', '#e6d9b8'],
  },
  gear: { boat: '#e8f1f2', boatTrim: '#14557a', kayak: '#ff7a59', flag: '#ff7a59', flagStripe: '#ffffff' },
  town: {
    walls: ['#e8f1f2', '#dbe9ee', '#f2f6f4', '#d3e3e6'], roofs: ['#3f7f93', '#356d86', '#4b8f9c', '#2f6178'],
    church: '#d6e3e4', churchRoof: '#2f6178',
  },
  plane: { body: '#f2f7f8', trim: '#ff7a59', wing: '#e3eef0', floats: '#0b2a45' },
};

export type Look = typeof illustrated;

const realistic: Look = {
  realism: 1,
  detail: 1,
  sky: { zenith: '#0a5aa6', horizon: '#a9d3ea', cloud: '#f3f6f8', sun: '#fff1d6' },
  light: { sun: '#ffe9c4', sunPower: 2.9, sky: '#b4d2f4', ground: '#6d6a4e', fillPower: 1.15 },
  water: {
    shallow: '#2fa79a', mid: '#0b6675', deep: '#052c4a', foam: '#e8f2ee', caustic: '#cdf3dc',
    absorb: [0.22, 0.064, 0.047],
    shelf: '#0fa097', open: '#056a80', abyss: '#023256',
  },
  ink: { color: '#1c2420', strength: 0 },
  mountain: { forest: '#3d5a3c', rock: '#8c9486', haze: '#9dbdd4' },
  land: {
    deepBed: '#1f3a40', rockBed: '#4a5a4c', sand: '#a89f72', weedBed: '#3f5b36', pebble: '#b8b19a',
    grass: '#6f7c3a', dryGrass: '#a39562', hill: '#4a5f2e', cliff: '#aaa596', soil: '#8a7458',
  },
  site: {
    thatch: '#a3957b', thatchDark: '#776a54', hutWall: '#d9bb82', timber: '#5a4430', door: '#2b2016',
    plank: '#bdb19c', plankDark: '#82745f', pile: '#5a4c3c', stone: '#b9b3a4', stoneDark: '#8b867a',
    roofDark: '#3f4247', paving: '#bdb6a6', road: '#b9b2a3', dirt: '#8d7a62', cabinWall: '#cfc4ac',
    roofs: { red: '#9c3f36', rust: '#7d4a3a', blue: '#6d8496', grey: '#8f9294', green: '#3d7f68' },
    umbrella: '#25a9c4', reed: '#b59a55', shoreRock: '#a9a597', gazebo: '#9c3f36',
  },
  nature: {
    conifer: ['#26421f', '#2f4d24', '#1f391d'],
    leaves: ['#4c6b24', '#5d7c2a', '#3f5c1f', '#6f8a32', '#48651f'],
    scrub: ['#6d6a4c', '#7b7a52', '#58603a', '#877d62'],
    trunk: '#54432f',
    weeds: ['#4d6b26', '#6a8230', '#3a5220', '#7d8c3c'],
    rocks: ['#6e6a58', '#5c5a49', '#837d68'],
    sponge: ['#4f8f3c', '#68a24a'],
    amphora: '#9c6a45',
    fish: ['#a9b4a8', '#7e8c7c', '#b7a57c'],
  },
  gear: { boat: '#e9e6dc', boatTrim: '#1d5f8a', kayak: '#d8502e', flag: '#d9352a', flagStripe: '#ffffff' },
  town: {
    walls: ['#ece6d8', '#e4dccb', '#f1ece2', '#ddd2bd', '#e9e2d3'], roofs: ['#a5523b', '#b5613f', '#94482f', '#9d5a44'],
    church: '#c4ad8c', churchRoof: '#a24f36',
  },
  plane: { body: '#f4f4f0', trim: '#c8302a', wing: '#e8e8e2', floats: '#2c3338' },
};

export const LOOKS = { illustrated, realistic };
export type LookName = keyof typeof LOOKS;
export const isLookName = (s: string | null): s is LookName => s === 'illustrated' || s === 'realistic';

/** the diver, the same in both looks */
export const DIVER = {
  suit: '#12385e', suitTrim: '#1d6f8f', skin: '#c99673', gear: '#ff7a59', tank: '#d7e4e8', glass: '#8fe0e8', boot: '#0b2237',
};

/** the same sun for both looks, so shadows stay put when switching (afternoon, from the south-west) */
export const SUN_DIRECTION: [number, number, number] = [-0.55, 0.62, 0.45];

export type TimeName = 'day' | 'sunset' | 'night';
export const TIME_NAMES: TimeName[] = ['day', 'sunset', 'night'];
export const isTimeName = (s: string | null): s is TimeName => s === 'day' || s === 'sunset' || s === 'night';

/** where the light comes from at each time: the sun, then the moon */
export const SUN_AT: Record<TimeName, [number, number, number]> = {
  day: SUN_DIRECTION,
  sunset: [-0.86, 0.17, 0.42],
  night: [0.38, 0.56, -0.52],
};

const mixHex = (a: string, b: string, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
const dim = (a: string, f: number, tint = '#ffffff') => '#' + new THREE.Color(a).multiply(new THREE.Color(tint)).multiplyScalar(f).getHexString();

/** a look as it appears at a given time of day */
export function atTime(look: Look, time: TimeName): Look {
  if (time === 'day') return look;
  const k = structuredClone(look);
  const sunset = time === 'sunset';
  const W = look.water;
  if (sunset) {
    k.sky = { zenith: mixHex(look.sky.zenith, '#34558c', 0.6), horizon: mixHex(look.sky.horizon, '#f6ad7d', 0.78), cloud: mixHex(look.sky.cloud, '#f7bc98', 0.72), sun: '#ffad66' };
    k.light = { sun: '#ffb27a', sunPower: look.light.sunPower * 0.9, sky: mixHex(look.light.sky, '#c7a2c4', 0.6), ground: look.light.ground, fillPower: look.light.fillPower * 0.72 };
    k.mountain = { forest: dim(look.mountain.forest, 0.8, '#ffd9c2'), rock: mixHex(look.mountain.rock, '#e0a383', 0.45), haze: mixHex(look.mountain.haze, '#e8ae92', 0.6) };
    for (const key of ['shallow', 'mid', 'deep', 'shelf', 'open', 'abyss'] as const) k.water[key] = dim(W[key], 0.82, '#ffe6d6');
    k.water.foam = mixHex(W.foam, '#ffd8bf', 0.4);
  } else {
    k.sky = { zenith: '#050b1e', horizon: '#1b2a48', cloud: '#26324d', sun: '#dfe7ff' };
    k.light = { sun: '#9db2ff', sunPower: look.light.sunPower * 0.2, sky: '#3a4f82', ground: '#1a2030', fillPower: look.light.fillPower * 0.4 };
    k.mountain = { forest: dim(look.mountain.forest, 0.22), rock: dim(look.mountain.rock, 0.25), haze: '#17213a' };
    for (const key of ['shallow', 'mid', 'deep', 'shelf', 'open', 'abyss'] as const) k.water[key] = dim(W[key], 0.24, '#c8d6ff');
    k.water.foam = dim(W.foam, 0.42);
    k.water.caustic = dim(W.caustic, 0.25);
  }
  return k;
}

export function applyCssTheme(root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(UI)) root.style.setProperty(`--${name}`, value);
}
