// What a person can bump into. Every shape is a footprint with a bottom and a top,
// filed in a coarse grid so only nearby ones are checked. world.ts records them
// while it builds the models, so what you see and what stops you stay together.
import { distanceToLine, inside, type XZ } from './site.ts';

type Solid = { bottom: number; top: number } & (
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'wall'; a: XZ; b: XZ; r: number }
  | { kind: 'block'; outline: XZ[] }
);

const CELL = 4;

/** the closest point to p on the line from a to b */
function closest([px, pz]: XZ, [ax, az]: XZ, [bx, bz]: XZ): XZ {
  const dx = bx - ax, dz = bz - az;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return [ax + dx * t, az + dz * t];
}

export class Solids {
  private grid = new Map<string, Solid[]>();

  private file(solid: Solid, minX: number, minZ: number, maxX: number, maxZ: number): void {
    // a margin, so a body next to a cell border still finds its neighbours
    for (let i = Math.floor((minX - 1) / CELL); i <= Math.floor((maxX + 1) / CELL); i++) {
      for (let j = Math.floor((minZ - 1) / CELL); j <= Math.floor((maxZ + 1) / CELL); j++) {
        const key = `${i},${j}`;
        const list = this.grid.get(key);
        if (list) list.push(solid);
        else this.grid.set(key, [solid]);
      }
    }
  }

  circle(x: number, z: number, r: number, bottom: number, top: number): void {
    this.file({ kind: 'circle', x, z, r, bottom, top }, x - r, z - r, x + r, z + r);
  }

  wall(a: XZ, b: XZ, r: number, bottom: number, top: number): void {
    this.file({ kind: 'wall', a, b, r, bottom, top },
      Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r);
  }

  block(outline: XZ[], bottom: number, top: number): void {
    const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
    this.file({ kind: 'block', outline, bottom, top }, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  }

  private near(x: number, z: number): Solid[] {
    return this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
  }

  /** Moves a round body of the given radius, spanning low to high, out of anything it overlaps. */
  pushOut(position: { x: number; z: number }, radius: number, low: number, high: number): void {
    for (let pass = 0; pass < 2; pass++) {
      for (const s of this.near(position.x, position.z)) {
        if (high < s.bottom || low > s.top) continue;
        const p: XZ = [position.x, position.z];
        let from: XZ, gap: number, within = false;
        if (s.kind === 'circle') {
          from = [s.x, s.z];
          gap = radius + s.r;
        } else if (s.kind === 'wall') {
          from = closest(p, s.a, s.b);
          gap = radius + s.r;
        } else {
          within = inside(p, s.outline);
          if (!within && distanceToLine(p, s.outline, true) >= radius) continue;
          from = p;
          let best = Infinity;
          s.outline.forEach((a, i) => {
            const c = closest(p, a, s.outline[(i + 1) % s.outline.length]);
            const d = Math.hypot(c[0] - p[0], c[1] - p[1]);
            if (d < best) { best = d; from = c; }
          });
          gap = radius;
        }
        const dx = p[0] - from[0], dz = p[1] - from[1];
        const d = Math.hypot(dx, dz);
        if (!within && d >= gap) continue;
        if (d < 1e-5) { position.x += gap; continue; }
        // from inside a block, leave through the nearest side
        const side = within ? -1 : 1;
        position.x = from[0] + (dx / d) * side * gap;
        position.z = from[1] + (dz / d) * side * gap;
      }
    }
  }

  /** is this point inside something solid? */
  blocks(x: number, y: number, z: number, radius: number): boolean {
    return this.near(x, z).some((s) => {
      if (y < s.bottom || y > s.top) return false;
      if (s.kind === 'circle') return Math.hypot(x - s.x, z - s.z) < s.r + radius;
      if (s.kind === 'wall') {
        const c = closest([x, z], s.a, s.b);
        return Math.hypot(x - c[0], z - c[1]) < s.r + radius;
      }
      return inside([x, z], s.outline) || distanceToLine([x, z], s.outline, true) < radius;
    });
  }
}
