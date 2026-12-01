// The Bay of Bones above the water: the reconstructed pile village, walkway and jetty,
// the museum buildings, paths, cabins and planting. Built once per look from the same
// plan (site.ts) with the same random seed, so switching looks moves nothing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, SURFACE, surfaceMaterial, triangles, type Vec } from './kit.ts';
import { seeded } from './noise.ts';
import {
  AMPHITHEATRE, at, BROADLEAF, CABINS, CONIFERS, DECK_HEIGHT, distanceToLine, FORT, GARDENS, GAZEBO, headingOf, HUTS, inside,
  JETTY, JETTY_HEIGHT, JETTY_WIDTH, LADDERS, LAND, LOOKOUT, metres, MUSEUM, path, PAVED, PLATFORM, REEDS, ROUND_HUTS, toPhoto, TRACKS, UMBRELLAS, WALKWAY, WALKWAY_WIDTH, type XZ,
} from './site.ts';
import { Solids } from './solids.ts';
import { FORT_CENTRE, heightAt, shoreDistance } from './terrain.ts';
import type { Look } from './theme.ts';

/** collects what is solid while a look is being built */
let solids = new Solids();

const flatShape = (polygon: XZ[]) => polygon.map(([x, z]) => new THREE.Vector2(x, z));

/** a level or sloping triangle, corners ordered so that it faces upwards */
function faceUp(points: Vec[], a: Vec, b: Vec, c: Vec): void {
  const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  if (up >= 0) points.push(a, b, c);
  else points.push(a, c, b);
}

/** an upright solid on any outline */
function prism(polygon: XZ[], bottom: number, top: number): THREE.BufferGeometry {
  const points: Vec[] = [];
  polygon.forEach(([ax, az], i) => {
    const [bx, bz] = polygon[(i + 1) % polygon.length];
    points.push([ax, bottom, az], [bx, bottom, bz], [bx, top, bz], [ax, bottom, az], [bx, top, bz], [ax, top, az]);
  });
  for (const face of THREE.ShapeUtils.triangulateShape(flatShape(polygon), [])) {
    const [a, b, c] = face.map((i): Vec => [polygon[i][0], top, polygon[i][1]]);
    faceUp(points, a, b, c);
  }
  return triangles(points);
}

/** a flat area laid over the ground, split small enough to follow it */
function draped(polygon: XZ[], lift: number): THREE.BufferGeometry {
  const points: Vec[] = [];
  const split = (a: XZ, b: XZ, c: XZ) => {
    const sides: [XZ, XZ, XZ][] = [[a, b, c], [b, c, a], [c, a, b]];
    sides.sort((p, q) => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) - Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]));
    const [p, q, r] = sides[0];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.6) {
      const [p0, p1, p2] = [a, b, c].map(([x, z]): Vec => [x, heightAt(x, z) + lift, z]);
      faceUp(points, p0, p1, p2);
      return;
    }
    const m: XZ = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    split(p, m, r);
    split(m, q, r);
  };
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(flatShape(polygon), [])) split(polygon[i], polygon[j], polygon[k]);
  return triangles(points);
}

/** evenly spaced points along a line, with the direction of travel */
function walk(line: XZ[], step: number): { p: XZ; along: XZ }[] {
  const out: { p: XZ; along: XZ }[] = [];
  let carry = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1];
    const length = Math.hypot(bx - ax, bz - az);
    const along: XZ = [(bx - ax) / length, (bz - az) / length];
    for (; carry <= length; carry += step) out.push({ p: [ax + along[0] * carry, az + along[1] * carry], along });
    carry -= length;
  }
  const end = line[line.length - 1];
  if (out.length) out.push({ p: end, along: out[out.length - 1].along });
  return out;
}

function ribbon(line: XZ[], width: number, lift: number): THREE.BufferGeometry {
  const points: Vec[] = [];
  const samples = walk(line, 1.2);
  const edge = (s: { p: XZ; along: XZ }, side: number): Vec => {
    const x = s.p[0] - s.along[1] * side * width / 2, z = s.p[1] + s.along[0] * side * width / 2;
    return [x, heightAt(x, z) + lift, z];
  };
  for (let i = 0; i + 1 < samples.length; i++) {
    const a = edge(samples[i], -1), b = edge(samples[i], 1), c = edge(samples[i + 1], 1), d = edge(samples[i + 1], -1);
    faceUp(points, a, b, c);
    faceUp(points, a, c, d);
  }
  return triangles(points);
}

/** where the platform railing opens: the ladders and the walkway */
const GATES: XZ[] = [...LADDERS, WALKWAY[0]];

/** posts and two rails along a line at a given deck height, open at any gate */
function railing(b: Builder, line: XZ[], deck: number, look: Look, spacing = 1.7, gates: XZ[] = []): void {
  const posts = walk(line, spacing);
  const wood = look.site.timber;
  posts.forEach(({ p }, i) => {
    if (!gates.some((g) => Math.hypot(p[0] - g[0], p[1] - g[1]) < 1.15)) b.box([0.13, 1.0, 0.13], wood, [p[0], deck + 0.5, p[1]]);
    if (i === 0) return;
    const q = posts[i - 1].p;
    if (gates.some((g) => distanceToLine(g, [q, p]) < 1.2)) return;
    for (const h of [0.52, 0.94]) b.beam([q[0], deck + h, q[1]], [p[0], deck + h, p[1]], 0.045, wood, 4);
    solids.wall(q, p, 0.07, deck, deck + 1.02);
  });
}

export interface Ladder {
  /** where a swimmer takes hold, and where they end up standing */
  foot: XZ;
  top: XZ;
  deck: number;
}

/** a wooden ladder hanging over an edge; outward points from the deck to the water */
function ladder(b: Builder, [x, z]: XZ, [ox, oz]: XZ, deck: number, look: Look): Ladder {
  const wood = look.site.timber;
  const side = (s: number, y: number): Vec => [x + ox * 0.24 - oz * s, y, z + oz * 0.24 + ox * s];
  for (const s of [-0.36, 0.36]) b.beam(side(s, -1.1), side(s, deck + 0.85), 0.06, wood);
  for (let y = -0.95; y < deck; y += 0.3) b.beam(side(-0.36, y), side(0.36, y), 0.04, wood);
  return { foot: [x + ox * 0.65, z + oz * 0.65], top: [x - ox * 0.8, z - oz * 0.8], deck };
}

function ladders(b: Builder, look: Look): Ladder[] {
  const list = LADDERS.map((point) => {
    // the edge this ladder sits on, and the direction away from the platform
    let best = 0, distance = Infinity;
    PLATFORM.forEach((a, i) => {
      const d = distanceToLine(point, [a, PLATFORM[(i + 1) % PLATFORM.length]]);
      if (d < distance) { distance = d; best = i; }
    });
    const a = PLATFORM[best], c = PLATFORM[(best + 1) % PLATFORM.length];
    const length = Math.hypot(c[0] - a[0], c[1] - a[1]);
    let out: XZ = [(c[1] - a[1]) / length, -(c[0] - a[0]) / length];
    if (inside([point[0] + out[0], point[1] + out[1]], PLATFORM)) out = [-out[0], -out[1]];
    return ladder(b, point, out, DECK_HEIGHT, look);
  });
  const [end, next] = JETTY;
  const length = Math.hypot(end[0] - next[0], end[1] - next[1]);
  list.push(ladder(b, end, [(end[0] - next[0]) / length, (end[1] - next[1]) / length], JETTY_HEIGHT, look));
  return list;
}

function pile(b: Builder, x: number, z: number, top: number, radius: number, colour: string, lean = 0): void {
  const bed = heightAt(x, z), h = top - bed + 0.3;
  if (h <= 0.3) return;
  b.cylinder(radius * 0.85, radius, h, colour, [x, bed + h / 2 - 0.3, z], [lean, 0, -lean * 0.6], 5, SURFACE.planks);
  solids.circle(x, z, radius, bed - 0.5, top);
}

/** two roof slopes with some thickness, ridge along local x, eaves at y = 0 */
function gableRoof(b: Builder, length: number, width: number, rise: number, thick: number, colour: string, edge: string, origin: Vec, heading: number, surface: number): void {
  const cos = Math.cos(heading), sin = Math.sin(heading);
  const half = width / 2, slope = Math.atan2(rise, half), run = Math.hypot(half, rise);
  for (const side of [-1, 1]) {
    const offset = side * half / 2;
    b.box([length, thick, run + 0.06], colour, [origin[0] + offset * sin, origin[1] + rise / 2, origin[2] + offset * cos], [side * slope, heading, 0], surface);
  }
  b.box([length + 0.06, thick * 0.9, thick * 1.7], edge, [origin[0], origin[1] + rise + thick * 0.2, origin[2]], [0, heading, 0], surface);
}

function hut(b: Builder, u: number, v: number, long: number, wide: number, degrees: number, look: Look, rand: () => number): void {
  const S = look.site;
  const [x, z] = at(u, v);
  const heading = headingOf(degrees);
  const cos = Math.cos(heading), sin = Math.sin(heading);
  const local = (lx: number, y: number, lz: number): Vec => [x + lx * cos + lz * sin, DECK_HEIGHT + y, z - lx * sin + lz * cos];
  const turn: Vec = [0, heading, 0];
  const L = metres(long), W = metres(wide);
  const body = L * 0.8, wallW = W * 0.82, wallH = 1.75 + rand() * 0.25, rise = W * 0.3 + 0.25;
  const shift = -(L - body) / 2;

  b.box([body, wallH, wallW], S.hutWall, local(shift, wallH / 2, 0), turn, SURFACE.clay);
  const corner = (lx: number, lz: number): XZ => { const [cx, , cz] = local(lx, 0, lz); return [cx, cz]; };
  const hx = body / 2, hz = wallW / 2;
  solids.block([corner(shift - hx, -hz), corner(shift + hx, -hz), corner(shift + hx, hz), corner(shift - hx, hz)], DECK_HEIGHT, DECK_HEIGHT + wallH + rise);
  // the gable ends under the roof
  for (const end of [-1, 1]) {
    const gx = shift + (end * body) / 2;
    b.add(triangles([local(gx, wallH, -wallW / 2), local(gx, wallH, wallW / 2), local(gx, wallH + rise * 0.82, 0)]), S.hutWall, [0, 0, 0], [0, 0, 0], SURFACE.clay);
  }
  gableRoof(b, L + 0.25, W + 0.35, rise, 0.2, S.thatch, S.thatchDark, local(0, wallH - 0.08, 0), heading, SURFACE.thatch);

  const porch = L / 2 - 0.12;
  for (const side of [-1, 1]) {
    b.box([0.15, wallH, 0.15], S.timber, local(porch, wallH / 2, side * wallW / 2), turn);
    b.box([0.15, wallH, 0.15], S.timber, local(shift + body / 2, wallH / 2, side * wallW / 2), turn);
    b.beam(local(shift + body / 2, 0.15, side * wallW / 2), local(porch, 0.9, side * wallW / 2), 0.045, S.timber, 4);
    b.beam(local(shift + body / 2, 0.9, side * wallW / 2), local(porch, 0.15, side * wallW / 2), 0.045, S.timber, 4);
  }
  b.beam(local(porch, wallH - 0.05, -wallW / 2), local(porch, wallH - 0.05, wallW / 2), 0.07, S.timber);
  b.box([0.1, 1.35, 0.72], S.door, local(shift + body / 2 + 0.02, 0.68, 0), turn);
  for (const side of [-1, 1]) {
    for (const lx of [-body * 0.22, body * 0.2]) b.box([0.42, 0.34, 0.08], S.door, local(shift + lx, wallH * 0.62, side * (wallW / 2 + 0.01)), turn, SURFACE.glow);
  }
}

function roundHut(b: Builder, u: number, v: number, radius: number, look: Look): void {
  const S = look.site;
  const [x, z] = at(u, v);
  const r = metres(radius);
  b.cylinder(r * 0.82, r * 0.86, 1.7, S.hutWall, [x, DECK_HEIGHT + 0.85, z], undefined, 18, SURFACE.clay);
  solids.circle(x, z, r * 0.86, DECK_HEIGHT, DECK_HEIGHT + 2.6);
  const dome = new THREE.SphereGeometry(r * 1.05, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1);
  b.add(dome, S.thatch, [x, DECK_HEIGHT + 1.62, z], [0, 0, 0], SURFACE.thatch);
  b.add(new THREE.ConeGeometry(0.32, 0.45, 8), S.thatchDark, [x, DECK_HEIGHT + 1.62 + r * 0.65, z], [0, 0, 0], SURFACE.thatch);
  b.box([0.75, 1.3, 0.2], S.door, [x - r * 0.6, DECK_HEIGHT + 0.66, z + r * 0.6], [0, -Math.PI / 4, 0]);
}

function pileVillage(b: Builder, look: Look, rand: () => number): void {
  const S = look.site;
  b.add(prism(PLATFORM, DECK_HEIGHT - 0.24, DECK_HEIGHT), S.plank, [0, 0, 0], [0, 0, 0], SURFACE.planks);
  const ring = [...PLATFORM, PLATFORM[0]];
  b.add(ribbonFlat(ring, 0.3, DECK_HEIGHT - 0.4), S.plankDark, [0, 0, 0], [0, 0, 0], SURFACE.planks);

  const xs = PLATFORM.map((p) => p[0]), zs = PLATFORM.map((p) => p[1]);
  for (let x = Math.min(...xs); x < Math.max(...xs); x += 2.3) {
    for (let z = Math.min(...zs); z < Math.max(...zs); z += 2.3) {
      const px = x + (rand() - 0.5) * 0.5, pz = z + (rand() - 0.5) * 0.5;
      if (inside([px, pz], PLATFORM)) pile(b, px, pz, DECK_HEIGHT - 0.2, 0.13, S.pile, (rand() - 0.5) * 0.05);
    }
  }
  // the closely set outer row, tied with braces
  const edge = walk(ring, 1.15);
  edge.forEach(({ p }, i) => {
    pile(b, p[0], p[1], DECK_HEIGHT - 0.2, 0.12, S.pile, (rand() - 0.5) * 0.06);
    if (i % 3 === 0 && i > 0) {
      const q = edge[i - 1].p;
      b.beam([q[0], 0.15, q[1]], [p[0], DECK_HEIGHT - 0.35, p[1]], 0.05, S.pile, 4);
    }
  });
  b.add(ribbonFlat(ring, 0.16, 0.42), S.pile, [0, 0, 0], [0, 0, 0], SURFACE.planks);
  railing(b, ring, DECK_HEIGHT, look, 1.7, GATES);

  // lanterns on posts round the platform, lit at night
  for (const { p } of walk(ring, 8.5).slice(1)) {
    b.box([0.1, 1.7, 0.1], S.timber, [p[0], DECK_HEIGHT + 0.85, p[1]]);
    b.add(new THREE.SphereGeometry(0.14, 8, 6), '#ffe2a8', [p[0], DECK_HEIGHT + 1.78, p[1]], [0, 0, 0], SURFACE.glow);
  }
  for (const [u, v, long, wide, degrees] of HUTS) hut(b, u, v, long, wide, degrees, look, rand);
  for (const [u, v, radius] of ROUND_HUTS) roundHut(b, u, v, radius, look);
}

/** a level strip, for beams that run around the platform */
function ribbonFlat(line: XZ[], height: number, y: number): THREE.BufferGeometry {
  const points: Vec[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1];
    points.push([ax, y, az], [bx, y, bz], [bx, y + height, bz], [ax, y, az], [bx, y + height, bz], [ax, y + height, az]);
  }
  return triangles(points);
}

function pier(b: Builder, line: XZ[], width: number, deck: number, look: Look, rails: boolean): void {
  const S = look.site;
  const samples = walk(line, 0.55);
  samples.forEach(({ p, along }, i) => {
    const heading = Math.atan2(-along[1], along[0]);
    b.box([0.5, 0.12, width], S.plank, [p[0], deck - 0.06, p[1]], [0, heading, 0], SURFACE.planks);
    if (i % 4 === 0) for (const side of [-0.45, 0.45]) pile(b, p[0] - along[1] * side * width, p[1] + along[0] * side * width, deck - 0.1, 0.13, S.pile);
  });
  if (!rails) return;
  for (const side of [-0.48, 0.48]) {
    const rail = walk(line, 2).map(({ p, along }): XZ => [p[0] - along[1] * side * width, p[1] + along[0] * side * width]);
    railing(b, rail, deck, look, 1.8);
  }
}

/** a stone building standing on its outline, with a dark flat roof behind a low parapet */
function stoneBlock(b: Builder, outline: XZ[], tall: number, look: Look): number {
  const S = look.site;
  const heights = outline.map(([x, z]) => heightAt(x, z));
  const floor = Math.min(...heights), top = Math.max(...heights) + tall;
  b.add(prism(outline, floor - 0.4, top), S.stone, [0, 0, 0], [0, 0, 0], SURFACE.stone);
  solids.block(outline, floor - 0.4, top + 0.6);
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length, cz = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  const inner = outline.map(([x, z]): XZ => [cx + (x - cx) * 0.86, cz + (z - cz) * 0.94]);
  b.add(prism(inner, top - 0.1, top + 0.08), S.roofDark);
  for (const { p } of walk([...outline, outline[0]], 1.15)) b.box([0.6, 0.55, 0.6], S.stone, [p[0], top + 0.22, p[1]], [0, 0, 0], SURFACE.stone);
  return top;
}

function museum(b: Builder, look: Look): void {
  const S = look.site;
  stoneBlock(b, MUSEUM, 3.6, look);
  stoneBlock(b, LOOKOUT, 2.8, look);
  // windows and the entrance on the side facing the lake
  for (const { p, along } of walk(path([[1038, 598], [1026, 655], [1010, 708]]), 2.6)) {
    const heading = Math.atan2(-along[1], along[0]);
    b.box([0.8, 1.25, 0.35], S.door, [p[0], heightAt(p[0], p[1]) + 1.5, p[1]], [0, heading, 0], SURFACE.glow);
  }
  for (const [u, v] of UMBRELLAS) {
    const [x, z] = at(u, v), y = heightAt(x, z);
    b.cylinder(0.05, 0.05, 2.5, S.timber, [x, y + 1.25, z], undefined, 5);
    b.add(new THREE.ConeGeometry(1.65, 0.6, 8), S.umbrella, [x, y + 2.65, z]);
  }
  // open-air seating: curved stone steps climbing from the water side
  const { centre, radii, from, to } = AMPHITHEATRE;
  radii.forEach((radius, row) => {
    const arc: [number, number][] = [];
    for (let a = from; a <= to; a += 7) {
      arc.push([centre[0] + Math.cos((a * Math.PI) / 180) * radius, centre[1] + Math.sin((a * Math.PI) / 180) * radius]);
    }
    b.add(ribbon(path(arc), 1.0, 0.3 + row * 0.12), S.stoneDark, [0, 0, 0], [0, 0, 0], SURFACE.stone);
  });
  const [gx, gz] = at(...GAZEBO), gy = heightAt(gx, gz);
  for (let i = 0; i < 6; i++) b.cylinder(0.07, 0.07, 2.3, S.timber, [gx + Math.cos(i * 1.047) * 1.7, gy + 1.15, gz + Math.sin(i * 1.047) * 1.7], undefined, 5);
  b.add(new THREE.ConeGeometry(2.4, 1.3, 6), S.gazebo, [gx, gy + 2.9, gz]);
}

/** the walls of the fort on the hilltop, with square towers at intervals */
function fort(b: Builder, look: Look): void {
  const S = look.site;
  walk([...FORT, FORT[0]], 1.6).forEach(({ p, along }, i) => {
    const y = heightAt(p[0], p[1]);
    const turn: Vec = [0, Math.atan2(-along[1], along[0]), 0];
    b.box([1.75, 4.2, 1.2], S.stone, [p[0], y + 1.2, p[1]], turn, SURFACE.stone);
    solids.circle(p[0], p[1], 0.85, y - 1, y + 3.4);
    if (i % 2 === 0) b.box([0.9, 0.55, 1.2], S.stone, [p[0], y + 3.55, p[1]], turn, SURFACE.stone);
    if (i % 24 === 0) b.box([4.2, 6.4, 4.2], S.stone, [p[0], y + 2.1, p[1]], turn, SURFACE.stone);
  });
}

function groundWorks(b: Builder, look: Look): void {
  const S = look.site;
  const colour = { road: S.road, walk: S.paving, dirt: S.dirt };
  const lift = { road: 0.16, walk: 0.13, dirt: 0.1 };
  for (const [line, width, kind] of TRACKS) {
    b.add(ribbon(line, metres(width), lift[kind]), colour[kind], [0, 0, 0], [0, 0, 0], kind === 'dirt' ? SURFACE.ground : SURFACE.stone);
  }
  for (const area of PAVED) b.add(draped(area, 0.2), S.paving, [0, 0, 0], [0, 0, 0], SURFACE.stone);
  // the stone edge along the museum's waterfront
  const front = path([[710, 1000], [750, 955], [790, 915], [830, 880], [870, 830], [890, 805], [875, 790], [895, 760], [915, 725], [935, 690], [945, 660], [950, 610], [965, 580], [1000, 550], [1040, 520], [1070, 470], [1085, 420]]);
  for (const { p, along } of walk(front, 0.9)) {
    b.box([1.1, 1.8, 0.8], S.stone, [p[0], 0.15, p[1]], [0, Math.atan2(-along[1], along[0]), 0], SURFACE.stone);
  }
}

function cabins(b: Builder, look: Look): void {
  const S = look.site;
  for (const [u, v, long, wide, degrees, roof] of CABINS) {
    const [x, z] = at(u, v);
    const heading = headingOf(degrees);
    const L = metres(long), W = metres(wide), y = heightAt(x, z);
    b.box([L, 3, W], S.cabinWall, [x, y + 0.8, z], [0, heading, 0], SURFACE.clay);
    const c = Math.cos(heading), sn = Math.sin(heading);
    solids.block([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]): XZ => [x + (i * L * c + j * W * sn) / 2, z + (-i * L * sn + j * W * c) / 2]), y - 1, y + 3.4);
    gableRoof(b, L + 0.4, W + 0.5, W * 0.2, 0.14, S.roofs[roof], S.roofs[roof], [x, y + 2.32, z], heading, SURFACE.plain);
    for (const side of [-1, 1]) {
      const lz = side * (W / 2 + 0.02);
      b.box([0.8, 0.9, 0.08], S.door, [x + lz * Math.sin(heading), y + 1.35, z + lz * Math.cos(heading)], [0, heading, 0], SURFACE.glow);
    }
  }
}

/** rubble at the foot of the northern cliff and scattered along the rest of the shore */
function shoreRocks(b: Builder, look: Look, rand: () => number): void {
  const rock = new THREE.IcosahedronGeometry(1, 0);
  const cliff = path([[1085, 420], [1095, 370], [1095, 320], [1075, 285], [1045, 250], [1020, 220], [1035, 160], [1060, 110], [1100, 75], [1150, 50], [1200, 35], [1205, -20], [1130, -75], [980, -130], [820, -215], [775, -300]]);
  const place = (line: XZ[], step: number, size: number, spreadOut: number) => {
    for (const { p } of walk(line, step)) {
      const x = p[0] + (rand() - 0.35) * spreadOut, z = p[1] + (rand() - 0.5) * spreadOut;
      const s = size * (0.45 + rand());
      if (s > 0.55) solids.circle(x, z, s * 0.7, heightAt(x, z) - 0.5, heightAt(x, z) + s * 0.8);
      b.add(rock.clone().scale(s, s * (0.55 + rand() * 0.7), s * 0.85), look.site.shoreRock, [x, heightAt(x, z) + s * 0.15, z], [rand(), rand() * 6, rand()], SURFACE.stone);
    }
  };
  place(cliff, 0.8, 0.85, 3.4);
  place(path([[950, 700], [915, 760], [890, 805]]), 1.3, 0.42, 2);
  // the rest of the mapped shore, mostly rock round the Gradishte point
  place(LAND.slice(0, -3).filter((p) => Math.hypot(p[0], p[1]) > 75 && Math.abs(p[0]) < 330 && Math.abs(p[1]) < 330), 2.2, 0.8, 2.2);
}

function boatsAndBuoys(look: Look): Floater[] {
  const G = look.gear;
  const list: Floater[] = [];
  const place = (b: Builder, [x, z]: XZ, heading: number) => {
    const object = b.mesh(look);
    object.position.set(x, 0, z);
    object.rotation.y = heading;
    list.push({ object, phase: x * 0.7 + z * 0.3, y: 0 });
  };
  // diver-down flag, marking the dive area off the platform
  place(new Builder().add(new THREE.SphereGeometry(0.5, 10, 8), G.flag, [0, 0.1, 0])
    .cylinder(0.04, 0.04, 1.9, look.site.door, [0, 1.2, 0], undefined, 5)
    .box([1.1, 0.72, 0.05], G.flag, [0.58, 1.8, 0])
    .box([1.27, 0.13, 0.07], G.flagStripe, [0.58, 1.8, 0], [0, 0, -0.57]), at(520, 740), -0.4);
  for (const [u, v] of [[545, 665], [538, 675], [548, 700], [536, 718], [560, 735], [300, 515], [770, 158], [940, 142]]) {
    place(new Builder().add(new THREE.SphereGeometry(0.22, 8, 6), '#2b6fd6', [0, 0.08, 0]), at(u, v), 0);
  }
  return list;
}

export interface Floater { object: THREE.Object3D; phase: number; y: number }

interface Spot { p: Vec; s: number }

function instanced(geometry: THREE.BufferGeometry, spots: Spot[], colours: string[], look: Look, surface: number): THREE.InstancedMesh {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  g.setAttribute('aSurface', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(surface), 1));
  const mesh = new THREE.InstancedMesh(g, surfaceMaterial(look, { vertexColors: false, side: THREE.FrontSide }), spots.length);
  const dummy = new THREE.Object3D(), colour = new THREE.Color();
  spots.forEach((t, i) => {
    dummy.position.set(...t.p);
    dummy.rotation.set(0, i * 2.39, 0);
    dummy.scale.set(t.s, t.s * (0.85 + ((i * 13) % 7) * 0.05), t.s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, colour.set(colours[(i * 7) % colours.length]));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function planting(look: Look, rand: () => number): THREE.Object3D[] {
  const conifers: Spot[] = [], leaves: Spot[] = [], scrub: Spot[] = [], garden: Spot[] = [], reeds: Spot[] = [], bush: Spot[] = [];
  const spot = (list: Spot[], x: number, z: number, s: number, sink = 0.15) => list.push({ p: [x, heightAt(x, z) - sink, z], s });
  const grove = (list: Spot[], rows: [number, number, number, number][], size: [number, number]) => {
    for (const [u, v, radius, count] of rows) {
      for (let i = 0; i < count; i++) {
        const a = rand() * 6.283, r = Math.sqrt(rand()) * radius;
        const [x, z] = at(u + Math.cos(a) * r, v + Math.sin(a) * r);
        if (shoreDistance(x, z) > 1) spot(list, x, z, size[0] + rand() * size[1]);
      }
    }
  };
  grove(conifers, CONIFERS, [0.75, 0.55]);
  grove(leaves, BROADLEAF, [0.75, 0.6]);
  grove(garden, GARDENS, [0.45, 0.45]);
  grove(reeds, REEDS, [0.65, 0.7]);

  const blocked = (x: number, z: number) =>
    TRACKS.some(([line, width]) => distanceToLine([x, z], line) < metres(width) / 2 + 1.1) ||
    PAVED.some((area) => inside([x, z], area)) || inside([x, z], MUSEUM) || inside([x, z], LOOKOUT) || inside([x, z], FORT) ||
    distanceToLine([x, z], [...MUSEUM, MUSEUM[0]]) < 2.5 ||
    CABINS.some(([u, v]) => Math.hypot(x - at(u, v)[0], z - at(u, v)[1]) < 5);

  for (let tries = 0; tries < 26000; tries++) {
    const x = (rand() - 0.5) * 660, z = (rand() - 0.5) * 660;
    const d = shoreDistance(x, z);
    if (d < 2 || blocked(x, z)) continue;
    const [pu, pv] = toPhoto(x, z);
    const seen = pu > 0 && pu < 1500 && pv > 0 && pv < 1000;
    const point = at(1280, 110);
    const rocky = Math.hypot(x - point[0], z - point[1]) < 48 || Math.hypot(x - FORT_CENTRE[0], z - FORT_CENTRE[1]) < 95;
    if (rocky) {
      // the dry hill: low grey scrub, with some green bushes
      spot(rand() < 0.68 ? scrub : bush, x, z, 0.5 + rand() * 0.9);
    } else if (!seen) {
      if (rand() < 0.55) spot(conifers, x, z, 0.65 + rand() * 0.7);
      else spot(leaves, x, z, 0.7 + rand() * 0.8);
    } else if (rand() < 0.4) {
      spot(rand() < 0.5 ? scrub : bush, x, z, 0.35 + rand() * 0.55);
    }
  }
  // extra scrub where the photo shows it thickest
  for (let i = 0; i < 340; i++) {
    const [x, z] = at(1050 + rand() * 450, -20 + rand() * 330);
    if (shoreDistance(x, z) > 2 && !blocked(x, z)) spot(scrub, x, z, 0.4 + rand() * 0.7);
  }

  for (const t of [...conifers, ...leaves]) solids.circle(t.p[0], t.p[2], 0.34 * t.s, t.p[1] - 0.5, t.p[1] + 4);

  const clump = (lobes: number[][]) => mergeGeometries(lobes.map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 1).translate(x, y, z)));
  const fir = mergeGeometries([[2.5, 4.2, 2.7], [1.9, 3.6, 4.5], [1.25, 3.0, 6.2]].map(([r, h, y]) => new THREE.ConeGeometry(r, h, 9).translate(0, y, 0)));
  const broad = clump([[0, 3.4, 0, 2.1], [1.4, 2.7, 0.4, 1.4], [-1.2, 2.9, -0.8, 1.5], [0.1, 4.9, -0.2, 1.35]]);
  const twiggy = clump([[0, 0.65, 0, 0.85], [0.8, 0.4, 0.3, 0.55], [-0.65, 0.45, -0.4, 0.6]]);
  const topiary = new THREE.ConeGeometry(0.75, 2.2, 8).translate(0, 1.1, 0);
  const reed = mergeGeometries([[0, 0, 0], [0.22, 0.1, 0.12], [-0.18, -0.06, 0.2], [0.05, 0.04, -0.24]]
    .map(([x, lean, z]) => new THREE.ConeGeometry(0.09, 1.9, 3).rotateZ(lean).translate(x, 0.95, z)));
  const trunk = new THREE.CylinderGeometry(0.22, 0.32, 2.4, 6).translate(0, 1.1, 0);
  const N = look.nature;
  return [
    instanced(fir, conifers, N.conifer, look, SURFACE.ground),
    instanced(broad, leaves, N.leaves, look, SURFACE.ground),
    instanced(trunk, [...conifers, ...leaves], [N.trunk], look, SURFACE.plain),
    instanced(twiggy, scrub, N.scrub, look, SURFACE.ground),
    instanced(twiggy, bush, N.leaves, look, SURFACE.ground),
    instanced(topiary, garden, N.conifer, look, SURFACE.ground),
    instanced(reed, reeds, [look.site.reed], look, SURFACE.plain),
  ];
}

/** old posts and clay jars on the lake bed around the platform */
function remains(b: Builder, look: Look, rand: () => number): void {
  const [cx, cz] = at(700, 590);
  for (let i = 0; i < 520; i++) {
    const x = cx + (rand() - 0.5) * 74, z = cz + (rand() - 0.5) * 66;
    const bed = heightAt(x, z);
    if (bed > -1.5 || inside([x, z], PLATFORM)) continue;
    const h = Math.min(0.35 + rand() * 1.5, -bed - 0.7);
    if (h > 0.25) b.cylinder(0.07, 0.14, h, look.site.pile, [x, bed + h / 2 - 0.1, z], [(rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4], 5, SURFACE.planks);
  }
  const profile = [[0, 0], [0.16, 0.12], [0.34, 0.55], [0.3, 0.92], [0.11, 1.12], [0.11, 1.34], [0.17, 1.38]].map(([r, y]) => new THREE.Vector2(r, y));
  for (const [u, v] of [[487, 668], [494, 673], [478, 678], [610, 760], [618, 766], [520, 540], [660, 800], [430, 610]]) {
    const [x, z] = at(u, v);
    b.add(new THREE.LatheGeometry(profile, 9).scale(0.6, 0.6, 0.6), look.nature.amphora, [x, heightAt(x, z) + 0.14, z], [Math.PI / 2 - 0.15 + rand() * 0.3, rand() * 6.28, 0]);
  }
}

export function createWorld(look: Look): { group: THREE.Group; floaters: Floater[]; solids: Solids; ladders: Ladder[] } {
  solids = new Solids();
  const rand = seeded(2026);
  const group = new THREE.Group();
  const village = new Builder(), shore = new Builder();

  pileVillage(village, look, rand);
  pier(village, WALKWAY, WALKWAY_WIDTH, DECK_HEIGHT, look, true);
  for (const { p, along } of walk(WALKWAY, 7)) {
    const x = p[0] - along[1] * WALKWAY_WIDTH * 0.5, z = p[1] + along[0] * WALKWAY_WIDTH * 0.5;
    village.box([0.1, 1.6, 0.1], look.site.timber, [x, DECK_HEIGHT + 0.8, z]);
    village.add(new THREE.SphereGeometry(0.14, 8, 6), '#ffe2a8', [x, DECK_HEIGHT + 1.68, z], [0, 0, 0], SURFACE.glow);
  }
  pier(village, JETTY, JETTY_WIDTH, JETTY_HEIGHT, look, false);
  const climbs = ladders(village, look);
  remains(village, look, rand);

  groundWorks(shore, look);
  museum(shore, look);
  fort(shore, look);
  cabins(shore, look);
  shoreRocks(shore, look, rand);

  group.add(village.mesh(look), shore.mesh(look), ...planting(look, rand));
  const floaters = boatsAndBuoys(look);
  group.add(...floaters.map((f) => f.object));
  return { group, floaters, solids, ladders: climbs };
}

