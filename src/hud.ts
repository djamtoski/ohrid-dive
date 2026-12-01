// The dive computer. With a diver it reports the diver; with the free camera, the camera.
import type { Activity } from './diver.ts';

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export interface Reading {
  /** height of the diver's head, or of the free camera, above the lake (negative under water) */
  y: number;
  cameraY: number;
  degrees: number;
  /** absent when no diver is being steered */
  activity?: Activity | 'Kayaking' | 'Boating' | 'Flying' | 'Taxiing';
  /** metres above the lake, given while in the plane */
  altitude?: number;
  /** metres per second, given while aboard a craft */
  speed?: number;
}

export function createHud() {
  const el = (id: string) => document.getElementById(id) as HTMLElement;
  const mode = el('mode'), label = el('main-label'), value = el('main-value');
  const unit = el('main-unit');
  const heading = el('heading'), time = el('dive-time'), max = el('max-depth'), row2 = el('row2-label');
  let seconds = 0, deepest = 0, since = 1;

  const set = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text; };

  return function update(dt: number, { y, cameraY, degrees, activity, speed, altitude }: Reading): void {
    const diving = activity ? activity === 'Diving' : y < -0.35;
    if (diving) {
      seconds += dt;
      deepest = Math.max(deepest, -y);
    }
    document.body.classList.toggle('underwater', cameraY < 0);
    since += dt;
    if (since < 0.1) return;
    since = 0;
    const above = activity ? activity === 'Walking' : y > 3;
    set(mode, activity ?? (diving ? 'Diving' : above ? 'In the air' : 'At the surface'));
    const aboard = speed !== undefined;
    set(label, aboard ? 'Speed' : above ? 'Height' : 'Depth');
    set(value, (aboard ? Math.abs(speed) * 3.6 : above ? Math.max(0, y) : Math.max(0, -y)).toFixed(1));
    set(unit, aboard ? 'km/h' : 'm');
    set(heading, `${CARDINALS[Math.round(degrees / 45) % 8]} ${Math.round(degrees) % 360}°`);
    set(row2, altitude !== undefined ? 'Height' : 'Dive time');
    set(time, altitude !== undefined ? `${Math.round(altitude)} m` : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`);
    set(max, `${deepest.toFixed(1)} m`);
  };
}
