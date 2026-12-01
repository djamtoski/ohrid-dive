// The diver you see: built from simple solids, with swinging arms and legs.
// It faces -z, like the camera. Standing, its feet are at y = 0.
import * as THREE from 'three';
import { DIVER } from './theme.ts';

const CHEST = 1.15;

export type Stance = 'walk' | 'swim' | 'sit' | 'paddle';

export interface Pose {
  stance: Stance;
  /** how fast the diver is moving, metres per second */
  speed: number;
  /** swimming: 0 = lying level, positive = head up (radians). Paddling: how far the stroke has got. */
  tilt: number;
}

export function createAvatar() {
  const materials = new Map<string, THREE.MeshLambertMaterial>();
  const paint = (colour: string) => {
    let m = materials.get(colour);
    if (!m) materials.set(colour, (m = new THREE.MeshLambertMaterial({ color: colour })));
    return m;
  };
  const part = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, colour: string, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, paint(colour));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const capsule = (radius: number, length: number) => new THREE.CapsuleGeometry(radius, length, 4, 10);
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

  const root = new THREE.Group();
  const tilt = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = -CHEST;
  tilt.add(body);
  root.add(tilt);

  part(body, capsule(0.2, 0.36), DIVER.suit, 0, 1.18, 0);
  part(body, box(0.4, 0.09, 0.4), DIVER.gear, 0, 0.98, 0);
  part(body, box(0.07, 0.44, 0.42), DIVER.suitTrim, 0, 1.26, 0);
  part(body, new THREE.SphereGeometry(0.17, 14, 10), DIVER.suit, 0, 1.68, 0);
  part(body, new THREE.SphereGeometry(0.13, 12, 8), DIVER.skin, 0, 1.65, -0.07);
  part(body, box(0.24, 0.11, 0.07), DIVER.gear, 0, 1.69, -0.185);
  part(body, box(0.19, 0.075, 0.03), DIVER.glass, 0, 1.69, -0.22);
  part(body, new THREE.CylinderGeometry(0.022, 0.022, 0.34, 6), DIVER.gear, 0.17, 1.76, -0.1);
  // the air tank and its valve, on the back
  part(body, capsule(0.12, 0.4), DIVER.tank, 0, 1.22, 0.29);
  part(body, box(0.09, 0.08, 0.09), DIVER.boot, 0, 1.55, 0.29);

  const limb = (x: number, y: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    body.add(pivot);
    return pivot;
  };
  const legs = [-0.12, 0.12].map((x) => {
    const hip = limb(x, 0.92);
    part(hip, capsule(0.095, 0.66), DIVER.suit, 0, -0.42, 0);
    const boot = part(hip, box(0.17, 0.11, 0.3), DIVER.boot, 0, -0.87, -0.06);
    // fins trail on past the feet when swimming
    const fin = part(hip, box(0.2, 0.52, 0.045), DIVER.gear, 0, -1.1, -0.02);
    return { hip, boot, fin };
  });
  const arms = [-0.28, 0.28].map((x) => {
    const shoulder = limb(x, 1.42);
    part(shoulder, capsule(0.068, 0.5), DIVER.suit, 0, -0.3, 0);
    part(shoulder, new THREE.SphereGeometry(0.07, 8, 6), DIVER.skin, 0, -0.63, 0);
    return shoulder;
  });

  let phase = 0;
  let lean = 0;

  function pose(p: Pose, dt: number): void {
    const swimming = p.stance === 'swim';
    const target = swimming ? -Math.PI / 2 + p.tilt : 0;
    lean += (target - lean) * (1 - Math.exp(-dt * 7));
    tilt.rotation.x = lean;
    // standing, the chest is above the feet; swimming, the body turns about the chest
    tilt.position.y = swimming ? 0 : CHEST;
    phase += dt * (swimming ? 4 + p.speed * 2.2 : p.speed * 2.9);

    if (p.stance === 'sit' || p.stance === 'paddle') {
      legs.forEach((leg) => {
        leg.hip.rotation.x = 1.5;
        leg.boot.visible = true;
        leg.fin.visible = false;
      });
      arms.forEach((arm, i) => {
        const side = i === 0 ? -1 : 1;
        if (p.stance === 'paddle') {
          // the hands follow the paddle: one reaches forward and down as the other lifts
          arm.rotation.x = 0.95 + Math.sin(p.tilt) * side * 0.28 + Math.cos(p.tilt) * side * 0.2;
          arm.rotation.z = side * 0.12;
        } else {
          // one hand back on the tiller, one resting
          arm.rotation.x = i === 1 ? -0.55 : 0.5;
          arm.rotation.z = side * 0.14;
        }
      });
      lean = 0;
      tilt.rotation.x = 0;
      return;
    }

    const stride = swimming ? 0.22 + Math.min(p.speed, 3) * 0.1 : Math.min(p.speed / 3.2, 1.4) * 0.55;
    legs.forEach((leg, i) => {
      leg.hip.rotation.x = Math.sin(phase + i * Math.PI) * stride;
      leg.boot.visible = !swimming;
      leg.fin.visible = swimming;
    });
    arms.forEach((arm, i) => {
      const side = i === 0 ? -1 : 1;
      if (swimming) {
        arm.rotation.x = Math.sin(phase * 0.5) * 0.18;
        arm.rotation.z = side * (0.34 + Math.sin(phase * 0.5 + 1) * 0.22);
      } else {
        arm.rotation.x = -Math.sin(phase + i * Math.PI) * stride * 0.8;
        arm.rotation.z = side * 0.1;
      }
    });
  }

  return { root, pose };
}
