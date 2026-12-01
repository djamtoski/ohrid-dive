// Everything beyond the Bay of Bones: the lake-wide ground, the two detailed areas
// (Ohrid's old town with Kaneo, and St. Naum) with their buildings from OpenStreetMap,
// and simple houses for each town and village. Built once per look, like world.ts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import lake from './data/lake.json';
import { Builder, SURFACE, surfaceMaterial, triangles, type Vec } from './kit.ts';
import { fbm, seeded } from './noise.ts';
import { inside, type XZ } from './site.ts';
import { Solids } from './solids.ts';
import { BOUNDS, farHeight, heightAt, patchById, PATCHES, smooth, squareAt, WORLD_HALF, type Patch } from './terrain.ts';
import type { Look } from './theme.ts';

type Building = { patch: string; ring: XZ[]; kind: string; name?: string; levels?: number };
const BUILDINGS = lake.buildings as Building[];
const WALLS = lake.walls as { patch: string; line: XZ[]; kind: string; closed: boolean }[];
export const PLACES = lake.places as { name: string; kind: string; x: number; z: number }[];

const centre = (ring: XZ[]): XZ => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
const named = (patch: string, test: RegExp) => {
  const b = BUILDINGS.find((x) => x.patch === patch && x.name && test.test(x.name));
  return b ? centre(b.ring) : (() => { const p = patchById(patch); return [p.cx, p.cz] as XZ; })();
};
const fortress = WALLS.find((w) => w.closed);

/** places the logbook and the viewpoints point at */
export const LANDMARKS = {
  kaneo: named('ohrid', /Kaneo/i),
  sophia: named('ohrid', /Sophia/i),
  plaosnik: named('ohrid', /Clement/i),
  fortress: fortress ? centre(fortress.line) : named('ohrid', /Kaneo/i),
  naum: named('naum', /Archangel/i),
  town: (name: string): XZ | null => {
    const p = PLACES.find((q) => q.name === name);
    return p ? [p.x, p.z] : null;
  },
};

/** the colour of open ground: lake bed, fields, forest, bare tops and cliffs */
function groundColour(c: THREE.Color, other: THREE.Color, x: number, y: number, z: number, up: number, look: Look): void {
  const L = look.land;
  const blend = (hex: string, t: number) => { if (t > 0) c.lerp(other.set(hex), Math.min(1, t)); };
  const patch = fbm(x * 0.0021, z * 0.0021, 4), fine = fbm(x * 0.02 + 7, z * 0.02, 3);
  if (y < 0) {
    c.set(L.deepBed);
    blend(L.rockBed, smooth(-30, -10, y));
    blend(L.sand, smooth(-9, -2.5, y + patch * 3));
    blend(L.weedBed, smooth(0.1, 0.4, fine) * smooth(-0.8, -3, y) * (1 - smooth(-12, -6, -y)));
    blend(L.pebble, smooth(-0.9, -0.15, y));
  } else {
    c.set(L.pebble);
    blend(L.grass, smooth(0.4, 1.4, y));
    // fields and meadows on the flat land, forest on the slopes, bare grass high up
    blend(L.dryGrass, smooth(0.0, 0.5, patch) * (1 - smooth(60, 160, y)));
    blend(L.soil, smooth(0.25, 0.6, fine) * 0.45 * (1 - smooth(40, 200, y)));
    const forest = smooth(0.94, 0.78, up) * (1 - smooth(1000, 1250, y)) + smooth(80, 260, y) * smooth(-0.15, 0.25, patch + fine * 0.3);
    blend(look.mountain.forest, Math.min(1, forest) * 0.85);
    blend(L.hill, smooth(-0.3, 0.2, patch) * 0.3);
    blend(L.dryGrass, smooth(1050, 1350, y + fine * 120) * 0.9);
  }
  blend(y < -3 ? L.rockBed : L.cliff, smooth(0.78, 0.55, up) * 0.8);
}

function colourVertices(geometry: THREE.BufferGeometry, look: Look): void {
  const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const colours = new Float32Array(pos.count * 3);
  const c = new THREE.Color(), other = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    groundColour(c, other, pos.getX(i), pos.getY(i), pos.getZ(i), normal.getY(i), look);
    c.toArray(colours, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
}

/** is this coarse cell covered by a detailed square? */
function covered(x: number, z: number, step: number): boolean {
  const within = (cx: number, cz: number, half: number) =>
    x >= cx - half - 0.01 && x + step <= cx + half + 0.01 && z >= cz - half - 0.01 && z + step <= cz + half + 0.01;
  return within(0, 0, WORLD_HALF) || PATCHES.some((p) => within(p.cx, p.cz, p.half));
}

/** The lake-wide ground, without the detailed squares, plus a skirt of distant hills. */
export function createFarShape(): THREE.BufferGeometry {
  const { x0, z0, step, nx, nz } = lake.far;
  const positions: number[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      positions.push(x, farHeight(x, z), z);
    }
  }
  const index: number[] = [];
  for (let j = 0; j + 1 < nz; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      if (covered(x0 + i * step, z0 + j * step, step)) continue;
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  // the skirt: every edge node pushed far out and up, so the world does not end at a cliff
  const ring: number[] = [];
  for (let i = 0; i < nx; i++) ring.push(i);
  for (let j = 1; j < nz; j++) ring.push(j * nx + nx - 1);
  for (let i = nx - 2; i >= 0; i--) ring.push((nz - 1) * nx + i);
  for (let j = nz - 2; j > 0; j--) ring.push(j * nx);
  const mx = x0 + ((nx - 1) * step) / 2, mz = z0 + ((nz - 1) * step) / 2;
  const first = positions.length / 3;
  ring.forEach((k) => {
    const x = positions[k * 3], z = positions[k * 3 + 2];
    const dx = x - mx, dz = z - mz, d = Math.hypot(dx, dz);
    positions.push(x + (dx / d) * 40000, Math.max(positions[k * 3 + 1], 0) + 900, z + (dz / d) * 40000);
  });
  ring.forEach((k, n) => {
    const m = ring[(n + 1) % ring.length], o = first + n, p = first + ((n + 1) % ring.length);
    index.push(k, o, m, m, o, p);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.setAttribute('aSurface', new THREE.BufferAttribute(new Float32Array(positions.length / 3).fill(SURFACE.ground), 1));
  return g;
}

function patchShape(p: Patch): THREE.BufferGeometry {
  const segments = (p.half * 2) / p.step;
  const g = new THREE.PlaneGeometry(p.half * 2, p.half * 2, segments, segments);
  g.rotateX(-Math.PI / 2);
  g.translate(p.cx, 0, p.cz);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  g.setAttribute('aSurface', new THREE.BufferAttribute(new Float32Array(pos.count).fill(SURFACE.ground), 1));
  return g;
}

let shapes: { far: THREE.BufferGeometry; patches: THREE.BufferGeometry[] } | null = null;

// ---- buildings from the map

function pick<T>(list: T[], seed: number): T { return list[Math.abs(Math.floor(seed)) % list.length]; }

function building(b: Builder, item: Building, look: Look, solids: Solids, rand: () => number): void {
  const ring = item.ring;
  const T = look.town;
  const ground = ring.map(([x, z]) => heightAt(x, z));
  const base = Math.min(...ground) - 0.6;
  const church = item.kind === 'church';
  const levels = item.levels ?? (church ? 2 : 2 + (rand() < 0.35 ? 1 : 0));
  const top = Math.max(...ground) + (church ? 6.2 : levels * 2.9);
  const [mx, mz] = centre(ring);
  const span = Math.min(
    Math.max(...ring.map((p) => p[0])) - Math.min(...ring.map((p) => p[0])),
    Math.max(...ring.map((p) => p[1])) - Math.min(...ring.map((p) => p[1])),
  );
  const wall = church ? T.church : pick(T.walls, mx * 3.1 + mz);
  const roof = church ? T.churchRoof : pick(T.roofs, mx + mz * 7.7);

  // walls
  const sides: Vec[] = [];
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    sides.push([ax, base, az], [bx, base, bz], [bx, top, bz], [ax, base, az], [bx, top, bz], [ax, top, az]);
  });
  b.add(triangles(sides), wall, [0, 0, 0], [0, 0, 0], church ? SURFACE.stone : SURFACE.clay);
  // a hipped roof rising to the middle, with eaves
  const rise = Math.min(2.4, Math.max(1.1, span * 0.28));
  const eave = (p: XZ): Vec => [mx + (p[0] - mx) * 1.06, top, mz + (p[1] - mz) * 1.06];
  const roofFaces: Vec[] = [];
  ring.forEach((p, i) => roofFaces.push(eave(p), eave(ring[(i + 1) % ring.length]), [mx, top + rise, mz]));
  b.add(triangles(roofFaces), roof, [0, 0, 0], [0, 0, 0], SURFACE.plain);
  solids.block(ring, base, top + rise);

  // lit windows on the upper floor
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 3.2) return;
    const count = Math.floor(length / 3);
    let ox = bz - az, oz = -(bx - ax);
    const ol = Math.hypot(ox, oz);
    ox /= ol; oz /= ol;
    if (inside([(ax + bx) / 2 + ox * 0.5, (az + bz) / 2 + oz * 0.5], ring)) { ox = -ox; oz = -oz; }
    const heading = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const x = ax + (bx - ax) * t + ox * 0.06, z = az + (bz - az) * t + oz * 0.06;
      b.box(church ? [0.5, 1.4, 0.12] : [0.85, 1.05, 0.12], look.site.door, [x, top - (church ? 3 : 1.6), z], [0, heading, 0], SURFACE.glow);
    }
  });

  if (church) {
    // the drum and dome of a Byzantine church
    const r = THREE.MathUtils.clamp(span * 0.2, 1.1, 2.6);
    b.cylinder(r, r, 2.8, look.town.church, [mx, top + rise * 0.6 + 1.4, mz], undefined, 10, SURFACE.stone);
    b.add(new THREE.ConeGeometry(r * 1.25, 1.5, 10), roof, [mx, top + rise * 0.6 + 3.55, mz]);
    b.box([0.12, 1.1, 0.12], look.site.timber, [mx, top + rise * 0.6 + 4.8, mz]);
    b.box([0.6, 0.12, 0.12], look.site.timber, [mx, top + rise * 0.6 + 4.95, mz]);
  }
}

function walls(b: Builder, patch: string, look: Look, solids: Solids): void {
  for (const w of WALLS.filter((x) => x.patch === patch)) {
    const tall = w.kind === 'fortress' ? 7 : 2.2, thick = w.kind === 'fortress' ? 1.8 : 0.6;
    const line = w.closed ? [...w.line, w.line[0]] : w.line;
    let since = 0;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      const length = Math.hypot(bx - ax, bz - az);
      const heading = Math.atan2(-(bz - az), bx - ax);
      for (let s = 0; s < length; s += 1.6) {
        const x = ax + ((bx - ax) * s) / length, z = az + ((bz - az) * s) / length;
        const y = heightAt(x, z);
        b.box([1.7, tall + 1.5, thick], look.site.stone, [x, y + tall / 2 - 0.75, z], [0, heading, 0], SURFACE.stone);
        solids.circle(x, z, thick * 0.6, y - 1, y + tall);
        since += 1.6;
        if (w.kind === 'fortress' && since > 36) {
          since = 0;
          b.box([5, tall + 3.5, 5], look.site.stone, [x, y + tall / 2 + 0.25, z], [0, heading, 0], SURFACE.stone);
          solids.circle(x, z, 2.8, y - 1, y + tall + 2);
        }
      }
    }
  }
}

interface Spot { p: Vec; s: number; turn: number }

function instanced(geometry: THREE.BufferGeometry, spots: Spot[], colours: string[], look: Look, surface: number, stretch = false): THREE.InstancedMesh {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  g.setAttribute('aSurface', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(surface), 1));
  const mesh = new THREE.InstancedMesh(g, surfaceMaterial(look, { vertexColors: false, side: THREE.FrontSide }), spots.length);
  const dummy = new THREE.Object3D(), colour = new THREE.Color();
  spots.forEach((t, i) => {
    dummy.position.set(...t.p);
    dummy.rotation.set(0, t.turn, 0);
    if (stretch) dummy.scale.set(t.s * (1 + ((i * 7) % 5) * 0.12), t.s * (0.75 + ((i * 3) % 4) * 0.12), t.s * (0.8 + ((i * 11) % 5) * 0.1));
    else dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, colour.set(colours[(i * 7 + Math.floor(t.p[0])) % colours.length]));
  });
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** houses scattered round each town and village, on dry, gentle ground */
function settlements(look: Look, rand: () => number): THREE.Object3D[] {
  const houses: Spot[] = [];
  const size = { city: [1500, 1300], town: [850, 420], village: [230, 42] } as Record<string, [number, number]>;
  for (const place of PLACES) {
    const [radius, count] = size[place.kind] ?? [200, 30];
    const grain = rand() * Math.PI;
    for (let n = 0, tries = 0; n < count && tries < count * 6; tries++) {
      const a = rand() * Math.PI * 2, r = radius * Math.pow(rand(), 0.75);
      const x = place.x + Math.cos(a) * r, z = place.z + Math.sin(a) * r;
      if (squareAt(x, z) || x < BOUNDS.minX + 200 || x > BOUNDS.maxX - 200 || z < BOUNDS.minZ + 200 || z > BOUNDS.maxZ - 200) continue;
      const y = farHeight(x, z);
      if (y < 1.2 || y > 600) continue;
      if (Math.abs(farHeight(x + 25, z) - farHeight(x - 25, z)) + Math.abs(farHeight(x, z + 25) - farHeight(x, z - 25)) > 16) continue;
      houses.push({ p: [x, y - 0.4, z], s: (place.kind === 'city' ? 8.5 : 7) * (0.8 + rand() * 0.5), turn: grain + (rand() < 0.5 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.3 });
      n++;
    }
  }
  const body = new THREE.BoxGeometry(1, 0.75, 0.8).translate(0, 0.375, 0);
  const roof = new THREE.ConeGeometry(0.72, 0.4, 4).rotateY(Math.PI / 4).scale(1, 1, 0.8).translate(0, 0.95, 0);
  return [
    instanced(body, houses, look.town.walls, look, SURFACE.clay, true),
    instanced(roof, houses, look.town.roofs, look, SURFACE.plain, true),
  ];
}

/** trees and underwater stones in a detailed square */
function patchNature(p: Patch, look: Look, solids: Solids, rand: () => number): THREE.Object3D[] {
  const trees: Spot[] = [], stones: Spot[] = [];
  for (let i = 0; i < 2600; i++) {
    const x = p.cx + (rand() - 0.5) * p.half * 1.9, z = p.cz + (rand() - 0.5) * p.half * 1.9;
    const y = heightAt(x, z);
    if (y > 2 && trees.length < 700 && !solids.blocks(x, y + 1, z, 2.2) && fbm(x * 0.012, z * 0.012) > -0.1) {
      trees.push({ p: [x, y - 0.2, z], s: 0.6 + rand() * 0.6, turn: rand() * 6 });
    } else if (y < -0.6 && y > -14 && stones.length < 400) {
      stones.push({ p: [x, y + 0.05, z], s: 0.2 + Math.pow(rand(), 3) * 1.4, turn: rand() * 6 });
    }
  }
  const fir = mergeGeometries([[2.3, 4, 2.6], [1.7, 3.4, 4.3], [1.1, 2.8, 5.9]].map(([r, h, y]) => new THREE.ConeGeometry(r, h, 8).translate(0, y, 0)));
  for (const t of trees) solids.circle(t.p[0], t.p[2], 0.3 * t.s, t.p[1] - 0.5, t.p[1] + 4);
  return [
    instanced(fir, trees, look.nature.conifer, look, SURFACE.ground),
    instanced(new THREE.IcosahedronGeometry(1, 0), stones, look.nature.rocks, look, SURFACE.stone),
  ];
}

/** builds into the given solids, so one set covers the bay and the rest of the lake */
export function createLake(look: Look, solids: Solids): THREE.Group {
  shapes ??= { far: createFarShape(), patches: PATCHES.map(patchShape) };
  const rand = seeded(91);
  const group = new THREE.Group();

  const far = shapes.far.clone();
  colourVertices(far, look);
  const farMesh = new THREE.Mesh(far, surfaceMaterial(look, { side: THREE.FrontSide, flatShading: false }));
  farMesh.receiveShadow = true;
  farMesh.frustumCulled = false;
  group.add(farMesh);

  PATCHES.forEach((p, i) => {
    const ground = shapes!.patches[i].clone();
    colourVertices(ground, look);
    const mesh = new THREE.Mesh(ground, surfaceMaterial(look, { side: THREE.FrontSide, flatShading: false }));
    mesh.receiveShadow = true;
    group.add(mesh);
    const b = new Builder();
    for (const item of BUILDINGS.filter((x) => x.patch === p.id)) building(b, item, look, solids, rand);
    walls(b, p.id, look, solids);
    group.add(b.mesh(look), ...patchNature(p, look, solids, rand));
  });
  group.add(...settlements(look, rand));
  return group;
}
