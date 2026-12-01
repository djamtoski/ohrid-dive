// Reads the keys and the mouse. Three ways to look around: click the view to capture
// the mouse (it then steers the camera directly, Esc lets go), drag, or rest the
// cursor near the left or right edge to turn that way. Also the free camera: keys to
// move, and gliding jumps to named viewpoints. The diver (diver.ts) reads the same input.
import * as THREE from 'three';
import { at, PHOTO_TURN, type XZ } from './site.ts';
import { LANDMARKS } from './lake.ts';
import { BOUNDS, heightAt } from './terrain.ts';

export interface View { x: number; y: number; z: number; heading: number; pitch: number }

/** from one point to another: the camera's place, compass heading and tilt */
function look(from: [XZ, number], to: [XZ, number]): View {
  const [[x, z], y] = from, [[tx, tz], ty] = to;
  const heading = ((Math.atan2(tx - x, z - tz) * 180) / Math.PI + 360) % 360;
  const pitch = (Math.atan2(ty - y, Math.hypot(tx - x, tz - z)) * 180) / Math.PI;
  return { x, y, z, heading, pitch };
}

// compass bearing of the top of the photo
const facing = (((-PHOTO_TURN * 180) / Math.PI) % 360 + 360) % 360;

export const VIEWS: Record<string, View> = {
  // the same framing as the aerial photograph
  aerial: { x: at(750, 500)[0], y: 242, z: at(750, 500)[1], heading: facing, pitch: -89 },
  // the village from out on the water, looking north with the Gradishte hill on the left
  lake: { x: -22, y: 4.0, z: 72, heading: 7, pitch: 3.5 },
  walkway: look([at(932, 606), 3.4], [at(640, 520), 1.6]),
  waterline: { x: -17, y: 0.02, z: 34, heading: 24, pitch: 1 },
  under: look([at(770, 722), -2.4], [at(690, 590), -1.2]),
  shallows: look([at(735, 868), -0.9], [at(712, 760), -2.2]),
  deep: look([at(250, 262), -14.6], [at(298, 298), -15.4]),
  // Kaneo's church on its cliff, seen from the water below
  kaneo: look([[LANDMARKS.kaneo[0] - 95, LANDMARKS.kaneo[1] + 150], 9], [LANDMARKS.kaneo, 28]),
  // St. Naum from the lake to its north-west
  naum: look([[LANDMARKS.naum[0] - 170, LANDMARKS.naum[1] - 150], 16], [LANDMARKS.naum, 6]),
  // the whole lake from high in the south
  overview: { x: -5200, y: 9500, z: 23000, heading: 352, pitch: -24 },
};

const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyQ', 'KeyE', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];

export class Explorer {
  yaw = 0;
  pitch = 0;
  /** called when the person steers, so no named viewpoint applies any more */
  onSteer = () => {};
  /** set while the diver is being steered; the wheel then belongs to the diver */
  wheelTaken: ((delta: number) => void) | null = null;
  private keys = new Set<string>();
  private velocity = new THREE.Vector3();
  private glide: { from: View; to: View; t: number } | null = null;
  private camera: THREE.PerspectiveCamera;
  private surface: HTMLElement;
  /** -1…1: how far into the left (negative) or right edge the cursor rests */
  private edge = 0;
  private dragging = false;
  /** called when the mouse is captured or let go */
  onCapture: (captured: boolean) => void = () => {};
  /** called when the browser refuses to capture the mouse */
  onCaptureRefused: () => void = () => {};

  constructor(camera: THREE.PerspectiveCamera, surface: HTMLElement) {
    this.camera = camera;
    camera.rotation.order = 'YXZ';

    addEventListener('keydown', (e) => {
      if (!MOVE_KEYS.includes(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLButtonElement && e.code === 'Space') return;
      this.keys.add(e.code);
      this.glide = null;
      this.onSteer();
      e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    this.surface = surface;
    let last: { x: number; y: number } | null = null;
    let travelled = 0;
    const turnBy = (dx: number, dy: number, rate: number) => {
      // the mouse right turns the view right, the mouse down looks down
      this.yaw -= dx * rate;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * rate, -1.45, 1.45);
      this.glide = null;
      this.onSteer();
    };
    surface.addEventListener('pointerdown', (e) => {
      if (this.captured) return;
      last = { x: e.clientX, y: e.clientY };
      travelled = 0;
      this.dragging = true;
      this.edge = 0;
      surface.setPointerCapture(e.pointerId);
      this.glide = null;
    });
    surface.addEventListener('pointermove', (e) => {
      if (this.captured) return turnBy(e.movementX, e.movementY, 0.0024);
      if (last) {
        travelled += Math.abs(e.clientX - last.x) + Math.abs(e.clientY - last.y);
        turnBy(e.clientX - last.x, e.clientY - last.y, 0.0035);
        last = { x: e.clientX, y: e.clientY };
        return;
      }
      if (e.pointerType !== 'mouse') return;
      // resting near the left or right edge turns the view
      const width = surface.clientWidth, zone = Math.max(40, width * 0.07);
      const x = e.clientX - surface.getBoundingClientRect().left;
      this.edge = x < zone ? -(1 - x / zone) : x > width - zone ? 1 - (width - x) / zone : 0;
      surface.style.cursor = this.edge < 0 ? 'w-resize' : this.edge > 0 ? 'e-resize' : '';
    });
    const release = (e: PointerEvent) => {
      // a click without dragging captures the mouse for mouse look
      if (last && travelled < 5 && e.type === 'pointerup' && e.pointerType === 'mouse') surface.requestPointerLock?.();
      last = null;
      this.dragging = false;
    };
    surface.addEventListener('pointerup', release);
    surface.addEventListener('pointercancel', release);
    surface.addEventListener('pointerleave', () => { this.edge = 0; surface.style.cursor = ''; });
    document.addEventListener('pointerlockerror', () => this.onCaptureRefused());
    document.addEventListener('pointerlockchange', () => {
      this.edge = 0;
      surface.style.cursor = '';
      this.onCapture(this.captured);
    });
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.wheelTaken) { this.wheelTaken(e.deltaY); return; }
      this.glide = null;
      this.onSteer();
      camera.position.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -THREE.MathUtils.clamp(e.deltaY, -200, 200) * 0.02);
    }, { passive: false });
  }

  get captured(): boolean { return document.pointerLockElement === this.surface; }

  release(): void { if (this.captured) document.exitPointerLock(); }

  /** turns the view while the cursor rests at an edge; called every frame in every mode */
  look(dt: number): void {
    if (this.captured || this.dragging || this.edge === 0) return;
    const strength = Math.sign(this.edge) * Math.pow(Math.abs(this.edge), 1.4);
    this.yaw -= strength * 2.0 * dt;
    this.glide = null;
    this.onSteer();
  }

  /** 1 if any of these keys is held, otherwise 0 */
  down(...codes: string[]): number { return codes.some((c) => this.keys.has(c)) ? 1 : 0; }

  /** compass degrees */
  get heading(): number { return (((-this.yaw * 180) / Math.PI) % 360 + 360) % 360; }

  current(): View {
    const p = this.camera.position;
    return { x: p.x, y: p.y, z: p.z, heading: this.heading, pitch: (this.pitch * 180) / Math.PI };
  }

  jump(to: View, instant = false): void {
    this.velocity.set(0, 0, 0);
    this.glide = { from: this.current(), to, t: instant ? 1 : 0 };
    if (instant) this.update(0);
  }

  update(dt: number): void {
    const p = this.camera.position;
    if (this.glide) {
      const g = this.glide;
      g.t = Math.min(1, g.t + dt / 2.4);
      const k = g.t * g.t * (3 - 2 * g.t);
      const mix = (a: number, b: number) => a + (b - a) * k;
      const swing = ((g.to.heading - g.from.heading + 540) % 360) - 180;
      p.set(mix(g.from.x, g.to.x), mix(g.from.y, g.to.y), mix(g.from.z, g.to.z));
      this.yaw = (-(g.from.heading + swing * k) * Math.PI) / 180;
      this.pitch = (mix(g.from.pitch, g.to.pitch) * Math.PI) / 180;
      if (g.t >= 1) this.glide = null;
    } else {
      const down = (...codes: string[]) => this.down(...codes);
      this.yaw += (down('ArrowLeft') - down('ArrowRight')) * dt * 1.6;
      const forward = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown');
      const strafe = down('KeyD') - down('KeyA');
      const rise = down('Space', 'KeyE') - down('KeyC', 'KeyQ');
      const wish = new THREE.Vector3(strafe, 0, -forward).applyEuler(this.camera.rotation);
      wish.y += rise;
      // slow and floaty under water, quicker in the air
      const under = p.y < 0;
      const pace = (under ? 3.2 : 9 + Math.min(Math.max(0, p.y), 3000) * 0.4) * (down('ShiftLeft', 'ShiftRight') ? 2.8 : 1);
      if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(pace);
      this.velocity.lerp(wish, 1 - Math.exp(-dt * (under ? 2.6 : 5)));
      p.addScaledVector(this.velocity, dt);
    }
    p.x = THREE.MathUtils.clamp(p.x, BOUNDS.minX - 8000, BOUNDS.maxX + 8000);
    p.z = THREE.MathUtils.clamp(p.z, BOUNDS.minZ - 8000, BOUNDS.maxZ + 14000);
    p.y = THREE.MathUtils.clamp(Math.max(p.y, heightAt(p.x, p.z) + 0.7), -300, 12000);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}
