// Ground and lake bed. x runs east, z south, y is height with the water surface at 0.
// heightAt is the truth for every mesh, for placing things and for keeping people and
// craft out of the ground. Three levels of detail:
//   - the Bay of Bones (the square of +-340 m round the origin), shaped by hand over elevation data;
//   - two 5 m patches, Ohrid's old town with Kaneo, and St. Naum;
//   - a coarse grid (113 m) for the rest of the lake and its hills.
// Each finer square blends into the coarse grid over its last 80 m, and every square
// sits exactly on coarse grid lines, so their edges meet without gaps.
// Lake depths are estimated from the distance to the shore, not surveyed.
import * as THREE from 'three';
import bay from './data/bay.json';
import lake from './data/lake.json';
import { fbm } from './noise.ts';
import { surfaceMaterial, SURFACE } from './kit.ts';
import { at, DROP_LINE, distanceToLine, FORT, inside, LAND, type XZ } from './site.ts';
import type { Look } from './theme.ts';

export const WORLD_HALF = 340;

function decode(base64: string): Int16Array {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new Int16Array(bytes.buffer);
}

const FAR = { ...lake.far, h: decode(lake.far.heights) };
/** the edges of the coarse grid: the limit of the world */
export const BOUNDS = {
  minX: FAR.x0, maxX: FAR.x0 + (FAR.nx - 1) * FAR.step,
  minZ: FAR.z0, maxZ: FAR.z0 + (FAR.nz - 1) * FAR.step,
};

export interface Patch { id: string; cx: number; cz: number; half: number; step: number; n: number; h: Int16Array }
export const PATCHES: Patch[] = lake.patches.map((p) => ({ ...p, h: decode(p.heights) }));
export const patchById = (id: string) => PATCHES.find((p) => p.id === id) as Patch;

function grid(h: Int16Array, nx: number, nz: number, gx: number, gz: number): number {
  gx = Math.min(nx - 1.0001, Math.max(0, gx));
  gz = Math.min(nz - 1.0001, Math.max(0, gz));
  const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const k = j * nx + i;
  const top = h[k] * (1 - fx) + h[k + 1] * fx;
  const bottom = h[k + nx] * (1 - fx) + h[k + nx + 1] * fx;
  return (top * (1 - fz) + bottom * fz) / 10;
}

/** the coarse lake-wide height */
export function farHeight(x: number, z: number): number {
  return grid(FAR.h, FAR.nx, FAR.nz, (x - FAR.x0) / FAR.step, (z - FAR.z0) / FAR.step);
}

function patchHeight(p: Patch, x: number, z: number): number {
  return grid(p.h, p.n, p.n, (x - p.cx + p.half) / p.step, (z - p.cz + p.half) / p.step);
}

/** the detail square containing a point, if any */
export function squareAt(x: number, z: number): Patch | 'bay' | null {
  if (Math.abs(x) < WORLD_HALF && Math.abs(z) < WORLD_HALF) return 'bay';
  for (const p of PATCHES) if (Math.abs(x - p.cx) < p.half && Math.abs(z - p.cz) < p.half) return p;
  return null;
}

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** metres to the waterline: positive on land, negative on the water */
export function shoreDistance(x: number, z: number): number {
  const d = distanceToLine([x, z], LAND, true);
  return inside([x, z], LAND) ? d : -d;
}

const SHELF_SIDE: XZ[] = [...DROP_LINE, at(3600, -900), at(3600, 3200), at(-1200, 3200)];

/** metres above the lake from the elevation tiles, smoothed between samples */
function surveyed(x: number, z: number): number {
  const { half, step, count, heights } = bay.ground;
  const gx = Math.min(count - 1.001, Math.max(0, (x + half) / step));
  const gz = Math.min(count - 1.001, Math.max(0, (z + half) / step));
  const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const row = (r: number) => heights[r * count + i] * (1 - fx) + heights[r * count + i + 1] * fx;
  return row(j) * (1 - fz) + row(j + 1) * fz;
}

export const FORT_CENTRE: XZ = [
  FORT.reduce((s, p) => s + p[0], 0) / FORT.length,
  FORT.reduce((s, p) => s + p[1], 0) / FORT.length,
];

export function heightAt(x: number, z: number): number {
  const square = squareAt(x, z);
  if (!square) return farHeight(x, z);
  const [cx, cz, local] = square === 'bay' ? [0, 0, bayHeight(x, z)] : [square.cx, square.cz, patchHeight(square, x, z)];
  const t = smooth(250, 330, Math.max(Math.abs(x - cx), Math.abs(z - cz)));
  return t > 0 ? local + (farHeight(x, z) - local) * t : local;
}

function bayHeight(x: number, z: number): number {
  const d = shoreDistance(x, z);
  if (d >= 0) {
    // a low stone edge and a nearly level museum terrace, then the surveyed hills
    const terrace = 0.85 * smooth(0, 1.2, d) + Math.min(d, 38) * 0.055;
    const hills = Math.max(terrace, surveyed(x, z) + Math.min(d, 20) * 0.05);
    const y = terrace + (hills - terrace) * smooth(14, 52, d);
    return y + fbm(x * 0.05, z * 0.05) * 1.1 * smooth(22, 60, d);
  }
  const out = -d;
  // shallow shelf: about 3 to 5 m under the pile village
  const shelf = 4.4 * smooth(0, 34, out);
  const toDrop = distanceToLine([x, z], DROP_LINE);
  const beyond = inside([x, z], SHELF_SIDE) ? -toDrop : toDrop;
  const deep = 28 * smooth(-8, 55, beyond) * smooth(4, 30, out);
  const rough = fbm(x * 0.07, z * 0.07) * (0.25 + 2.2 * smooth(0, 30, beyond));
  return -(shelf + deep) + rough * smooth(1, 9, out);
}

/** a grid that is finer around the museum than at the edges */
const spread = (t: number) => WORLD_HALF * (0.42 * t + 0.58 * t * t * t);

export function createTerrainShape(): THREE.BufferGeometry {
  const segments = 440;
  const g = new THREE.PlaneGeometry(2, 2, segments, segments);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = spread(pos.getX(i)), z = spread(pos.getZ(i));
    pos.setXYZ(i, x, heightAt(x, z), z);
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  g.setAttribute('aSurface', new THREE.BufferAttribute(new Float32Array(pos.count).fill(SURFACE.ground), 1));
  return g;
}

export function createTerrain(shape: THREE.BufferGeometry, look: Look): THREE.Mesh {
  const geometry = shape.clone();
  const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const colours = new Float32Array(pos.count * 3);
  const c = new THREE.Color(), other = new THREE.Color();
  const L = look.land;
  const blend = (hex: string, t: number) => { if (t > 0) c.lerp(other.set(hex), t); };
  const point = at(1100, 200), gradishte = FORT_CENTRE;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const patch = fbm(x * 0.085, z * 0.085, 3), fine = fbm(x * 0.28 + 9, z * 0.28, 2);
    if (y < 0) {
      c.set(L.deepBed);
      blend(L.rockBed, smooth(-22, -9, y));
      blend(L.sand, smooth(-8, -2.5, y + patch * 2));
      // weed meadows show as dark patches through the clear water
      blend(L.weedBed, smooth(0.08, 0.34, fbm(x * 0.05 + 4, z * 0.05, 4) + fine * 0.18) * smooth(-0.8, -2.2, y));
      blend(L.pebble, smooth(-0.9, -0.15, y));
    } else {
      c.set(L.pebble);
      blend(L.grass, smooth(0.5, 1.2, y + patch * 0.3));
      const dryHill = Math.max(
        1 - smooth(18, 62, Math.hypot(x - point[0] - 35, z - point[1] + 15)),
        1 - smooth(25, 85, Math.hypot(x - gradishte[0], z - gradishte[1])),
      );
      blend(L.dryGrass, Math.max(dryHill * 0.85, smooth(0.05, 0.45, patch) * 0.8));
      blend(L.soil, smooth(0.22, 0.55, fine) * 0.55);
      blend(L.hill, smooth(14, 32, y + patch * 6) * (1 - dryHill * 0.7));
    }
    const steep = smooth(0.2, 0.45, 1 - normal.getY(i));
    blend(y < -3 ? L.rockBed : L.cliff, steep * 0.85);
    c.toArray(colours, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const mesh = new THREE.Mesh(geometry, surfaceMaterial(look, { side: THREE.FrontSide, flatShading: false }));
  mesh.receiveShadow = true;
  return mesh;
}
