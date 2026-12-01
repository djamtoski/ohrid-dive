// What lives and drifts under water: weeds, stones, sponges, fish, specks and breath bubbles.
import * as THREE from 'three';
import { VIEWS } from './controls.ts';
import { fbm, seeded } from './noise.ts';
import { at } from './site.ts';
import { heightAt, shoreDistance } from './terrain.ts';
import type { Look } from './theme.ts';

// reseeded for every look, so creatures sit in the same places in both
let rand = seeded(77);
const dummy = new THREE.Object3D();
const colour = new THREE.Color();
const clock = { value: 0 };

function weeds(look: Look): THREE.InstancedMesh {
  const blade = new THREE.PlaneGeometry(0.16, 1, 1, 6).translate(0, 0.5, 0);
  const p = blade.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) * 0.85) + Math.sin(p.getY(i) * 7) * 0.035);
  blade.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float seat = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.45;
        float bend = position.y * position.y;
        transformed.x += sin(uTime * 1.1 + seat + position.y * 2.2) * 0.24 * bend;
        transformed.z += cos(uTime * 0.8 + seat) * 0.16 * bend;`);
  };

  const count = 5200;
  const mesh = new THREE.InstancedMesh(blade, material, count);
  let placed = 0;
  for (let tries = 0; placed < count && tries < 14000; tries++) {
    const x = -125 + rand() * 210, z = -105 + rand() * 215;
    if (fbm(x * 0.07, z * 0.07) < 0.06) continue;
    const bed = heightAt(x, z);
    if (bed > -1.1 || bed < -17) continue;
    for (let i = 0; i < 14 && placed < count; i++, placed++) {
      const bx = x + (rand() - 0.5) * 1.9, bz = z + (rand() - 0.5) * 1.9;
      const by = heightAt(bx, bz);
      dummy.position.set(bx, by - 0.05, bz);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(0.7 + rand() * 0.8, Math.min(0.4 + rand() * 1.7, -by * 0.75), 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      mesh.setColorAt(placed, colour.set(look.nature.weeds[Math.floor(rand() * look.nature.weeds.length)]));
    }
  }
  mesh.count = placed;
  mesh.frustumCulled = false;
  return mesh;
}

function scatter(geometry: THREE.BufferGeometry, count: number, colours: string[],
  pick: () => { x: number; z: number; s: [number, number, number]; lift: number }): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ flatShading: true }), count);
  for (let i = 0; i < count; i++) {
    const { x, z, s, lift } = pick();
    dummy.position.set(x, heightAt(x, z) + lift, z);
    dummy.rotation.set(rand() * 0.5, rand() * 6.28, rand() * 0.5);
    dummy.scale.set(...s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, colour.set(colours[i % colours.length]));
  }
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

function stones(look: Look): THREE.InstancedMesh {
  const rock = new THREE.IcosahedronGeometry(1, 1);
  const p = rock.getAttribute('position');
  // a corner is shared by several faces, so each dent depends only on where the corner is
  for (let i = 0; i < p.count; i++) {
    const k = 1 + fbm(p.getX(i) * 2.3 + p.getZ(i) * 1.1, p.getY(i) * 2.7 - p.getZ(i), 2) * 0.38;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  rock.computeVertexNormals();
  return scatter(rock, 1500, look.nature.rocks, () => {
    let x = 0, z = 0;
    const alongShore = rand() < 0.35;
    for (let tries = 0; tries < 200; tries++) {
      x = -150 + rand() * 290;
      z = -160 + rand() * 310;
      const d = shoreDistance(x, z);
      const wanted = alongShore ? d > -4 && d < 0.6 : d <= -7;
      // leave open water around the viewpoints
      if (wanted && !Object.values(VIEWS).some((v) => Math.hypot(v.x - x, v.z - z) < 7)) break;
    }
    const size = alongShore ? 0.12 + rand() * 0.4 : 0.15 + Math.pow(rand(), 3) * 1.6;
    return { x, z, s: [size, size * (0.5 + rand() * 0.4), size * (0.8 + rand() * 0.5)], lift: size * 0.15 };
  });
}

/** Round green sponges in colonies along the drop-off (placed for the picture, not surveyed). */
function sponges(look: Look): THREE.InstancedMesh {
  const colonies = [[292, 292], [245, 335], [335, 252], [215, 392], [378, 225], [305, 305]].map(([u, v]) => at(u, v));
  let n = 0;
  return scatter(new THREE.IcosahedronGeometry(1, 2), 150, look.nature.sponge, () => {
    const [cx, cz] = colonies[n++ % colonies.length];
    const x = cx + (rand() - 0.5) * 6, z = cz + (rand() - 0.5) * 6;
    const size = 0.16 + rand() * 0.34;
    return { x, z, s: [size, size * 0.85, size], lift: size * 0.55 };
  });
}

function fishShape(): THREE.BufferGeometry {
  // points along +z: nose, four around the widest part, the tail root, two tail tips
  const nose = [0, 0, 0.5], top = [0, 0.14, 0.08], bottom = [0, -0.11, 0.08];
  const left = [-0.07, 0, 0.08], right = [0.07, 0, 0.08], root = [0, 0, -0.3];
  const upper = [0, 0.15, -0.52], lower = [0, -0.15, -0.52];
  const faces = [
    nose, top, left, nose, right, top, nose, left, bottom, nose, bottom, right,
    root, left, top, root, top, right, root, bottom, left, root, right, bottom,
    root, upper, lower,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(faces.flat(), 3));
  g.computeVertexNormals();
  return g;
}

interface Fish { school: number; angle: number; radius: number; height: number; size: number; sway: number }

function fishSchools(look: Look) {
  // [photo u, photo v, depth, orbit radius in metres, speed, number, size]
  const schools = [
    [690, 585, 2.2, 8, 0.45, 60, 0.4], [610, 765, 2.5, 7, -0.4, 70, 0.46], [868, 735, 1.4, 5, 0.32, 40, 0.4],
    [455, 520, 8.5, 11, -0.24, 55, 0.68], [585, 722, 2.4, 4.5, 0.3, 4, 0.75], [312, 268, 14.2, 4, 0.2, 5, 0.75],
  ];
  const fish: Fish[] = [];
  schools.forEach((s, school) => {
    for (let i = 0; i < s[5]; i++) {
      fish.push({
        school, angle: rand() * 1.5 + (s[5] < 6 ? i * 1.6 : 0), radius: (rand() - 0.5) * s[3] * 0.55,
        height: (rand() - 0.5) * 1.7, size: s[6] * (0.75 + rand() * 0.5), sway: rand() * 6.28,
      });
    }
  });
  const material = new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(fishShape(), material, fish.length);
  fish.forEach((f, i) => mesh.setColorAt(i, colour.set(look.nature.fish[f.school % look.nature.fish.length])));
  mesh.frustumCulled = false;

  const update = (time: number) => {
    fish.forEach((f, i) => {
      const [u, v, depth, orbit, speed] = schools[f.school];
      const [cx, cz] = at(u, v);
      const a = f.angle + time * speed * (6 / orbit) * 0.5;
      const r = orbit + f.radius + Math.sin(time * 0.7 + f.sway) * 0.5;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r * 0.7;
      const y = Math.min(-0.4, Math.max(heightAt(x, z) + 0.5, -depth + f.height + Math.sin(time * 0.9 + f.sway) * 0.2));
      const turn = Math.sign(speed);
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, Math.atan2(-Math.sin(a) * turn, Math.cos(a) * 0.7 * turn) + Math.sin(time * 8 + f.sway) * 0.1, 0);
      dummy.scale.setScalar(f.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, update };
}

/** Points drawn over the finished picture; they hide themselves behind solid things. */
function dotMaterial(depth: THREE.DepthTexture, viewport: THREE.Vector2, ring: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDepth: { value: depth }, viewport: { value: viewport }, ring: { value: ring },
      tint: { value: new THREE.Color('#effcfd') },
    },
    vertexShader: /* glsl */ `
      attribute float size;
      uniform vec2 viewport;
      varying float vFade, vWorldY;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec4 view = viewMatrix * world;
        vWorldY = world.y;
        vFade = (1.0 - smoothstep(5.0, 15.0, -view.z)) * smoothstep(0.35, 1.2, -view.z);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(size * viewport.y / max(-view.z, 0.1), 1.0, 40.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform vec2 viewport;
      uniform float ring;
      uniform vec3 tint;
      varying float vFade, vWorldY;
      void main() {
        if (vWorldY > -0.05 || texture2D(tDepth, gl_FragCoord.xy / viewport).x < gl_FragCoord.z) discard;
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float shape = mix(1.0 - smoothstep(0.4, 1.0, r),
          max(smoothstep(0.55, 0.85, r), 1.0 - smoothstep(0.1, 0.3, length(gl_PointCoord - vec2(0.36)) * 2.0)), ring);
        gl_FragColor = vec4(tint, shape * vFade * mix(0.42, 0.8, ring));
        #include <colorspace_fragment>
      }`,
  });
}

function pointCloud(count: number, size: () => number, material: THREE.ShaderMaterial) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(Float32Array.from({ length: count }, size), 1));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, positions, changed: () => { geometry.getAttribute('position').needsUpdate = true; } };
}

/** Everything on the lake bed, and the fish, in one look's colours. */
export function createCreatures(look: Look) {
  rand = seeded(77);
  const group = new THREE.Group();
  const school = fishSchools(look);
  group.add(weeds(look), stones(look), sponges(look), school.mesh);
  const update = (time: number) => {
    clock.value = time;
    school.update(time);
  };
  return { group, update };
}

/** Specks in the water and the diver's bubbles, drawn over the picture. */
export function createDrift(depth: THREE.DepthTexture, viewport: THREE.Vector2) {
  const dice = seeded(5);
  const overlay = new THREE.Scene();
  const BOX = 22;
  const specks = pointCloud(2200, () => 0.012 + dice() * 0.022, dotMaterial(depth, viewport, 0));
  const home = Float32Array.from({ length: specks.positions.length }, () => dice() * BOX);

  const bubbles = pointCloud(70, () => 0.02 + dice() * 0.06, dotMaterial(depth, viewport, 1));
  const age = new Float32Array(70).fill(99);
  bubbles.positions.fill(1000);
  let nextBreath = 2, next = 0;
  overlay.add(specks.points, bubbles.points);

  const ahead = new THREE.Vector3(), side = new THREE.Vector3();
  const wrap = (v: number) => ((v % BOX) + BOX) % BOX;

  /** mouth is the diver's position; without a diver the bubbles come from just below the camera */
  /** returns true on the frame the diver breathes out */
  function update(time: number, dt: number, camera: THREE.Camera, mouth?: THREE.Vector3): boolean {
    let breathed = false;
    const c = camera.position;
    for (let i = 0; i < home.length; i += 3) {
      const driftX = time * 0.07 + Math.sin(time * 0.3 + i) * 0.12;
      specks.positions[i] = c.x + wrap(home[i] + driftX - c.x) - BOX / 2;
      specks.positions[i + 1] = c.y + wrap(home[i + 1] - time * 0.03 - c.y) - BOX / 2;
      specks.positions[i + 2] = c.z + wrap(home[i + 2] + Math.cos(time * 0.2 + i) * 0.12 - c.z) - BOX / 2;
    }
    specks.changed();

    // the diver breathes out every few seconds, just below and ahead of the mask
    nextBreath -= dt;
    if ((mouth ? mouth.y < -0.55 : c.y < -0.6) && nextBreath <= 0) {
      nextBreath = 4.2 + dice();
      breathed = true;
      camera.getWorldDirection(ahead);
      side.set(-ahead.z, 0, ahead.x).normalize().multiplyScalar(0.55 * (dice() < 0.5 ? -1 : 1));
      const source = mouth ? mouth.clone() : new THREE.Vector3(c.x + ahead.x * 1.7 + side.x, c.y - 0.75, c.z + ahead.z * 1.7 + side.z);
      for (let i = 0; i < 18; i++) {
        const k = next++ % age.length;
        age[k] = -i * 0.05;
        bubbles.positions[k * 3] = source.x + (dice() - 0.5) * 0.25;
        bubbles.positions[k * 3 + 1] = source.y + (dice() - 0.5) * 0.2;
        bubbles.positions[k * 3 + 2] = source.z + (dice() - 0.5) * 0.25;
      }
    }
    for (let k = 0; k < age.length; k++) {
      age[k] += dt;
      if (age[k] < 0 || age[k] > 6) continue;
      bubbles.positions[k * 3] += Math.sin(time * 5 + k) * 0.12 * dt;
      bubbles.positions[k * 3 + 1] += (0.65 + (k % 5) * 0.08) * dt;
    }
    bubbles.changed();
    return breathed;
  }

  return { overlay, update };
}
