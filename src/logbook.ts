// The diver's logbook: places, wildlife and moments found while exploring.
// Entries are noted when you reach them and kept in the browser between visits.
import { LANDMARKS } from './lake.ts';
import { at, type XZ } from './site.ts';
import { FORT_CENTRE, farHeight } from './terrain.ts';
import type { TimeName } from './theme.ts';

export interface LogState {
  /** where the person is: the diver, the craft or the free camera */
  x: number; y: number; z: number;
  mode: 'free' | 'dive' | 'kayak' | 'boat' | 'plane';
  /** the plane has just landed on the water */
  landed: boolean;
  time: TimeName;
}

interface Entry {
  id: string;
  title: string;
  note: string;
  hint: string;
  found: (s: LogState) => boolean;
}

const near = (s: LogState, [x, z]: XZ, r: number) => Math.hypot(s.x - x, s.z - z) < r;
const place = (name: string): XZ => LANDMARKS.town(name) ?? [1e9, 1e9];

const ENTRIES: Entry[] = [
  {
    id: 'village', title: 'The pile village',
    note: 'A reconstruction, built in 2007 and 2008, of a Late Bronze and Early Iron Age village that stood on piles over the bay.',
    hint: 'Walk out over the water at the Bay of Bones.',
    found: (s) => s.mode !== 'free' && near(s, at(720, 560), 35) && s.y > 0.5,
  },
  {
    id: 'piles', title: 'Old piles',
    note: 'Divers have recorded about 6,000 wooden piles 3 to 5 m down here, once holding up a shared platform.',
    hint: 'Look under the platform, from below the water.',
    found: (s) => s.y < -1 && near(s, at(700, 600), 45),
  },
  {
    id: 'jars', title: 'Clay jars on the bed',
    note: 'Pottery, stone tools and many animal bones were found here; the bones gave the bay its name.',
    hint: 'Search the bed just west of the platform.',
    found: (s) => s.y < -1.5 && (near(s, at(487, 670), 8) || near(s, at(614, 763), 8)),
  },
  {
    id: 'trout', title: 'Ohrid trout',
    note: 'A trout found only in Lake Ohrid. These are drawn for the scene, not counted.',
    hint: 'Swim among the bigger fish off the diver-down flag.',
    found: (s) => s.y < -0.8 && near(s, at(585, 722), 9),
  },
  {
    id: 'sponge', title: 'Round sponges',
    note: 'Lake Ohrid has its own round sponge, Ochridaspongia rotunda, found nowhere else. Here they are placed for the picture.',
    hint: 'Dive past the drop-off, deeper than 10 m.',
    found: (s) => s.y < -10 && near(s, at(292, 292), 22),
  },
  {
    id: 'deep', title: 'Over the drop-off',
    note: 'The shelf under the village is shallow; beyond it the bed falls away into the dark.',
    hint: 'Go deeper than 12 m.',
    found: (s) => s.y < -12,
  },
  {
    id: 'fort', title: 'The Roman fort',
    note: 'A restored Roman fort on the Gradište hill above the bay.',
    hint: 'Climb the hill above the museum.',
    found: (s) => s.mode !== 'plane' && near(s, FORT_CENTRE, 45),
  },
  {
    id: 'kaneo', title: 'St. John at Kaneo',
    note: 'The small church on the cliff above Kaneo, one of the best-known views of the lake.',
    hint: 'Head north along the east shore to Ohrid.',
    found: (s) => near(s, LANDMARKS.kaneo, 110),
  },
  {
    id: 'fortress', title: "Samuel's Fortress",
    note: "The walls on the hill above Ohrid's old town.",
    hint: 'Above the old town of Ohrid.',
    found: (s) => near(s, LANDMARKS.fortress, 120),
  },
  {
    id: 'sophia', title: 'St. Sophia',
    note: "One of Ohrid's oldest churches, in the lower part of the old town.",
    hint: "Walk through Ohrid's old town.",
    found: (s) => s.mode !== 'plane' && near(s, LANDMARKS.sophia, 45),
  },
  {
    id: 'naum', title: 'St. Naum',
    note: 'The monastery at the south end of the lake, founded by St. Naum around 900. Its church is dedicated to the Holy Archangels.',
    hint: 'Travel to the south end of the lake.',
    found: (s) => near(s, LANDMARKS.naum, 120),
  },
  {
    id: 'springs', title: 'The springs by St. Naum',
    note: 'Springs feed the lake near the monastery; much of their water is said to come underground from Lake Prespa.',
    hint: 'Take a boat or kayak near St. Naum.',
    found: (s) => (s.mode === 'boat' || s.mode === 'kayak' || s.mode === 'dive') && near(s, LANDMARKS.naum, 340),
  },
  {
    id: 'ohrid', title: 'Ohrid from the air',
    note: 'The town climbs the hill along the north-east shore.',
    hint: 'Fly over the town of Ohrid.',
    found: (s) => s.y > 120 && near(s, place('Ohrid'), 2200),
  },
  {
    id: 'struga', title: 'Struga',
    note: 'The town at the north end of the lake, where the Black Drin leaves it.',
    hint: 'Visit the north end of the lake.',
    found: (s) => near(s, place('Struga'), 2200),
  },
  {
    id: 'pogradec', title: 'Pogradec',
    note: 'The town on the Albanian shore at the south-west end of the lake.',
    hint: 'Cross to the south-west shore.',
    found: (s) => near(s, place('Pogradec'), 2500),
  },
  {
    id: 'galicica', title: 'Above Galičica',
    note: 'The mountain between Lake Ohrid and Lake Prespa, east of the bay.',
    hint: 'Fly high over the mountains to the east.',
    found: (s) => s.y > 950 && s.x > 1500,
  },
  {
    id: 'middle', title: 'The open lake',
    note: 'Lake Ohrid is about 288 m deep at its deepest. The depths here are estimated for the picture, not measured.',
    hint: 'Head far out from every shore.',
    found: (s) => s.y > -2 && farHeight(s.x, s.z) < -250,
  },
  {
    id: 'landing', title: 'Floatplane pilot',
    note: 'You landed the floatplane on the lake.',
    hint: 'Take off in the plane, then come down gently on the water.',
    found: (s) => s.landed,
  },
  {
    id: 'sunset', title: 'Sunset on the water',
    note: 'The light turns the lake gold and pink.',
    hint: 'Be out in a boat or kayak at sunset.',
    found: (s) => s.time === 'sunset' && (s.mode === 'boat' || s.mode === 'kayak'),
  },
  {
    id: 'night', title: 'Night dive',
    note: 'Only your torch lights the water.',
    hint: 'Dive at night.',
    found: (s) => s.time === 'night' && s.y < -1.5 && s.mode === 'dive',
  },
];

const KEY = 'ohrid-logbook';

export function createLogbook(onFound: (title: string) => void) {
  let found = new Set<string>();
  try { found = new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { /* storage may be blocked */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...found])); } catch { /* storage may be blocked */ } };

  const dialog = document.getElementById('logbook') as HTMLDialogElement;
  const list = document.getElementById('log-list') as HTMLElement;
  const count = document.getElementById('log-count') as HTMLElement;

  function render(): void {
    count.textContent = `${found.size}/${ENTRIES.length}`;
    list.replaceChildren(...ENTRIES.map((e) => {
      const item = document.createElement('li');
      const done = found.has(e.id);
      item.className = done ? 'found' : '';
      const title = document.createElement('strong');
      title.textContent = done ? e.title : 'Not found yet';
      const text = document.createElement('span');
      text.textContent = done ? e.note : e.hint;
      item.append(title, text);
      return item;
    }));
  }
  render();

  let since = 0;
  return {
    get total() { return ENTRIES.length; },
    get count() { return found.size; },
    open(): void { document.exitPointerLock?.(); render(); dialog.showModal(); },
    check(dt: number, s: LogState): void {
      since += dt;
      if (since < 0.25 && !s.landed) return;
      since = 0;
      for (const e of ENTRIES) {
        if (found.has(e.id) || !e.found(s)) continue;
        found.add(e.id);
        save();
        render();
        onFound(e.title);
      }
    },
  };
}
