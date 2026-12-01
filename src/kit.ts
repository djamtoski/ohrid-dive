// Shared model-making tools: a builder that merges coloured solids, and one material
// that draws thatch, planks, stonework, clay and ground texture from world position,
// so the app needs no image files.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Look } from './theme.ts';

export type Vec = [number, number, number];

export const SURFACE = { plain: 0, thatch: 1, planks: 2, stone: 3, clay: 4, ground: 5, glow: 6 } as const;

/** 0 by day, 1 at night: windows and lanterns marked SURFACE.glow light up */
export const NIGHT = { value: 0 };

const glslDetail = /* glsl */ `
float kHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float kNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(kHash(i), kHash(i + vec3(1, 0, 0)), f.x), mix(kHash(i + vec3(0, 1, 0)), kHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(kHash(i + vec3(0, 0, 1)), kHash(i + vec3(1, 0, 1)), f.x), mix(kHash(i + vec3(0, 1, 1)), kHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// fades a pattern out once it gets finer than a pixel
float kSharp(float frequency) { return 1.0 - smoothstep(0.35, 0.9, length(fwidth(vKitPos)) * frequency); }

float surfaceShade(float kind) {
  if (kind < 0.5 || kind > 5.5) return 1.0;
  if (kind < 1.5) {
    // reed bundles: streaks running down the slope, in rough courses
    float straw = kNoise(vec3(vKitPos.x * 11.0, vKitPos.y * 1.6, vKitPos.z * 11.0));
    float course = fract(vKitPos.y * 2.6 + kNoise(vKitPos * 2.1) * 0.7);
    return 1.0 + (straw - 0.5) * 0.75 * kSharp(11.0) - smoothstep(0.3, 0.0, course) * 0.28 * kSharp(2.6)
      + (kNoise(vKitPos * 0.9) - 0.5) * 0.35;
  }
  if (kind < 2.5) {
    // weathered boards with dark gaps
    float across = dot(vKitPos.xz, vec2(0.857, 0.515)) * 3.3;
    float board = kHash(vec3(floor(across), 3.0, 1.0));
    float gap = smoothstep(0.09, 0.02, fract(across));
    return 1.0 + ((board - 0.5) * 0.28 - gap * 0.45) * kSharp(3.3) + (kNoise(vKitPos * 7.0) - 0.5) * 0.18 * kSharp(7.0);
  }
  if (kind < 3.5) {
    // rubble masonry: irregular blocks with mortar between
    vec3 q = vKitPos * vec3(2.1, 3.2, 2.1) + vec3(kNoise(vKitPos * 2.3) * 0.7);
    float block = kHash(floor(q));
    vec3 edge = min(fract(q), 1.0 - fract(q));
    float mortar = smoothstep(0.12, 0.03, edge.y);
    return 1.0 + ((block - 0.5) * 0.55 + mortar * 0.22) * kSharp(3.2) + (kNoise(vKitPos * 0.7) - 0.5) * 0.22;
  }
  if (kind < 4.5) {
    float wattle = sin(vKitPos.y * 38.0) * 0.5 + 0.5;
    return 1.0 + (kNoise(vKitPos * 3.4) - 0.5) * 0.34 - wattle * 0.09 * kSharp(6.0);
  }
  // open ground: tufts, stones and bare patches at three sizes
  return 1.0 + (kNoise(vKitPos * 0.45) - 0.5) * 0.3 + (kNoise(vKitPos * 1.7) - 0.5) * 0.36 * kSharp(1.7)
    + (kNoise(vKitPos * 5.5) - 0.5) * 0.3 * kSharp(5.5);
}`;

export function surfaceMaterial(look: Look, options: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, ...options });
  const strength = { value: look.detail };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = strength;
    shader.uniforms.uNight = NIGHT;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSurface;\nvarying float vSurface;\nvarying vec3 vKitPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = aSurface;\nvKitPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uDetail, uNight;\nvarying float vSurface;\nvarying vec3 vKitPos;\n${glslDetail}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, surfaceShade(floor(vSurface + 0.5)), uDetail);')
      .replace('#include <opaque_fragment>', 'if (vSurface > 5.5) outgoingLight += vec3(1.0, 0.72, 0.38) * uNight * 1.6;\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'kit-surface';
  return material;
}

/** Collects coloured solids and merges them into one mesh (one draw call). */
export class Builder {
  private parts: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, colour: string, at: Vec = [0, 0, 0], turn: Vec = [0, 0, 0], surface: number = SURFACE.plain): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.deleteAttribute('uv');
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(...at),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    ));
    const c = new THREE.Color(colour);
    const count = g.getAttribute('position').count;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colours, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setAttribute('aSurface', new THREE.BufferAttribute(new Float32Array(count).fill(surface), 1));
    this.parts.push(g);
    return this;
  }

  box(size: Vec, colour: string, at: Vec, turn?: Vec, surface?: number): this {
    return this.add(new THREE.BoxGeometry(...size), colour, at, turn, surface);
  }

  cylinder(rTop: number, rBottom: number, h: number, colour: string, at: Vec, turn?: Vec, sides = 8, surface?: number): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, sides), colour, at, turn, surface);
  }

  /** a thin round or square member from one point to another */
  beam(from: Vec, to: Vec, radius: number, colour: string, sides = 5): this {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const length = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(radius, radius, length, sides);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    const middle = a.add(b).multiplyScalar(0.5);
    return this.add(g, colour, [middle.x, middle.y, middle.z]);
  }

  mesh(look: Look): THREE.Mesh {
    const mesh = new THREE.Mesh(mergeGeometries(this.parts), surfaceMaterial(look));
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

/** A flat list of corner points, three per triangle, as a geometry. */
export function triangles(points: Vec[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  g.computeVertexNormals();
  return g;
}
