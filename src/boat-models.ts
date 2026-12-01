// The kayak and the wooden motorboat, built once per look. Bow towards +z, waterline at y = 0.
import * as THREE from 'three';
import { Builder, SURFACE } from './kit.ts';
import type { Look } from './theme.ts';

export type BoatKind = 'kayak' | 'boat';

/** a hull outline pointed at the bow, filled downwards from y = 0 */
function slab(length: number, beam: number, depth: number, pointedStern: boolean): THREE.BufferGeometry {
  const h = length / 2, w = beam / 2;
  const s = new THREE.Shape();
  s.moveTo(0, h);
  s.quadraticCurveTo(w * 1.22, h * 0.4, w, -h * 0.4);
  if (pointedStern) {
    s.quadraticCurveTo(w * 0.75, -h * 0.85, 0, -h);
    s.quadraticCurveTo(-w * 0.75, -h * 0.85, -w, -h * 0.4);
  } else {
    s.lineTo(w * 0.78, -h);
    s.lineTo(-w * 0.78, -h);
    s.lineTo(-w, -h * 0.4);
  }
  s.quadraticCurveTo(-w * 1.22, h * 0.4, 0, h);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).rotateX(Math.PI / 2);
}

export function boatModel(kind: BoatKind, look: Look): THREE.Mesh {
  const G = look.gear, S = look.site;
  const b = new Builder();
  if (kind === 'kayak') {
    b.add(slab(4.0, 0.82, 0.34, true), G.kayak, [0, 0.24, 0])
      .add(slab(3.5, 0.62, 0.05, true), G.flagStripe, [0, 0.265, 0])
      .add(slab(3.3, 0.54, 0.05, true), G.kayak, [0, 0.28, 0])
      // cockpit with a dark well and a seat back
      .add(new THREE.CylinderGeometry(0.31, 0.31, 0.07, 18).scale(1, 1, 1.55), S.door, [0, 0.3, -0.15])
      .box([0.4, 0.24, 0.07], S.door, [0, 0.42, -0.62], [-0.2, 0, 0]);
  } else {
    // an open wooden lake boat: dark hull, pale gunwale, a plank floor and benches
    b.add(slab(5.2, 1.9, 0.62, false), G.boatTrim, [0, 0.34, 0], undefined, SURFACE.planks)
      .add(slab(5.32, 2.0, 0.12, false), G.boat, [0, 0.45, 0])
      .add(slab(4.5, 1.5, 0.05, false), S.plankDark, [0, 0.462, -0.12], undefined, SURFACE.planks)
      .box([1.55, 0.09, 0.36], G.boat, [0, 0.66, 0.75], undefined, SURFACE.planks)
      .box([1.5, 0.09, 0.36], G.boat, [0, 0.66, -1.45], undefined, SURFACE.planks)
      .box([1.5, 0.2, 0.08], G.boatTrim, [0, 0.54, 0.75])
      .box([1.45, 0.2, 0.08], G.boatTrim, [0, 0.54, -1.45])
      .box([0.5, 0.1, 0.5], G.boat, [0, 0.52, 1.85])
      // the outboard motor and its tiller
      .box([0.34, 0.42, 0.34], S.door, [0, 0.78, -2.72])
      .box([0.38, 0.09, 0.38], G.flag, [0, 1.02, -2.72])
      .box([0.1, 0.95, 0.12], S.door, [0, 0.18, -2.76])
      .beam([0, 0.92, -2.6], [0.24, 0.98, -1.95], 0.035, S.door)
      .beam([0, 0.45, 2.45], [0, 0.82, 2.55], 0.04, S.timber);
  }
  const mesh = b.mesh(look);
  // shadows are drawn once when a look is built, so a moving boat must not cast one
  mesh.castShadow = false;
  return mesh;
}

/** the double-bladed paddle, its shaft along x */
export function paddleModel(colour: string, shaft: string): THREE.Group {
  const group = new THREE.Group();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.05, 6).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: shaft }));
  group.add(rod);
  const blade = new THREE.MeshLambertMaterial({ color: colour });
  for (const side of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8).scale(0.26, 0.1, 0.018), blade);
    b.position.x = side * 1.12;
    group.add(b);
  }
  return group;
}
