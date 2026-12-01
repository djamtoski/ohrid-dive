// Walking and swimming. The diver walks wherever there is something to stand on,
// swims once the water is deeper than their chest, and can dive to the bed.
// Movement is worked out here and drawn by avatar.ts.
import * as THREE from 'three';
import { createAvatar } from './avatar.ts';
import type { Explorer } from './controls.ts';
import {
  DECK_HEIGHT, distanceToLine, inside, JETTY, JETTY_HEIGHT, JETTY_WIDTH, PLATFORM, WALKWAY, WALKWAY_WIDTH, type XZ,
} from './site.ts';
import type { Solids } from './solids.ts';
import { BOUNDS, heightAt } from './terrain.ts';
import type { Ladder } from './world.ts';

const RADIUS = 0.32;
/** feet this far under water: start swimming; ground this close to the surface: stand up */
const SWIM_AT = -1.15;
const STAND_AT = -1.05;
/** height of a swimmer's middle when floating */
const FLOAT = -0.12;
/** below this the swimmer is diving */
export const DIVING_BELOW = -0.55;
const STEP_UP = 0.7;

export type Activity = 'Walking' | 'Wading' | 'Swimming' | 'Diving';

export interface Surroundings { solids: Solids; ladders: Ladder[] }

/** is the point on a pier: within half its width of the line, and not past either end */
function onPier(x: number, z: number, line: XZ[], width: number): boolean {
  if (distanceToLine([x, z], line) > width / 2) return false;
  const past = (end: XZ, next: XZ) => (x - end[0]) * (end[0] - next[0]) + (z - end[1]) * (end[1] - next[1]) > 0;
  return !past(line[0], line[1]) && !past(line[line.length - 1], line[line.length - 2]);
}

/** The highest thing to stand on. A deck only counts if it is no more than a step above. */
export function supportAt(x: number, z: number, reach: number): number {
  let best = heightAt(x, z);
  if (DECK_HEIGHT <= reach && (inside([x, z], PLATFORM) || onPier(x, z, WALKWAY, WALKWAY_WIDTH))) {
    best = Math.max(best, DECK_HEIGHT);
  }
  if (JETTY_HEIGHT <= reach && onPier(x, z, JETTY, JETTY_WIDTH)) best = Math.max(best, JETTY_HEIGHT);
  return best;
}

export class Diver {
  /** the feet when on foot, the middle of the body when swimming */
  readonly position = new THREE.Vector3();
  readonly avatar = createAvatar();
  swimming = false;
  firstPerson = false;
  /** how far behind the diver the camera follows */
  distance = 4.4;
  /** a ladder within reach, if any */
  ladder: Ladder | null = null;
  private velocity = new THREE.Vector3();
  private grounded = true;
  /** true once the diver chooses to go down; until then the water floats them back up */
  private holdingDepth = false;
  private facing = 0;
  private cameraSettled = false;

  private input: Explorer;
  private world: () => Surroundings;

  constructor(input: Explorer, world: () => Surroundings) {
    this.input = input;
    this.world = world;
  }

  place(x: number, z: number, yaw: number): void {
    this.position.set(x, supportAt(x, z, 10), z);
    this.velocity.set(0, 0, 0);
    this.swimming = false;
    this.holdingDepth = false;
    this.grounded = true;
    this.ladder = null;
    this.facing = yaw;
    this.input.yaw = yaw;
    this.input.pitch = -0.22;
    this.cameraSettled = false;
  }

  /** call when the camera comes back to the diver, so it does not sweep across the bay */
  resumeCamera(): void { this.cameraSettled = false; }

  get activity(): Activity {
    if (this.swimming) return this.position.y < DIVING_BELOW ? 'Diving' : 'Swimming';
    return this.position.y < -0.3 ? 'Wading' : 'Walking';
  }

  /** the point the depth reading and the bubbles come from */
  get head(): THREE.Vector3 {
    const p = this.position.clone();
    if (!this.swimming) p.y += 1.65;
    else {
      p.x -= Math.sin(this.facing) * 0.5;
      p.z -= Math.cos(this.facing) * 0.5;
    }
    return p;
  }

  /** starts the diver floating at this spot */
  enterWater(x: number, z: number, yaw: number): void {
    this.place(x, z, yaw);
    this.position.y = Math.max(FLOAT, heightAt(x, z) + 0.45);
    this.swimming = true;
    this.grounded = false;
  }

  climb(): boolean {
    if (!this.ladder) return false;
    const [x, z] = this.ladder.top, [fx, fz] = this.ladder.foot;
    this.position.set(x, this.ladder.deck, z);
    this.velocity.set(0, 0, 0);
    this.swimming = false;
    this.grounded = true;
    this.ladder = null;
    // face away from the water
    this.facing = this.input.yaw = Math.atan2(fx - x, fz - z);
    return true;
  }

  update(dt: number): void {
    // small steps, so nothing is passed through at speed or after a slow frame
    const steps = Math.max(1, Math.ceil(dt / 0.016));
    const before = this.position.clone();
    for (let i = 0; i < steps; i++) {
      if (this.swimming) this.swim(dt / steps);
      else this.walk(dt / steps);
    }
    this.ladder = this.nearbyLadder();

    const moved = Math.hypot(this.position.x - before.x, this.position.z - before.z);
    const speed = dt > 0 ? Math.min(this.position.distanceTo(before) / dt, 8) : 0;
    const w = this.wishes();
    const steering = w.forward !== 0 || w.side !== 0;
    if (dt > 0 && (steering || moved / dt > 0.25)) {
      // while you steer, the diver turns to face where the camera looks, as in first person
      const heading = steering ? this.input.yaw : Math.atan2(before.x - this.position.x, before.z - this.position.z);
      const turn = Math.atan2(Math.sin(heading - this.facing), Math.cos(heading - this.facing));
      this.facing += turn * (1 - Math.exp(-dt * 10));
    }
    // upright-ish at the surface so the head stays out; level, or following the climb, under water
    let tilt = 0.38;
    if (this.swimming && this.position.y < DIVING_BELOW) {
      const level = Math.hypot(this.velocity.x, this.velocity.z);
      tilt = this.velocity.lengthSq() > 0.15 ? THREE.MathUtils.clamp(Math.atan2(this.velocity.y, level), -1.2, 1.2) : 0.12;
    }
    this.avatar.pose({ stance: this.swimming ? 'swim' : 'walk', speed, tilt }, dt);
    this.avatar.root.position.copy(this.position);
    this.avatar.root.rotation.y = this.facing;
    this.avatar.root.visible = !this.firstPerson;
  }

  /** what the keys ask for, as forward, sideways and up, each -1…1 */
  private wishes() {
    const k = this.input;
    return {
      forward: k.down('KeyW', 'ArrowUp') - k.down('KeyS', 'ArrowDown'),
      side: k.down('KeyD') - k.down('KeyA'),
      up: k.down('Space') - k.down('KeyC', 'KeyQ'),
      fast: k.down('ShiftLeft', 'ShiftRight') === 1,
    };
  }

  private move(dx: number, dz: number, low: number, high: number): void {
    const p = this.position;
    p.x = THREE.MathUtils.clamp(p.x + dx, BOUNDS.minX + 200, BOUNDS.maxX - 200);
    p.z = THREE.MathUtils.clamp(p.z + dz, BOUNDS.minZ + 200, BOUNDS.maxZ - 200);
    this.world().solids.pushOut(p, RADIUS, low, high);
  }

  private walk(dt: number): void {
    const w = this.wishes(), p = this.position, v = this.velocity;
    const yaw = this.input.yaw;
    const wish = new THREE.Vector2(
      -Math.sin(yaw) * w.forward + Math.cos(yaw) * w.side,
      -Math.cos(yaw) * w.forward - Math.sin(yaw) * w.side,
    );
    const pace = (p.y < -0.3 ? 1.7 : 3.2) * (w.fast ? 1.9 : 1);
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(pace);
    const grip = 1 - Math.exp(-dt * (this.grounded ? 12 : 2));
    v.x += (wish.x - v.x) * grip;
    v.z += (wish.y - v.z) * grip;

    if (this.grounded && this.input.down('Space')) {
      v.y = 4.5;
      this.grounded = false;
    }
    // the body from knee to head; anything lower is stepped over
    this.move(v.x * dt, v.z * dt, p.y + 0.45, p.y + 1.7);

    const ground = supportAt(p.x, p.z, p.y + STEP_UP);
    // keep the feet down on slopes and small steps
    if (this.grounded && ground > p.y - 0.45) {
      p.y = ground;
      v.y = 0;
    } else {
      this.grounded = false;
      v.y -= 12 * dt;
      p.y += v.y * dt;
      if (p.y <= ground) {
        p.y = ground;
        v.y = 0;
        this.grounded = true;
      }
    }

    if (p.y <= SWIM_AT) {
      this.swimming = true;
      this.holdingDepth = false;
      this.grounded = false;
      // a jump from the platform carries on downwards for a moment
      v.y = Math.max(v.y * 0.6, -4);
      p.y = Math.max(Math.min(p.y + 1.0, FLOAT), heightAt(p.x, p.z) + 0.45);
    }
  }

  private swim(dt: number): void {
    const w = this.wishes(), p = this.position, v = this.velocity;
    const yaw = this.input.yaw;
    // the camera rests tilted slightly down, which counts as level
    const aim = this.input.pitch + 0.22;
    const diving = p.y < DIVING_BELOW;
    const steer = diving || (w.forward > 0 && aim < -0.2) ? THREE.MathUtils.clamp(aim, -1.2, 1.2) : 0;
    const wish = new THREE.Vector3(
      -Math.sin(yaw) * Math.cos(steer) * w.forward + Math.cos(yaw) * w.side,
      Math.sin(steer) * w.forward,
      -Math.cos(yaw) * Math.cos(steer) * w.forward - Math.sin(yaw) * w.side,
    );
    wish.y += w.up;
    const pace = w.fast ? 3.4 : 1.9;
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(pace);
    // after a fall or near the surface the body floats up; after a dive it hangs where it is
    if (w.up < 0 || (steer < 0 && w.forward > 0)) this.holdingDepth = true;
    else if (!diving && w.up >= 0) this.holdingDepth = false;
    if (!this.holdingDepth && w.up === 0 && steer === 0) wish.y = THREE.MathUtils.clamp((FLOAT - p.y) * 2.5, -1.5, 1.5);
    v.lerp(wish, 1 - Math.exp(-dt * 2.8));

    this.move(v.x * dt, v.z * dt, p.y - 0.3, p.y + 0.25);
    p.y = Math.min(p.y + v.y * dt, FLOAT);
    if (p.y >= FLOAT && v.y > 0) v.y = 0;

    const bed = heightAt(p.x, p.z);
    if (bed > STAND_AT && p.y > -0.9) {
      this.swimming = false;
      this.grounded = false;
      p.y = bed;
      v.y = 0;
      return;
    }
    if (p.y < bed + 0.45) {
      p.y = Math.min(bed + 0.45, FLOAT);
      v.y = Math.max(v.y, 0);
    }
  }

  private nearbyLadder(): Ladder | null {
    if (!this.swimming || this.position.y < -0.9) return null;
    const { x, z } = this.position;
    return this.world().ladders.find((l) => Math.hypot(l.foot[0] - x, l.foot[1] - z) < 1.9) ?? null;
  }

  /** Places the camera: through the diver's eyes, or following behind without passing into things. */
  frame(camera: THREE.PerspectiveCamera, dt: number): void {
    const { yaw, pitch } = this.input;
    const p = this.position;
    const diving = this.swimming && p.y < DIVING_BELOW;

    if (this.firstPerson) {
      let eye = p.y + (this.swimming ? 0.1 : 1.65);
      if (this.swimming && !diving) eye = Math.max(eye, 0.2);
      camera.position.set(p.x, eye, p.z);
      camera.rotation.set(pitch, yaw, 0);
      this.cameraSettled = false;
      return;
    }

    const focus = new THREE.Vector3(p.x, p.y + (this.swimming ? 0.3 : 1.45), p.z);
    if (this.swimming && !diving) focus.y = Math.max(focus.y, 0.3);
    const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const spot = focus.clone();
    const { solids } = this.world();
    const probe = new THREE.Vector3();
    for (let d = 0.2; d <= this.distance + 1e-3; d += 0.2) {
      probe.copy(focus).addScaledVector(back, d);
      if (solids.blocks(probe.x, probe.y, probe.z, 0.22)) break;
      spot.copy(probe);
    }
    // stay on the diver's side of the water's surface, above the ground, and under the deck
    if (diving) spot.y = Math.min(spot.y, -0.22);
    else if (this.swimming) spot.y = Math.max(spot.y, 0.45);
    if (focus.y < DECK_HEIGHT - 0.3 && inside([spot.x, spot.z], PLATFORM)) spot.y = Math.min(spot.y, DECK_HEIGHT - 0.45);
    spot.y = Math.max(spot.y, heightAt(spot.x, spot.z) + 0.35);

    if (this.cameraSettled) camera.position.lerp(spot, 1 - Math.exp(-dt * 16));
    else camera.position.copy(spot);
    this.cameraSettled = true;
    camera.lookAt(focus);
  }
}
