import * as THREE from 'three';
import type { BoatKind } from './boat-models.ts';
import { createFleet } from './boats.ts';
import { Explorer, VIEWS } from './controls.ts';
import { Diver } from './diver.ts';
import { createHud } from './hud.ts';
import { createCreatures, createDrift } from './life.ts';
import { LakeRenderer } from './renderer.ts';
import { WALKWAY } from './site.ts';
import { createTerrain, createTerrainShape } from './terrain.ts';
import { applyCssTheme, isLookName, LOOKS, SUN_DIRECTION, type LookName } from './theme.ts';
import { createWorld } from './world.ts';
import './style.css';

applyCssTheme();

function start(): void {
  const stage = document.getElementById('stage') as HTMLElement;
  const webgl = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
  webgl.autoClear = false;
  webgl.shadowMap.enabled = true;
  webgl.shadowMap.type = THREE.PCFSoftShadowMap;
  webgl.shadowMap.autoUpdate = false;
  stage.appendChild(webgl.domElement);

  const scene = new THREE.Scene();
  const fill = new THREE.HemisphereLight();
  scene.add(fill);
  const sun = new THREE.DirectionalLight();
  sun.position.set(...SUN_DIRECTION).normalize().multiplyScalar(330);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -175, right: 175, top: 175, bottom: -175, near: 60, far: 680 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.35;
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 2000);
  const lake = new LakeRenderer(webgl);
  const viewport = new THREE.Vector2(1, 1);
  const drift = createDrift(lake.depthTexture, viewport);

  // each look is built the first time it is chosen, then only shown or hidden
  const ground = createTerrainShape();
  const build = (name: LookName) => {
    const world = createWorld(LOOKS[name]);
    const creatures = createCreatures(LOOKS[name]);
    const group = new THREE.Group();
    group.add(createTerrain(ground, LOOKS[name]), world.group, creatures.group);
    scene.add(group);
    return { group, floaters: world.floaters, solids: world.solids, ladders: world.ladders, creatures };
  };
  const built: Partial<Record<LookName, ReturnType<typeof build>>> = {};
  let current: LookName = 'illustrated';

  const explorer = new Explorer(camera, webgl.domElement);
  const fleet = createFleet(explorer, () => built[current] as ReturnType<typeof build>);
  scene.add(fleet.group);
  lake.setWake(fleet.wake);

  const lookButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-look]')];
  function setLook(name: LookName, remember = true): void {
    const L = LOOKS[name];
    built[name] ??= build(name);
    for (const [key, value] of Object.entries(built)) value.group.visible = key === name;
    current = name;
    fleet.setLook(name);
    fill.color.set(L.light.sky);
    fill.groundColor.set(L.light.ground);
    fill.intensity = L.light.fillPower;
    sun.color.set(L.light.sun);
    sun.intensity = L.light.sunPower;
    lake.setLook(L);
    webgl.shadowMap.needsUpdate = true;
    document.body.dataset.look = name;
    for (const b of lookButtons) b.setAttribute('aria-pressed', String(b.dataset.look === name));
    if (!remember) return;
    try { localStorage.setItem('ohrid-look', name); } catch { /* storage may be blocked */ }
    const url = new URL(location.href);
    url.searchParams.set('look', name);
    history.replaceState(null, '', url);
  }
  let saved: string | null = null;
  try { saved = localStorage.getItem('ohrid-look'); } catch { /* storage may be blocked */ }
  const asked = new URLSearchParams(location.search).get('look');
  setLook(isLookName(asked) ? asked : isLookName(saved) ? saved : 'illustrated', false);
  for (const b of lookButtons) {
    b.addEventListener('click', () => {
      setLook(b.dataset.look as LookName);
      b.blur();
    });
  }
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyL' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) setLook(current === 'illustrated' ? 'realistic' : 'illustrated');
  });

  explorer.jump(VIEWS.lake, true);
  const hud = createHud();

  function resize(): void {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 1.5);
    webgl.setPixelRatio(ratio);
    webgl.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    lake.setSize(w, h, ratio);
    webgl.getDrawingBufferSize(viewport);
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-view]')];
  const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const press = (chosen?: HTMLButtonElement) => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b === chosen));
  };
  // ---- walking, swimming and boating ----
  const diver = new Diver(explorer, () => built[current] as ReturnType<typeof build>);
  diver.avatar.root.visible = false;
  scene.add(diver.avatar.root);
  type Mode = 'free' | 'dive' | BoatKind;
  let mode: Mode = 'free', placed = false;
  const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')];
  const prompt = document.getElementById('prompt') as HTMLButtonElement;
  const promptText = document.getElementById('prompt-text') as HTMLElement;

  /** half way along the walkway, looking at the village */
  function startOnWalkway(): void {
    const [village, middle] = WALKWAY;
    diver.place(middle[0], middle[1], Math.atan2(middle[0] - village[0], middle[1] - village[1]));
  }

  function setMode(next: Mode): void {
    for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === next));
    if (next === mode) return;
    // get off whatever the diver is on first
    if (fleet.aboard) {
      fleet.leave(diver);
      placed = true;
    }
    mode = next;
    document.body.classList.toggle('on-foot', mode === 'dive');
    document.body.classList.toggle('afloat', mode === 'kayak' || mode === 'boat');
    prompt.hidden = true;
    explorer.wheelTaken = mode === 'free' ? null
      : mode === 'dive' ? (delta) => { diver.distance = THREE.MathUtils.clamp(diver.distance + delta * 0.004, 2, 9); }
      : (delta) => fleet.zoom(delta);
    if (mode === 'free') {
      diver.avatar.root.visible = false;
      // carry on from where the camera is
      explorer.jump(explorer.current(), true);
      return;
    }
    press();
    if (mode === 'dive') {
      if (!placed) startOnWalkway();
      placed = true;
      diver.resumeCamera();
    } else fleet.board(mode);
  }
  for (const b of modeButtons) {
    b.addEventListener('click', () => {
      setMode(b.dataset.mode as Mode);
      b.blur();
    });
  }

  /** the one thing E does right now */
  function action(): { label: string; run: () => void } | null {
    if (fleet.aboard) return { label: 'Get out', run: () => setMode('dive') };
    if (mode !== 'dive') return null;
    if (diver.ladder) return { label: 'Climb out', run: () => void diver.climb() };
    const craft = fleet.within(diver);
    return craft ? { label: craft.kind === 'kayak' ? 'Board the kayak' : 'Board the boat', run: () => setMode(craft.kind) } : null;
  }
  prompt.addEventListener('click', () => {
    action()?.run();
    prompt.blur();
  });
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyG') setMode(mode === 'dive' ? 'free' : 'dive');
    else if (e.code === 'KeyK') setMode('kayak');
    else if (e.code === 'KeyB') setMode('boat');
    else if (e.code === 'KeyE') action()?.run();
    else if (e.code === 'KeyV' && mode !== 'free') diver.firstPerson = fleet.firstPerson = !diver.firstPerson;
  });

  explorer.onSteer = () => press();
  for (const button of buttons) {
    button.addEventListener('click', () => {
      setMode('free');
      explorer.jump(VIEWS[button.dataset.view as string], calmMotion.matches);
      press(button);
      button.blur();
    });
  }

  let previous = performance.now(), elapsed = 0;
  webgl.setAnimationLoop((now) => {
    const dt = Math.min(Math.max((now - previous) / 1000, 0), 0.1);
    previous = now;
    elapsed += dt;
    if (mode === 'dive') {
      diver.update(dt);
      fleet.keepOut(diver);
    }
    // craft move whether or not anyone is aboard; an aboard diver is seated here
    fleet.update(dt, diver);
    if (mode === 'free') explorer.update(dt);
    else if (mode === 'dive') diver.frame(camera, dt);
    else fleet.frame(camera, dt);
    const offer = action();
    prompt.hidden = !offer;
    if (offer && promptText.textContent !== offer.label) promptText.textContent = offer.label;
    const shown = built[current] as ReturnType<typeof build>;
    for (const f of shown.floaters) {
      f.object.position.y = f.y + Math.sin(elapsed * 1.3 + f.phase) * 0.06;
      f.object.rotation.z = Math.sin(elapsed * 0.9 + f.phase) * 0.035;
    }
    shown.creatures.update(elapsed);
    drift.update(elapsed, dt, camera, mode === 'dive' ? diver.head : mode === 'free' ? undefined : diver.position);
    lake.render(scene, camera, drift.overlay, elapsed);
    const craft = fleet.aboard;
    hud(dt, {
      y: mode !== 'dive' ? camera.position.y : diver.activity === 'Walking' ? diver.position.y : diver.head.y,
      cameraY: camera.position.y,
      degrees: craft ? ((((-craft.yaw * 180) / Math.PI) % 360) + 360) % 360 : explorer.heading,
      activity: craft ? craft.handling.name : mode === 'dive' ? diver.activity : undefined,
      speed: craft?.speed,
    });
    document.body.classList.add('ready');
  });

  if (import.meta.env.DEV) {
    Object.assign(window, { __cove: { camera, explorer, VIEWS, webgl, setLook, setMode, diver, fleet, go: (name: string) => { setMode('free'); explorer.jump(VIEWS[name], true); } } });
  }
}

try {
  start();
} catch (error) {
  console.error(error);
  const loading = document.getElementById('loading') as HTMLElement;
  loading.textContent = 'This view needs WebGL 2. Try an up-to-date desktop browser.';
  loading.setAttribute('role', 'alert');
}
