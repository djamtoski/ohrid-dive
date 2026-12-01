// Kayaking and boating: where each craft is, how it handles, what stops it, how the
// diver gets on and off, the following camera and the wake. Craft keep their place
// when the look changes; only the model that is drawn is swapped.
import * as THREE from 'three';
import { boatModel, paddleModel, type BoatKind } from './boat-models.ts';
import type { Explorer } from './controls.ts';
import { supportAt, type Diver, type Surroundings } from './diver.ts';
import { JETTY, JETTY_WIDTH, PLATFORM, WALKWAY, WALKWAY_WIDTH, type XZ } from './site.ts';
import { Solids } from './solids.ts';
import { BOUNDS, heightAt } from './terrain.ts';
import { DIVER, LOOKS, type LookName } from './theme.ts';

interface Handling {
  name: 'Kayaking' | 'Boating';
  /** points along the hull, as distance forward of the middle, and the hull's half width there */
  hull: { along: number; half: number }[];
  /** the shallowest water it floats in, metres */
  draught: number;
  top: number;
  fastTop: number;
  reverse: number;
  push: number;
  /** how quickly it loses speed with nothing driving it, per second */
  drag: number;
  turn: number;
  follow: number;
}

export const HANDLING: Record<BoatKind, Handling> = {
  // slow, nimble, glides a long way and gets into very shallow water
  kayak: {
    name: 'Kayaking', hull: [{ along: 1.45, half: 0.28 }, { along: 0, half: 0.42 }, { along: -1.45, half: 0.28 }],
    draught: 0.32, top: 3.2, fastTop: 4.5, reverse: 1.3, push: 1.5, drag: 0.32, turn: 1.5, follow: 6,
  },
  // quick, needs deeper water and room to turn
  boat: {
    name: 'Boating', hull: [{ along: 1.8, half: 0.6 }, { along: 0, half: 0.98 }, { along: -1.9, half: 0.85 }],
    draught: 0.65, top: 7.5, fastTop: 12.5, reverse: 2.2, push: 3.0, drag: 0.55, turn: 0.95, follow: 9,
  },
};

export class Craft {
  readonly position = new THREE.Vector2(); // x, z
  /** the same sense as the camera's yaw: forward is (-sin, -cos) */
  yaw = 0;
  /** metres per second, negative going astern */
  speed = 0;
  turnRate = 0;
  /** where the paddle stroke has got to, in radians */
  stroke = 0;
  readonly kind: BoatKind;

  constructor(kind: BoatKind, [x, z]: XZ, yaw: number) {
    this.kind = kind;
    this.position.set(x, z);
    this.yaw = yaw;
  }

  get handling(): Handling { return HANDLING[this.kind]; }

  /** a point on the hull's centre line */
  point(along: number, yaw = this.yaw, x = this.position.x, z = this.position.y): XZ {
    return [x - Math.sin(yaw) * along, z - Math.cos(yaw) * along];
  }

  /** distance from a point on the map to the side of the hull */
  distanceTo(x: number, z: number): number {
    return Math.min(...this.handling.hull.map((h) => {
      const [px, pz] = this.point(h.along);
      return Math.hypot(px - x, pz - z) - h.half;
    }));
  }
}

/** a jetty side: how far along the first stretch, and how far out (positive is the east side) */
function besideJetty(along: number, out: number): { spot: XZ; yaw: number } {
  const [end, next] = JETTY;
  const length = Math.hypot(next[0] - end[0], next[1] - end[1]);
  const dx = (next[0] - end[0]) / length, dz = (next[1] - end[1]) / length;
  // bows point out towards the lake
  return { spot: [end[0] + dx * along - dz * out, end[1] + dz * along + dx * out], yaw: Math.atan2(dx, dz) };
}

/** the piers and the platform, which nothing may float into */
function waterObstacles(): Solids {
  const s = new Solids();
  s.block(PLATFORM, -1, 2);
  for (const [line, width] of [[WALKWAY, WALKWAY_WIDTH], [JETTY, JETTY_WIDTH]] as const) {
    for (let i = 0; i + 1 < line.length; i++) s.wall(line[i], line[i + 1], width / 2, -1, 2);
  }
  return s;
}

const WAKE_POINTS = 48;
const WAKE_LIFE = 4;

export type Landing = 'onto the deck' | 'ashore' | 'into the water';

export function createFleet(input: Explorer, world: () => Surroundings) {
  const east = besideJetty(5, 1.95), west = besideJetty(5, -2.45);
  const crafts: Craft[] = [new Craft('kayak', east.spot, east.yaw), new Craft('boat', west.spot, west.yaw)];
  const obstacles = waterObstacles();

  // one model per craft per look
  const group = new THREE.Group();
  const models: Partial<Record<LookName, { holder: THREE.Group; meshes: THREE.Object3D[] }>> = {};
  let shown: LookName = 'illustrated';
  function setLook(name: LookName): void {
    shown = name;
    if (!models[name]) {
      const holder = new THREE.Group();
      const meshes = crafts.map((c) => {
        const mesh = boatModel(c.kind, LOOKS[name]);
        mesh.rotation.order = 'YXZ';
        holder.add(mesh);
        return mesh;
      });
      group.add(holder);
      models[name] = { holder, meshes };
    }
    for (const [key, value] of Object.entries(models)) value.holder.visible = key === name;
  }

  const paddle = paddleModel(DIVER.gear, DIVER.boot);
  paddle.rotation.order = 'YXZ';
  paddle.visible = false;
  group.add(paddle);

  // the wake: recent stern positions, handed to the water shader as (x, z, age, strength)
  const wake = Array.from({ length: WAKE_POINTS }, () => new THREE.Vector4(0, 0, WAKE_LIFE, 0));
  let wakeNext = 0, wakeWait = 0;

  let aboard: Craft | null = null;
  let steeredAt = -10, clock = 0, distance = 6, cameraSettled = false;
  let lastYaw = input.yaw;

  /** can the craft be here? */
  function fits(craft: Craft, x: number, z: number, yaw: number): boolean {
    const H = craft.handling;
    return H.hull.every((h) => {
      const [px, pz] = craft.point(h.along, yaw, x, z);
      if (px < BOUNDS.minX + 200 || px > BOUNDS.maxX - 200 || pz < BOUNDS.minZ + 200 || pz > BOUNDS.maxZ - 200) return false;
      if (heightAt(px, pz) > -H.draught) return false;
      if (obstacles.blocks(px, 0.1, pz, h.half)) return false;
      if (world().solids.blocks(px, 0.15, pz, h.half)) return false;
      return crafts.every((other) => other === craft || other.distanceTo(px, pz) >= h.half);
    });
  }

  /** moves as far as the way is clear, sliding along whatever is in the way */
  function advance(craft: Craft, dt: number): void {
    const p = craft.position;
    const yaw = craft.yaw + craft.turnRate * dt;
    if (fits(craft, p.x, p.y, yaw)) craft.yaw = yaw;
    else {
      // turning against a jetty or post fends the hull off it, so nothing gets pinned
      const nudge = [0, 1, 2, 3, 4, 5, 6, 7]
        .map((i): XZ => [p.x + Math.cos((i * Math.PI) / 4) * 0.05, p.y + Math.sin((i * Math.PI) / 4) * 0.05])
        .find(([x, z]) => fits(craft, x, z, yaw));
      if (nudge) {
        p.set(...nudge);
        craft.yaw = yaw;
      } else craft.turnRate = 0;
    }
    const dx = -Math.sin(craft.yaw) * craft.speed * dt, dz = -Math.cos(craft.yaw) * craft.speed * dt;
    if (!dx && !dz) return;
    if (fits(craft, p.x + dx, p.y + dz, craft.yaw)) p.set(p.x + dx, p.y + dz);
    else if (fits(craft, p.x + dx, p.y, craft.yaw)) { p.x += dx; craft.speed *= Math.exp(-dt * 3); }
    else if (fits(craft, p.x, p.y + dz, craft.yaw)) { p.y += dz; craft.speed *= Math.exp(-dt * 3); }
    else craft.speed = 0;
  }

  function drive(craft: Craft, dt: number, helmed: boolean): void {
    const H = craft.handling;
    const forward = helmed ? input.down('KeyW', 'ArrowUp') - input.down('KeyS', 'ArrowDown') : 0;
    const side = helmed ? input.down('KeyA', 'ArrowLeft') - input.down('KeyD', 'ArrowRight') : 0;
    const fast = helmed && input.down('ShiftLeft', 'ShiftRight') === 1;
    const top = fast ? H.fastTop : H.top;

    let push = 0;
    if (forward > 0 && craft.speed < top) push = H.push * (fast ? 1.35 : 1);
    if (forward < 0 && craft.speed > -H.reverse) push = -H.push * 0.8;
    if (craft.kind === 'kayak') {
      // the paddle pulls in strokes, left then right
      if (forward !== 0 || side !== 0) craft.stroke += dt * (fast ? 5.4 : 3.8);
      push *= 0.35 + 1.1 * Math.abs(Math.sin(craft.stroke));
    }
    craft.speed += push * dt;
    craft.speed *= Math.exp(-dt * (forward === 0 ? H.drag : H.drag * 0.25));
    if (Math.abs(craft.speed) < 0.02 && forward === 0) craft.speed = 0;
    craft.speed = THREE.MathUtils.clamp(craft.speed, -H.reverse, H.fastTop);

    // a kayak can spin on the spot; a boat's motor steers best when it is moving
    const bite = craft.kind === 'kayak' ? 1 : THREE.MathUtils.clamp(0.25 + Math.abs(craft.speed) / 4, 0, 1);
    const wanted = side * H.turn * bite * (craft.speed < -0.2 ? -1 : 1);
    craft.turnRate += (wanted - craft.turnRate) * (1 - Math.exp(-dt * 3.5));
    advance(craft, dt);
  }

  const helm = {
    group,
    crafts,
    wake,
    setLook,
    get aboard() { return aboard; },
    firstPerson: false,

    /** is open water here blocked by a pier, the platform, a post or a craft? */
    blocked(x: number, z: number, r: number): boolean {
      return obstacles.blocks(x, 0.1, z, r) || world().solids.blocks(x, 0.15, z, r) || crafts.some((c) => c.distanceTo(x, z) < r);
    },

    zoom(delta: number): void { distance = THREE.MathUtils.clamp(distance + delta * 0.005, 3.5, 18); },

    /** the craft within reach of a diver on the jetty, wading or swimming at the surface */
    within(diver: Diver): Craft | null {
      const p = diver.position;
      const reachable = diver.swimming ? p.y > -0.75 : p.y < 1;
      return (reachable && crafts.find((c) => c.distanceTo(p.x, p.z) < 1.7)) || null;
    },

    board(kind: BoatKind): Craft {
      const craft = crafts.find((c) => c.kind === kind) as Craft;
      aboard = craft;
      distance = craft.handling.follow;
      input.yaw = lastYaw = craft.yaw;
      input.pitch = -0.24;
      steeredAt = -10;
      cameraSettled = false;
      return craft;
    },

    /** puts the diver off the craft: up a ladder, onto firm ground, or over the side */
    leave(diver: Diver): Landing {
      const craft = aboard as Craft;
      aboard = null;
      craft.turnRate = 0;
      paddle.visible = false;
      const { x, y: z } = craft.position;

      const ladder = world().ladders.find((l) => craft.distanceTo(l.foot[0], l.foot[1]) < 1.5);
      if (ladder) {
        const [tx, tz] = ladder.top;
        diver.place(tx, tz, Math.atan2(ladder.foot[0] - tx, ladder.foot[1] - tz));
        diver.position.y = ladder.deck;
        craft.speed = 0;
        return 'onto the deck';
      }

      // somewhere to stand beside the hull: the jetty, or ground near the surface
      for (const reach of [0.7, 1.3, 1.9, 2.5]) {
        for (let turn = 0; turn < 12; turn++) {
          const a = craft.yaw + Math.PI / 2 + (turn * Math.PI) / 6;
          const along = turn % 6 === 0 ? 0 : -Math.sin(turn * Math.PI / 6) * 1.4;
          const [cx, cz] = craft.point(along);
          const px = cx - Math.sin(a) * (reach + 0.4), pz = cz - Math.cos(a) * (reach + 0.4);
          const ground = supportAt(px, pz, 0.9);
          if (ground < -0.95 || ground > 1.3 || craft.distanceTo(px, pz) < 0.35) continue;
          if (world().solids.blocks(px, ground + 0.9, pz, 0.32)) continue;
          diver.place(px, pz, craft.yaw);
          diver.position.y = ground;
          craft.speed = 0;
          return 'ashore';
        }
      }

      let px = x - Math.cos(craft.yaw) * 1.8, pz = z + Math.sin(craft.yaw) * 1.8;
      if (world().solids.blocks(px, -0.1, pz, 0.32)) {
        px = x + Math.cos(craft.yaw) * 1.8;
        pz = z - Math.sin(craft.yaw) * 1.8;
      }
      diver.enterWater(px, pz, craft.yaw);
      return 'into the water';
    },

    /** stops a swimmer passing through a hull */
    keepOut(diver: Diver): void {
      const p = diver.position;
      if (!diver.swimming || p.y < -0.65) return;
      for (const craft of crafts) {
        for (const h of craft.handling.hull) {
          const [cx, cz] = craft.point(h.along);
          const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz), gap = h.half + 0.28;
          if (d < gap && d > 1e-4) {
            p.x = cx + (dx / d) * gap;
            p.z = cz + (dz / d) * gap;
          }
        }
      }
    },

    update(dt: number, diver: Diver): void {
      clock += dt;
      const steps = Math.max(1, Math.ceil(dt / 0.02));
      for (const craft of crafts) {
        // an empty craft that is still moving coasts to a stop
        if (craft !== aboard && craft.speed === 0 && craft.turnRate === 0) continue;
        for (let i = 0; i < steps; i++) drive(craft, dt / steps, craft === aboard);
      }

      const meshes = models[shown]?.meshes ?? [];
      crafts.forEach((craft, i) => {
        const mesh = meshes[i];
        if (!mesh) return;
        const phase = i * 2.1;
        const lift = craft.kind === 'boat' ? Math.min(Math.abs(craft.speed) / 12, 1) : 0;
        mesh.position.set(craft.position.x, Math.sin(clock * 1.3 + phase) * 0.05 + lift * 0.1, craft.position.y);
        // the bow rises with speed and the hull leans into a turn
        mesh.rotation.set(-lift * 0.09, craft.yaw + Math.PI,
          Math.sin(clock * 0.9 + phase) * 0.03 + craft.turnRate * craft.speed * (craft.kind === 'boat' ? 0.018 : 0.012));
      });

      for (const w of wake) w.z = Math.min(WAKE_LIFE, w.z + dt);
      wakeWait -= dt;
      if (aboard && Math.abs(aboard.speed) > 0.7 && wakeWait <= 0) {
        wakeWait = 0.1;
        const [sx, sz] = aboard.point(aboard.speed > 0 ? -aboard.handling.hull[0].along - 0.5 : aboard.handling.hull[0].along);
        const strength = Math.min(1, Math.abs(aboard.speed) / (aboard.kind === 'boat' ? 6 : 6.5));
        wake[wakeNext++ % WAKE_POINTS].set(sx, sz, 0, strength);
      }

      if (aboard) seat(aboard, diver, dt);
    },

    frame(camera: THREE.PerspectiveCamera, dt: number): void {
      const craft = aboard as Craft;
      // a drag looks around; left alone, the view settles back behind the craft
      if (Math.abs(input.yaw - lastYaw) > 1e-5) steeredAt = clock;
      if (clock - steeredAt > 1.6 && Math.abs(craft.speed) > 0.35) {
        const behind = Math.atan2(Math.sin(craft.yaw - input.yaw), Math.cos(craft.yaw - input.yaw));
        input.yaw += behind * (1 - Math.exp(-dt * 2.2));
      } else input.yaw += craft.turnRate * dt;
      lastYaw = input.yaw;

      const { x, y: z } = craft.position;
      const pitch = THREE.MathUtils.clamp(input.pitch, -1.2, 0.5);
      if (helm.firstPerson) {
        const [ex, ez] = craft.point(craft.kind === 'kayak' ? -0.2 : -1.3);
        camera.position.set(ex, craft.kind === 'kayak' ? 1.05 : 1.65, ez);
        camera.rotation.set(input.pitch, input.yaw, 0);
        cameraSettled = false;
        return;
      }
      const focus = new THREE.Vector3(x, 1.2, z);
      const back = new THREE.Vector3(Math.sin(input.yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(input.yaw) * Math.cos(pitch));
      const spot = focus.clone();
      const probe = new THREE.Vector3();
      for (let d = 0.25; d <= distance + 1e-3; d += 0.25) {
        probe.copy(focus).addScaledVector(back, d);
        if (world().solids.blocks(probe.x, probe.y, probe.z, 0.2)) break;
        spot.copy(probe);
      }
      spot.y = Math.max(spot.y, 0.7, heightAt(spot.x, spot.z) + 0.5);
      if (cameraSettled) camera.position.lerp(spot, 1 - Math.exp(-dt * 12));
      else camera.position.copy(spot);
      cameraSettled = true;
      camera.lookAt(focus);
    },
  };

  /** sits the diver in the kayak, or at the tiller of the boat */
  function seat(craft: Craft, diver: Diver, dt: number): void {
    const kayak = craft.kind === 'kayak';
    const [x, z] = craft.point(kayak ? -0.28 : -1.45);
    const bob = Math.sin(clock * 1.3 + (kayak ? 0 : 2.1)) * 0.05;
    diver.position.set(x, 0, z);
    diver.avatar.pose({ stance: kayak ? 'paddle' : 'sit', speed: Math.abs(craft.speed), tilt: craft.stroke }, dt);
    // the figure's hips are 0.92 above its feet
    diver.avatar.root.position.set(x, (kayak ? 0.3 : 0.78) - 0.92 + bob, z);
    diver.avatar.root.rotation.y = craft.yaw;
    diver.avatar.root.visible = !helm.firstPerson;

    paddle.visible = kayak && !helm.firstPerson;
    if (paddle.visible) {
      const dip = Math.sin(craft.stroke);
      const [px, pz] = craft.point(0.1);
      paddle.position.set(px, 0.72 + bob - Math.abs(dip) * 0.06, pz);
      paddle.rotation.set(0, craft.yaw + Math.cos(craft.stroke) * 0.42, dip * 0.55);
    }
  }

  return helm;
}

export type Fleet = ReturnType<typeof createFleet>;
