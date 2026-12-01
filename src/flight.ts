// The floatplane. On the water it taxis like a boat; at take-off speed Space lifts it.
// In the air W and S set the power, A and D bank it into a turn, Space and C pitch
// the nose up and down. It lands on any open water if it comes down gently, and is
// put back on the water at the bay if it touches land.
import * as THREE from 'three';
import type { Explorer } from './controls.ts';
import type { XZ } from './site.ts';
import { BOUNDS, heightAt } from './terrain.ts';
import { LOOKS, type LookName } from './theme.ts';

const TAKEOFF = 24, STALL = 19, CEILING = 2600;
/** moored in open water west of the bay, nose out towards the lake */
export const PLANE_HOME = { spot: [-175, 25] as XZ, yaw: Math.PI / 2 };

function planeModel(name: LookName): THREE.Group {
  const P = LOOKS[name].plane;
  const paint = (c: string) => new THREE.MeshLambertMaterial({ color: c });
  const body = paint(P.body), trim = paint(P.trim), wing = paint(P.wing), floats = paint(P.floats), glass = paint('#7fc7d9');
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, 0, rz);
    g.add(mesh);
    return mesh;
  };
  // nose towards -z; the floats' keels sit at y = 0
  add(new THREE.CylinderGeometry(0.62, 0.42, 6.4, 12).rotateX(Math.PI / 2), body, 0, 1.75, 0.2);
  add(new THREE.SphereGeometry(0.62, 12, 8).scale(1, 1, 1.3), body, 0, 1.75, -3.1);
  add(new THREE.BoxGeometry(1.0, 0.55, 1.6), glass, 0, 2.25, -1.6);
  add(new THREE.BoxGeometry(1.26, 0.16, 6.2), trim, 0, 1.55, 0.3);
  add(new THREE.BoxGeometry(11.2, 0.14, 1.5), wing, 0, 2.62, -1.2);
  add(new THREE.BoxGeometry(11.24, 0.15, 0.25), trim, 0, 2.62, -1.95);
  add(new THREE.BoxGeometry(3.6, 0.1, 1.0), wing, 0, 1.95, 3.2);
  add(new THREE.BoxGeometry(0.1, 1.3, 1.0), trim, 0, 2.55, 3.25);
  for (const side of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 5), floats, side * 1.9, 1.95, -1.2, 0, side * 0.45);
    add(new THREE.CapsuleGeometry(0.28, 4.4, 4, 10).rotateX(Math.PI / 2), floats, side * 1.25, 0.3, -0.7);
    add(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 5), floats, side * 1.05, 0.95, -1.6, 0, side * 0.3);
    add(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 5), floats, side * 1.05, 0.95, 0.4, 0, side * 0.3);
    // navigation lights: red on the left wingtip, green on the right
    const light = add(new THREE.SphereGeometry(0.1, 6, 4), new THREE.MeshBasicMaterial({ color: side < 0 ? '#ff3b30' : '#34c759' }), side * 5.62, 2.62, -1.2);
    light.name = 'light';
  }
  const prop = new THREE.Group();
  prop.position.set(0, 1.75, -3.85);
  prop.name = 'prop';
  for (const a of [0, Math.PI / 2]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.1, 0.05), floats);
    blade.rotation.z = a;
    prop.add(blade);
  }
  g.add(prop);
  g.rotation.order = 'YXZ';
  return g;
}

export type FlightNote = (text: string) => void;

export class Plane {
  readonly position = new THREE.Vector3();
  yaw = PLANE_HOME.yaw;
  pitch = 0;
  roll = 0;
  speed = 0;
  /** 0…1 */
  throttle = 0;
  onWater = true;
  climb = 0;
  firstPerson = false;
  warning = '';
  readonly group = new THREE.Group();
  private models: Partial<Record<LookName, THREE.Group>> = {};
  private shown: THREE.Group | null = null;
  private input: Explorer;
  private blocked: (x: number, z: number, r: number) => boolean;
  private note: FlightNote;
  private distance = 17;
  private lastYaw = 0;
  private steeredAt = -10;
  private clock = 0;
  private settled = false;

  constructor(input: Explorer, blocked: (x: number, z: number, r: number) => boolean, note: FlightNote) {
    this.input = input;
    this.blocked = blocked;
    this.note = note;
    this.home();
  }

  home(): void {
    this.position.set(PLANE_HOME.spot[0], 0, PLANE_HOME.spot[1]);
    this.yaw = PLANE_HOME.yaw;
    this.pitch = this.roll = this.speed = this.throttle = this.climb = 0;
    this.onWater = true;
  }

  setLook(name: LookName): void {
    if (!this.models[name]) {
      this.models[name] = planeModel(name);
      this.group.add(this.models[name] as THREE.Group);
    }
    for (const [key, m] of Object.entries(this.models)) m.visible = key === name;
    this.shown = this.models[name] as THREE.Group;
  }

  get airborne(): boolean { return !this.onWater; }

  get forward(): THREE.Vector3 {
    return new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  /** someone has climbed out: the plane stops where it is */
  leave(): void {
    this.speed = 0;
    this.throttle = 0;
  }

  board(): void {
    this.input.yaw = this.lastYaw = this.yaw;
    this.input.pitch = -0.18;
    this.steeredAt = -10;
    this.settled = false;
  }

  zoom(delta: number): void { this.distance = THREE.MathUtils.clamp(this.distance + delta * 0.01, 8, 45); }

  /** can the floats be here on the water? */
  private floats(x: number, z: number): boolean {
    if (x < BOUNDS.minX + 300 || x > BOUNDS.maxX - 300 || z < BOUNDS.minZ + 300 || z > BOUNDS.maxZ - 300) return false;
    return [[0, -2.8], [0, 1.6], [-1.3, -0.6], [1.3, -0.6]].every(([lx, lz]) => {
      const px = x + lx * Math.cos(this.yaw) + lz * Math.sin(this.yaw), pz = z - lx * Math.sin(this.yaw) + lz * Math.cos(this.yaw);
      return heightAt(px, pz) < -0.8 && !this.blocked(px, pz, 0.4);
    });
  }

  update(dt: number, piloted: boolean): void {
    this.clock += dt;
    const k = this.input;
    const key = (...c: string[]) => (piloted ? k.down(...c) : 0);
    const power = key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown');
    const side = key('KeyA', 'ArrowLeft') - key('KeyD', 'ArrowRight');
    const up = key('Space') - key('KeyC', 'KeyQ');
    const boost = key('ShiftLeft', 'ShiftRight') === 1;
    this.throttle = THREE.MathUtils.clamp(this.throttle + power * dt * 0.7, 0, 1);
    if (!piloted && this.onWater) this.throttle = 0;
    this.warning = '';
    const p = this.position;
    const ease = (v: number, target: number, rate: number) => v + (target - v) * (1 - Math.exp(-dt * rate));

    if (this.onWater) {
      const target = this.throttle * (boost ? 34 : 30);
      this.speed = ease(this.speed, target, target > this.speed ? 0.55 : 0.9);
      this.yaw += side * 0.75 * Math.min(1, this.speed / 5 + 0.25) * dt;
      this.pitch = ease(this.pitch, Math.min(this.speed / TAKEOFF, 1) * 0.05, 3);
      this.roll = ease(this.roll, 0, 4);
      const nx = p.x - Math.sin(this.yaw) * this.speed * dt, nz = p.z - Math.cos(this.yaw) * this.speed * dt;
      if (this.floats(nx, nz)) p.set(nx, 0, nz);
      else if (this.speed > 0.5) {
        this.speed = 0;
        this.throttle = 0;
        this.note('The floats touched the shallows. Turn back to open water.');
      }
      if (up > 0 && this.speed >= TAKEOFF) {
        this.onWater = false;
        this.climb = 3;
        this.pitch = 0.12;
        p.y = 1.2;
        this.note('Airborne. Space and C pitch, A and D bank.');
      } else if (up > 0 && this.speed > 4 && this.speed < TAKEOFF) this.warning = `Take-off speed is ${Math.round(TAKEOFF * 3.6)} km/h`;
      return;
    }

    // in the air
    this.roll = ease(this.roll, side * 0.72, 2.2);
    let wanted = up * 0.38;
    if (this.speed < STALL) wanted = -0.32;
    this.pitch = ease(this.pitch, wanted, 1.5);
    this.yaw += this.roll * 0.85 * dt * Math.min(1, this.speed / 30);
    const target = 28 + this.throttle * 42 + (boost ? 16 : 0);
    this.speed = ease(this.speed, target, 0.45) - Math.sin(this.pitch) * 9.8 * dt * 0.55;
    this.speed = Math.max(this.speed, 8);
    // keep inside the map: a gentle turn back towards the middle
    const margin = 1500;
    if (p.x < BOUNDS.minX + margin || p.x > BOUNDS.maxX - margin || p.z < BOUNDS.minZ + margin || p.z > BOUNDS.maxZ - margin) {
      const home = Math.atan2(p.x - (BOUNDS.minX + BOUNDS.maxX) / 2, p.z - (BOUNDS.minZ + BOUNDS.maxZ) / 2);
      this.yaw += Math.atan2(Math.sin(home - this.yaw), Math.cos(home - this.yaw)) * dt * 0.8;
      this.warning = 'Edge of the map: turning back';
    }
    const v = this.forward.multiplyScalar(this.speed);
    // power holds the height: little power and the plane sinks gently, full power and it climbs
    v.y += (this.throttle - 0.45) * 6;
    if (this.speed < STALL) v.y -= 4;
    p.addScaledVector(v, dt);
    this.climb = v.y;
    if (p.y > CEILING) { p.y = CEILING; this.pitch = Math.min(this.pitch, 0); }

    const ground = heightAt(p.x, p.z);
    const ahead = heightAt(p.x - Math.sin(this.yaw) * this.speed * 4, p.z - Math.cos(this.yaw) * this.speed * 4);
    if (Math.max(ground, ahead) > p.y - 45 && Math.max(ground, ahead) > 0) this.warning = 'Pull up!';
    // over water the floats only touch down while sinking; land is hit either way
    if (p.y < Math.max(ground, 0) + 0.3 && (ground > 0 || this.climb <= 0)) {
      if (ground < -1.5 && this.floats(p.x, p.z)) {
        const gentle = this.climb > -8 && this.speed < 55 && Math.abs(this.roll) < 0.45;
        this.onWater = true;
        p.y = 0;
        this.pitch = 0;
        this.roll = 0;
        this.speed *= gentle ? 0.75 : 0.3;
        this.note(gentle ? 'A smooth landing on the lake.' : 'Splash! A hard landing.');
      } else {
        this.note('The plane hit the ground. It has been put back on the water at the bay.');
        this.home();
      }
    }
  }

  /** draws the plane where it is */
  pose(): void {
    const m = this.shown;
    if (!m) return;
    const bob = this.onWater ? Math.sin(this.clock * 1.3) * 0.05 : 0;
    m.position.set(this.position.x, this.position.y + bob, this.position.z);
    m.rotation.set(this.pitch, this.yaw, this.roll);
    const prop = m.getObjectByName('prop');
    if (prop) prop.rotation.z += (this.throttle * 50 + (this.speed > 1 ? 8 : 0)) * 0.016;
    m.visible = !this.firstPerson;
  }

  /** the chase camera, or the cockpit */
  frame(camera: THREE.PerspectiveCamera, dt: number): void {
    const k = this.input;
    if (Math.abs(k.yaw - this.lastYaw) > 1e-5) this.steeredAt = this.clock;
    if (this.clock - this.steeredAt > 1.4) {
      const behind = Math.atan2(Math.sin(this.yaw - k.yaw), Math.cos(this.yaw - k.yaw));
      k.yaw += behind * (1 - Math.exp(-dt * 2.6));
      k.pitch += (-0.16 - this.pitch * 0.6 - k.pitch) * (1 - Math.exp(-dt * 1.5));
    }
    this.lastYaw = k.yaw;
    const p = this.position;
    if (this.firstPerson) {
      const f = this.forward;
      camera.position.set(p.x + f.x * 1.2, p.y + 2.35, p.z + f.z * 1.2);
      camera.rotation.set(this.pitch + (k.pitch + 0.18) * 0.5, k.yaw, this.roll);
      this.settled = false;
      return;
    }
    const focus = new THREE.Vector3(p.x, p.y + 2.2, p.z);
    const pitch = THREE.MathUtils.clamp(k.pitch, -1.2, 0.4);
    const spot = focus.clone().add(new THREE.Vector3(Math.sin(k.yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(k.yaw) * Math.cos(pitch)).multiplyScalar(this.distance));
    spot.y = Math.max(spot.y, heightAt(spot.x, spot.z) + 2, 0.8);
    if (this.settled) camera.position.lerp(spot, 1 - Math.exp(-dt * 7));
    else camera.position.copy(spot);
    this.settled = true;
    camera.up.set(0, 1, 0);
    camera.lookAt(focus);
  }
}
