// Two passes. First the scene is drawn into an off-screen colour + depth target.
// Then one full-screen shader rebuilds each pixel's position from depth and draws
// everything that makes the look: ink lines, the water surface (there is no water
// mesh, it is the plane y = 0 found per pixel), underwater colour loss, light
// patterns on the bed, light shafts, sky and haze. Because "am I under water?" is
// answered per pixel, the view splits correctly when the camera crosses the surface.
import * as THREE from 'three';
import { SUN_DIRECTION, type Look } from './theme.ts';

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const fragmentShader = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tDepth;
uniform mat4 invProjection, cameraWorld;
uniform vec3 cameraPos, sunDir;
uniform vec2 texel;
uniform float time, nearPlane, farPlane, lineWidth, inkStrength;
uniform vec3 inkColor, zenith, horizon, cloudColor, sunColor;
uniform vec3 shallowColor, midColor, deepColor, foamColor, causticColor, absorb;
uniform vec3 shelfColor, openColor, abyssColor, forestColor, rockColor, farHaze;
uniform float realism, mirrorOn;
uniform sampler2D tMirror;
uniform mat4 mirrorMatrix;
uniform vec4 wake[48];

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash22(vec2 p) { return vec2(hash21(p), hash21(p + 71.7)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}

vec3 unproject(vec2 uv, float depth) {
  vec4 v = invProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return (cameraWorld * vec4(v.xyz / v.w, 1.0)).xyz;
}

// 1 / view distance. It changes linearly across a flat surface, so its second
// difference is zero on planes and large at outlines and sharp corners.
float inverseDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  if (d >= 1.0) return 0.0;
  return (farPlane + nearPlane - (d * 2.0 - 1.0) * (farPlane - nearPlane)) / (2.0 * nearPlane * farPlane);
}

float inkAt(vec2 uv) {
  float c = inverseDepth(uv);
  vec2 s = texel * lineWidth;
  float h = abs(inverseDepth(uv - vec2(s.x, 0.0)) + inverseDepth(uv + vec2(s.x, 0.0)) - 2.0 * c);
  float v = abs(inverseDepth(uv - vec2(0.0, s.y)) + inverseDepth(uv + vec2(0.0, s.y)) - 2.0 * c);
  float a = abs(inverseDepth(uv - s) + inverseDepth(uv + s) - 2.0 * c);
  vec2 t = vec2(s.x, -s.y);
  float b = abs(inverseDepth(uv - t) + inverseDepth(uv + t) - 2.0 * c);
  float rel = max(max(h, v), max(a, b) * 0.75) / max(c, 1e-5);
  return smoothstep(0.004, 0.018, rel);
}

// slope of a few crossing ripples, turned into a surface normal
vec3 waveNormal(vec2 p, float calm) {
  vec2 slope = vec2(0.0);
  vec4 waves[5];
  waves[0] = vec4(0.92, 0.39, 0.55, 0.030);
  waves[1] = vec4(-0.45, 0.89, 0.93, 0.024);
  waves[2] = vec4(0.12, -0.99, 1.7, 0.017);
  waves[3] = vec4(-0.83, -0.56, 2.9, 0.011);
  waves[4] = vec4(0.65, 0.76, 4.6, 0.007);
  vec2 warp = vec2(noise(p * 0.21 + time * 0.05), noise(p * 0.21 + 31.0 - time * 0.04)) * 2.4;
  for (int i = 0; i < 5; i++) {
    vec4 w = waves[i];
    float phase = dot(w.xy, p + warp) * w.z + time * (0.8 + w.z * 0.35);
    slope += w.xy * cos(phase) * w.w * w.z * 1.7;
  }
  if (realism > 0.5) {
    // fine wind chop on top of the long ripples
    vec2 q = p * 2.1 + vec2(time * 0.35, -time * 0.22);
    float h = noise(q);
    slope += vec2(noise(q + vec2(0.18, 0.0)) - h, noise(q + vec2(0.0, 0.18)) - h) * 0.2;
  }
  return normalize(vec3(-slope.x * calm, 1.0, -slope.y * calm));
}

float around(float a, float b) { return atan(sin(a - b), cos(a - b)); }

// how high the far mountains stand (as a slope) towards compass angle az, in radians from north
float ridge(float az) {
  float galichica = 0.34 * exp(-pow(around(az, 1.45) / 0.86, 2.0));
  float south = 0.1 * exp(-pow(around(az, 2.7) / 0.6, 2.0));
  float farShore = 0.042 * exp(-pow(around(az, -1.7) / 1.1, 2.0));
  float rough = (noise(vec2(az * 6.0, 3.0)) - 0.5) * 0.024 + (noise(vec2(az * 21.0, 9.0)) - 0.5) * 0.008;
  return max(max(galichica, south), max(farShore, 0.014)) + rough * (0.35 + 4.0 * max(galichica, farShore));
}

vec3 skyColor(vec3 dir) {
  float up = clamp(dir.y, 0.0, 1.0);
  vec3 col = mix(horizon, zenith, pow(up, mix(0.55, 0.45, realism)));
  if (dir.y > 0.0) {
    vec2 p = dir.xz / (dir.y + 0.16) * 1.5 + time * 0.006;
    float cover = noise(p) * 0.55 + noise(p * 2.3) * 0.27 + noise(p * 5.1) * 0.12 + noise(p * 11.0) * 0.06;
    float cloud = smoothstep(0.55, mix(0.72, 0.69, realism), cover) * smoothstep(0.0, 0.14, dir.y);
    vec3 shaded = cloudColor * mix(1.0, 0.68 + 0.45 * noise(p * 4.0 + 3.0), realism);
    col = mix(col, shaded, cloud);
  }
  float sun = max(dot(dir, sunDir), 0.0);
  col += sunColor * (pow(sun, 600.0) * 1.6 + pow(sun, 12.0) * 0.12);

  float az = atan(dir.x, -dir.z);
  float crest = ridge(az);
  float slope = dir.y / max(length(dir.xz), 1e-4);
  float solid = 1.0 - smoothstep(crest - 0.0015, crest + 0.0015, slope);
  if (solid > 0.0) {
    float height = clamp(slope / max(crest, 1e-4), 0.0, 1.0);
    float grain = noise(vec2(az * 85.0, slope * 260.0)) * 0.6 + noise(vec2(az * 34.0, slope * 90.0)) * 0.4;
    vec3 land = mix(forestColor, rockColor, smoothstep(0.6, 0.86, height * 0.62 + grain * 0.45));
    land *= 0.86 + grain * 0.28;
    float air = mix(0.82, 0.22, smoothstep(0.04, 0.17, crest));
    col = mix(col, mix(land, farHaze, air), solid);
  }
  return col;
}

// thin bright web: the borders between drifting cells
float cellEdges(vec2 p) {
  vec2 base = floor(p), f = fract(p);
  float first = 8.0, second = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 cell = vec2(float(i), float(j));
      vec2 point = cell + 0.5 + 0.38 * sin(time * 0.9 + 6.2831 * hash22(base + cell));
      float d = length(point - f);
      if (d < first) { second = first; first = d; }
      else if (d < second) second = d;
    }
  }
  return pow(1.0 - clamp(second - first, 0.0, 1.0), 5.0);
}

vec3 withCaustics(vec3 col, vec3 p, float dist) {
  if (p.y >= -0.05) return col;
  vec2 onSurface = p.xz - sunDir.xz / sunDir.y * p.y;
  float web = cellEdges(onSurface * 0.62) * 0.75 + cellEdges(onSurface * 1.13 + 5.3) * 0.35;
  float strength = exp(p.y * 0.17) * (1.0 - smoothstep(-0.6, -0.05, p.y)) * (1.0 - smoothstep(35.0, 90.0, dist));
  return col * (0.93 + web * strength * 1.35) + causticColor * web * strength * 0.3;
}

// white water behind a craft: each recent stern position spreads as it ages,
// leaving two arms that open into a V, with churned water between them when new
float wakeFoam(vec2 p) {
  float foam = 0.0;
  for (int i = 0; i < 48; i++) {
    vec4 w = wake[i];
    if (w.w <= 0.0 || w.z >= 4.0) continue;
    float d = distance(p, w.xy);
    float spread = 0.35 + w.z * 1.15;
    if (d > spread + 0.6) continue;
    float fade = w.w * (1.0 - w.z / 4.0);
    float arm = 1.0 - smoothstep(0.0, 0.16 + w.z * 0.09, abs(d - spread));
    float churn = (1.0 - smoothstep(0.25, 0.85, d)) * (1.0 - smoothstep(0.0, 1.1, w.z));
    foam = max(foam, fade * max(arm * 0.62, churn));
  }
  return foam;
}

// the colour of open water seen in direction dir from a given depth
vec3 waterBody(vec3 dir, float camDepth) {
  vec3 col = mix(deepColor, midColor, smoothstep(-0.55, 0.3, dir.y));
  col = mix(col, shallowColor * 0.72, smoothstep(0.1, 0.9, dir.y) * exp(-camDepth * 0.12));
  return col * mix(1.0, 0.68, smoothstep(3.0, 34.0, camDepth));
}

vec3 throughWater(vec3 col, float path, float pointDepth, vec3 body, float murk) {
  vec3 kept = exp(-absorb * (path * 0.45 + pointDepth * 0.28));
  float veil = 1.0 - exp(-path * murk);
  return mix(col * kept, body, veil);
}

float lightShafts(vec3 origin, vec3 dir, float reach) {
  float span = min(reach, 28.0), total = 0.0;
  float jitter = hash21(gl_FragCoord.xy);
  for (int i = 0; i < 14; i++) {
    float s = (float(i) + jitter) / 14.0 * span;
    vec3 p = origin + dir * s;
    if (p.y > 0.0) continue;
    vec2 q = p.xz - sunDir.xz / sunDir.y * p.y;
    float beam = noise(q * 0.42 + vec2(time * 0.11, -time * 0.07)) * noise(q * 0.9 - time * 0.09);
    total += smoothstep(0.28, 0.7, beam) * exp(p.y * 0.1) * exp(-s * 0.06);
  }
  return total * span / 14.0;
}

void main() {
  float depth = texture2D(tDepth, vUv).x;
  bool solid = depth < 1.0;
  vec3 origin = unproject(vUv, 0.0);
  vec3 world = unproject(vUv, solid ? depth : 0.9999);
  vec3 dir = normalize(world - origin);
  float dist = solid ? length(world - origin) : 1e5;

  vec3 scene = texture2D(tColor, vUv).rgb;
  float ink = solid ? inkAt(vUv) : inkAt(vUv) * 0.8;
  float inkFade = 1.0 - smoothstep(90.0, 420.0, solid ? dist : 200.0) * 0.8;
  vec3 lineColor = mix(inkColor, scene * 0.22, 0.25);

  float toSurface = abs(dir.y) > 1e-5 ? -origin.y / dir.y : -1.0;
  bool under = origin.y < 0.0;
  bool crosses = toSurface > 0.0 && toSurface < dist;
  vec3 col;

  if (!under && crosses) {
    // looking down onto the lake
    vec3 hit = origin + dir * toSurface;
    float calm = 1.0 / (1.0 + toSurface * 0.016);
    vec3 n = waveNormal(hit.xz, calm);

    vec2 bentUv = vUv + n.xz * 0.018 * clamp((dist - toSurface) * 0.5, 0.0, 1.0) / (1.0 + toSurface * 0.05);
    float bentDepth = texture2D(tDepth, bentUv).x;
    vec3 bentWorld = unproject(bentUv, bentDepth < 1.0 ? bentDepth : 0.9999);
    if (bentWorld.y > -0.02) { bentUv = vUv; bentDepth = depth; bentWorld = world; }
    bool bed = bentDepth < 1.0;

    float thickness = bed ? max(length(bentWorld - origin) - toSurface, 0.0) : 200.0;
    float bedDepth = bed ? max(-bentWorld.y, 0.0) : 40.0;
    vec3 below = texture2D(tColor, bentUv).rgb;
    below = mix(below, inkColor, inkAt(bentUv) * 0.5 * inkStrength * (bed ? 1.0 : 0.0));
    below = withCaustics(below, bentWorld, toSurface);
    vec3 body = mix(openColor, shelfColor, exp(-bedDepth * mix(0.22, 0.16, realism)) * mix(0.8, 1.0, realism));
    body = mix(body, abyssColor, smoothstep(mix(9.0, 5.0, realism), mix(30.0, 22.0, realism), bedDepth) * mix(0.62, 0.97, realism));
    below = throughWater(below, thickness, bedDepth * mix(1.0, 0.6, realism), body, mix(0.13, 0.17, realism));
    below = mix(below, shelfColor, mix(0.1, 0.0, realism));

    vec3 mirrored = reflect(dir, n);
    mirrored.y = abs(mirrored.y);
    float facing = max(dot(-dir, n), 0.0);
    float base = mix(0.025, 0.045, realism);
    float fresnel = base + (1.0 - base) * pow(1.0 - facing, mix(5.0, 4.2, realism));
    vec3 reflection = skyColor(mirrored);
    if (mirrorOn > 0.5) {
      // the shore and village, drawn a second time as the water shows them
      vec4 projected = mirrorMatrix * vec4(hit, 1.0);
      vec2 mirrorUv = projected.xy / projected.w + n.xz * vec2(0.05, 0.11) / (1.0 + toSurface * 0.012);
      vec4 image = texture2D(tMirror, clamp(mirrorUv, 0.001, 0.999));
      reflection = image.rgb + reflection * (1.0 - image.a);
    }
    col = mix(below, reflection * mix(vec3(0.72, 0.9, 0.98), vec3(0.66, 0.84, 1.0), realism), clamp(fresnel, 0.0, 0.86));
    col += sunColor * pow(max(dot(mirrored, sunDir), 0.0), 420.0) * 1.4;

    // drawn wavelets: short pale strokes that thin out into the distance
    vec2 grid = hit.xz * vec2(0.16, 0.62) + vec2(time * 0.07, sin(hit.x * 0.09) * 0.8);
    float stroke = (1.0 - smoothstep(0.02, 0.07, abs(fract(grid.y) - 0.5))) * smoothstep(0.62, 0.8, noise(grid * vec2(1.3, 1.0)));
    col = mix(col, foamColor, stroke * 0.38 * (1.0 - smoothstep(30.0, 190.0, toSurface)) * (1.0 - realism));

    float lap = noise(hit.xz * 1.1 + time * 0.35) * 0.16 + sin(time * 1.3 + hit.x * 0.4) * 0.05;
    float foam = bed ? 1.0 - smoothstep(0.1, 0.17, bedDepth + lap - 0.08) : 0.0;
    float ring = bed ? (1.0 - smoothstep(0.0, 0.045, abs(bedDepth + lap * 1.4 - 0.52))) * 0.55 : 0.0;
    col = mix(col, foamColor, clamp(foam * mix(1.0, 0.25, realism) + ring * (1.0 - realism), 0.0, 1.0));
    float trail = wakeFoam(hit.xz);
    if (trail > 0.0) col = mix(col, foamColor, clamp(trail * (0.45 + 0.85 * noise(hit.xz * 3.1 - time * 0.6)), 0.0, 0.9));
    col = mix(col, horizon, 1.0 - exp(-max(length(hit.xz - origin.xz) - 140.0, 0.0) * mix(0.0017, 0.0011, realism)));
  } else if (!under) {
    if (solid) {
      col = mix(scene, lineColor, ink * inkFade * inkStrength);
      col = mix(col, horizon, (1.0 - exp(-max(length(world.xz - origin.xz) - 130.0, 0.0) * mix(0.0013, 0.0008, realism))) * 0.85);
    } else {
      col = mix(skyColor(dir), lineColor, ink * inkFade * inkStrength * 0.6);
    }
  } else {
    float camDepth = max(-cameraPos.y, 0.0);
    vec3 body = waterBody(dir, camDepth);
    float path;
    if (crosses) {
      // looking up at the surface from below
      path = toSurface;
      vec3 hit = origin + dir * toSurface;
      vec3 n = waveNormal(hit.xz, 1.35 / (1.0 + toSurface * 0.05));
      vec3 out_ = refract(dir, -n, 1.333);
      vec3 mirrored = reflect(dir, -n);
      vec3 inner = waterBody(mirrored, camDepth) * 1.12;
      inner = mix(inner, shallowColor, pow(noise(hit.xz * 0.8 + n.xz * 6.0 + time * 0.2), 3.0) * 0.3);
      if (dot(out_, out_) > 0.0) {
        vec3 above = solid ? mix(scene, lineColor, ink * inkStrength) : skyColor(normalize(out_));
        float window = smoothstep(0.0, 0.32, normalize(out_).y);
        col = mix(inner, above * 1.04, window);
      } else col = inner;
      col = throughWater(col, path, 0.0, body, 0.052);
    } else {
      path = solid ? dist : 160.0;
      if (solid) {
        vec3 lit = withCaustics(scene, world, dist);
        lit = mix(lit, inkColor * 0.8, ink * inkStrength * (1.0 - smoothstep(14.0, 55.0, dist) * 0.75));
        col = throughWater(lit, dist, max(-world.y, 0.0), body, 0.036);
      } else col = body;
    }
    float shafts = lightShafts(origin, dir, path);
    col += causticColor * shafts * 0.032 * exp(-camDepth * 0.065);
    col *= 1.0 - 0.28 * smoothstep(0.35, 0.95, length(vUv - 0.5));
  }

  // a dark line where the view is cut by the water surface
  float lensEdge = 1.0 - smoothstep(0.0, fwidth(origin.y) * 2.2, abs(origin.y));
  col = mix(col, inkColor, lensEdge * mix(0.65, 0.4, realism));
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, mix(1.14, 1.1, realism));
  col += (hash21(gl_FragCoord.xy) - 0.5) * 0.008;

  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <colorspace_fragment>
}`;

export class LakeRenderer {
  private target: THREE.WebGLRenderTarget;
  private mirror: THREE.WebGLRenderTarget;
  private mirrorCamera = new THREE.PerspectiveCamera();
  private waterline = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.05)];
  private screen = new THREE.Scene();
  private screenCamera = new THREE.Camera();
  private material: THREE.ShaderMaterial;
  private webgl: THREE.WebGLRenderer;

  constructor(webgl: THREE.WebGLRenderer) {
    this.webgl = webgl;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.target.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
    this.mirror = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    const colour = () => ({ value: new THREE.Color() });
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        tMirror: { value: this.mirror.texture },
        mirrorMatrix: { value: new THREE.Matrix4() },
        mirrorOn: { value: 0 },
        realism: { value: 0 },
        invProjection: { value: new THREE.Matrix4() },
        cameraWorld: { value: new THREE.Matrix4() },
        cameraPos: { value: new THREE.Vector3() },
        sunDir: { value: new THREE.Vector3(...SUN_DIRECTION).normalize() },
        texel: { value: new THREE.Vector2() },
        time: { value: 0 },
        nearPlane: { value: 0.3 },
        farPlane: { value: 2000 },
        lineWidth: { value: 1 },
        inkStrength: { value: 0 },
        inkColor: colour(), zenith: colour(), horizon: colour(), cloudColor: colour(), sunColor: colour(),
        shallowColor: colour(), midColor: colour(), deepColor: colour(), foamColor: colour(), causticColor: colour(),
        shelfColor: colour(), openColor: colour(), abyssColor: colour(),
        forestColor: colour(), rockColor: colour(), farHaze: colour(),
        absorb: { value: new THREE.Vector3() },
        wake: { value: Array.from({ length: 48 }, () => new THREE.Vector4()) },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.screen.add(quad);
  }

  setLook(look: Look): void {
    const u = this.material.uniforms, W = look.water, K = look.sky, M = look.mountain;
    const colours: Record<string, string> = {
      inkColor: look.ink.color, zenith: K.zenith, horizon: K.horizon, cloudColor: K.cloud, sunColor: K.sun,
      shallowColor: W.shallow, midColor: W.mid, deepColor: W.deep, foamColor: W.foam, causticColor: W.caustic,
      shelfColor: W.shelf, openColor: W.open, abyssColor: W.abyss,
      forestColor: M.forest, rockColor: M.rock, farHaze: M.haze,
    };
    for (const [name, value] of Object.entries(colours)) u[name].value.set(value);
    u.absorb.value.set(...W.absorb);
    u.inkStrength.value = look.ink.strength;
    u.realism.value = look.realism;
  }

  /** hands the shader the wake points; the array is read afresh every frame */
  setWake(points: THREE.Vector4[]): void { this.material.uniforms.wake.value = points; }

  get depthTexture(): THREE.DepthTexture { return this.target.depthTexture as THREE.DepthTexture; }

  setSize(width: number, height: number, pixelRatio: number): void {
    const w = Math.round(width * pixelRatio), h = Math.round(height * pixelRatio);
    this.target.setSize(w, h);
    this.mirror.setSize(Math.round(w / 2), Math.round(h / 2));
    this.material.uniforms.texel.value.set(1 / w, 1 / h);
    this.material.uniforms.lineWidth.value = Math.max(1, pixelRatio * 0.9);
  }

  /** Draws the scene from the mirrored viewpoint, keeping only what stands above the water. */
  private renderMirror(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const m = this.mirrorCamera;
    const ahead = camera.getWorldDirection(new THREE.Vector3()).add(camera.position);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    m.position.set(camera.position.x, -camera.position.y, camera.position.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(ahead.x, -ahead.y, ahead.z);
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    m.updateMatrixWorld();
    (this.material.uniforms.mirrorMatrix.value as THREE.Matrix4)
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);

    this.webgl.clippingPlanes = this.waterline;
    this.webgl.setClearColor(0x000000, 0);
    this.webgl.setRenderTarget(this.mirror);
    this.webgl.clear();
    this.webgl.render(scene, m);
    this.webgl.setClearColor(0x000000, 1);
    this.webgl.clippingPlanes = [];
  }

  /** overlay is drawn last, straight to the screen; it tests depth itself. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, overlay: THREE.Scene, time: number): void {
    const u = this.material.uniforms;
    camera.updateMatrixWorld();
    u.invProjection.value.copy(camera.projectionMatrixInverse);
    u.cameraWorld.value.copy(camera.matrixWorld);
    u.cameraPos.value.copy(camera.position);
    u.nearPlane.value = camera.near;
    u.farPlane.value = camera.far;
    u.time.value = time;

    const mirrored = u.realism.value > 0.5 && camera.position.y > 0;
    u.mirrorOn.value = mirrored ? 1 : 0;
    if (mirrored) this.renderMirror(scene, camera);

    this.webgl.setRenderTarget(this.target);
    this.webgl.clear();
    this.webgl.render(scene, camera);
    this.webgl.setRenderTarget(null);
    this.webgl.render(this.screen, this.screenCamera);
    this.webgl.render(overlay, camera);
  }
}
