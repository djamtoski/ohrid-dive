import * as THREE from 'three';
import type { BoatKind } from './boat-models.ts';
import { createFleet } from './boats.ts';
import { Explorer, VIEWS } from './controls.ts';
import { Diver } from './diver.ts';
import { Plane } from './flight.ts';
import { createHud } from './hud.ts';
import { NIGHT } from './kit.ts';
import { createLake } from './lake.ts';
import { createCreatures, createDrift } from './life.ts';
import { createLogbook } from './logbook.ts';
import { LakeRenderer } from './renderer.ts';
import { WALKWAY } from './site.ts';
import { createSound } from './sound.ts';
import { createTerrain, createTerrainShape, PATCHES } from './terrain.ts';
import { applyCssTheme, atTime, isLookName, isTimeName, LOOKS, SUN_AT, TIME_NAMES, type LookName, type TimeName } from './theme.ts';
import { createWorld } from './world.ts';
import './style.css';

applyCssTheme();

type Mode = 'free' | 'dive' | BoatKind | 'plane';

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
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -175, right: 175, top: 175, bottom: -175, near: 60, far: 680 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.35;
  scene.add(sun, sun.target);
  // the dive torch: always present (adding a light later would rebuild every material), lit only at night under water
  const torch = new THREE.SpotLight('#fff3dc', 0, 45, 0.42, 0.55, 1.1);
  scene.add(torch, torch.target);

  const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 52000);
  const lake = new LakeRenderer(webgl);
  const viewport = new THREE.Vector2(1, 1);
  const drift = createDrift(lake.depthTexture, viewport);
  const explorer = new Explorer(camera, webgl.domElement);

  // ---- messages
  const toast = document.getElementById('toast') as HTMLElement;
  const alertBox = document.getElementById('alert') as HTMLElement;
  let toastTimer = 0;
  const say = (text: string) => {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3800);
  };

  // ---- the world, built once per look the first time it is chosen
  const ground = createTerrainShape();
  const build = (name: LookName) => {
    const world = createWorld(LOOKS[name]);
    const creatures = createCreatures(LOOKS[name]);
    const group = new THREE.Group();
    group.add(createTerrain(ground, LOOKS[name]), world.group, creatures.group, createLake(LOOKS[name], world.solids));
    scene.add(group);
    return { group, floaters: world.floaters, solids: world.solids, ladders: world.ladders, creatures };
  };
  const built: Partial<Record<LookName, ReturnType<typeof build>>> = {};
  const here = () => built[current] as ReturnType<typeof build>;
  let current: LookName = 'illustrated';
  let time: TimeName = 'day';

  const fleet = createFleet(explorer, here);
  scene.add(fleet.group);
  lake.setWake(fleet.wake);
  const plane = new Plane(explorer, (x, z, r) => fleet.blocked(x, z, r), (text) => say(text));
  scene.add(plane.group);

  // ---- shadows follow you between the bay, Ohrid and St. Naum
  const anchors = [{ x: 0, z: 0 }, ...PATCHES.map((p) => ({ x: p.cx, z: p.cz }))];
  let anchor = -1;
  function placeSun(index: number): void {
    anchor = index;
    const a = anchors[index];
    const d = SUN_AT[time];
    const length = Math.hypot(...d);
    sun.target.position.set(a.x, 0, a.z);
    sun.position.set(a.x + (d[0] / length) * 330, (d[1] / length) * 330, a.z + (d[2] / length) * 330);
    sun.target.updateMatrixWorld();
    webgl.shadowMap.needsUpdate = true;
  }

  function applyLight(): void {
    const L = atTime(LOOKS[current], time);
    fill.color.set(L.light.sky);
    fill.groundColor.set(L.light.ground);
    fill.intensity = L.light.fillPower;
    sun.color.set(L.light.sun);
    sun.intensity = L.light.sunPower;
    lake.setLook(L);
    lake.setSky(SUN_AT[time], time);
    NIGHT.value = time === 'night' ? 1 : time === 'sunset' ? 0.3 : 0;
    placeSun(Math.max(anchor, 0));
  }

  const remember = (key: string, value: string, param: string) => {
    try { localStorage.setItem(key, value); } catch { /* storage may be blocked */ }
    const url = new URL(location.href);
    url.searchParams.set(param, value);
    history.replaceState(null, '', url);
  };
  const recall = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
  const params = new URLSearchParams(location.search);

  const lookButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-look]')];
  function setLook(name: LookName, keep = true): void {
    built[name] ??= build(name);
    for (const [key, value] of Object.entries(built)) value.group.visible = key === name;
    current = name;
    fleet.setLook(name);
    plane.setLook(name);
    applyLight();
    document.body.dataset.look = name;
    for (const b of lookButtons) b.setAttribute('aria-pressed', String(b.dataset.look === name));
    if (keep) remember('ohrid-look', name, 'look');
  }
  const timeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-time]')];
  function setTime(name: TimeName, keep = true): void {
    time = name;
    applyLight();
    document.body.dataset.time = name;
    for (const b of timeButtons) b.setAttribute('aria-pressed', String(b.dataset.time === name));
    if (keep) remember('ohrid-time', name, 'time');
  }
  const askedLook = params.get('look'), askedTime = params.get('time');
  const savedLook = recall('ohrid-look'), savedTime = recall('ohrid-time');
  time = isTimeName(askedTime) ? askedTime : isTimeName(savedTime) ? savedTime : 'day';
  setLook(isLookName(askedLook) ? askedLook : isLookName(savedLook) ? savedLook : 'illustrated', false);
  setTime(time, false);
  for (const b of lookButtons) b.addEventListener('click', () => { setLook(b.dataset.look as LookName); b.blur(); });
  for (const b of timeButtons) b.addEventListener('click', () => { setTime(b.dataset.time as TimeName); b.blur(); });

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

  const viewButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-view]')];
  const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const press = (chosen?: HTMLButtonElement) => {
    for (const b of viewButtons) b.setAttribute('aria-pressed', String(b === chosen));
  };

  // ---- sound and the logbook
  const sound = createSound();
  const soundButton = document.getElementById('sound') as HTMLButtonElement;
  const toggleSound = async () => {
    const on = await sound.toggle();
    soundButton.setAttribute('aria-pressed', String(on));
    soundButton.textContent = on ? 'Sound on' : 'Sound off';
  };
  soundButton.addEventListener('click', () => { void toggleSound(); soundButton.blur(); });
  const logbook = createLogbook((title) => say(`Logbook: ${title}`));
  (document.getElementById('log-open') as HTMLButtonElement).addEventListener('click', () => logbook.open());

  // ---- walking, swimming, boating and flying
  const diver = new Diver(explorer, here);
  diver.avatar.root.visible = false;
  scene.add(diver.avatar.root);
  let mode: Mode = 'free', placed = false;
  const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')];
  const prompt = document.getElementById('prompt') as HTMLButtonElement;
  const promptText = document.getElementById('prompt-text') as HTMLElement;
  const showModes = () => { for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); };

  function setMode(next: Mode): void {
    if (next === mode) return showModes();
    if (mode === 'plane' && plane.airborne && next !== 'free') {
      say('Land on the water first.');
      return showModes();
    }
    if (fleet.aboard) {
      fleet.leave(diver);
      placed = true;
    }
    if (mode === 'plane' && !plane.airborne && next !== 'free') {
      // out of the cockpit and into the water beside the plane
      plane.leave();
      const side = plane.yaw + Math.PI / 2;
      diver.enterWater(plane.position.x - Math.sin(side) * 3.2, plane.position.z - Math.cos(side) * 3.2, plane.yaw);
      placed = true;
    }
    mode = next;
    showModes();
    document.body.classList.toggle('on-foot', mode === 'dive');
    document.body.classList.toggle('afloat', mode === 'kayak' || mode === 'boat');
    document.body.classList.toggle('flying', mode === 'plane');
    prompt.hidden = true;
    explorer.wheelTaken = mode === 'free' ? null
      : mode === 'dive' ? (delta) => { diver.distance = THREE.MathUtils.clamp(diver.distance + delta * 0.004, 2, 9); }
      : mode === 'plane' ? (delta) => plane.zoom(delta)
      : (delta) => fleet.zoom(delta);
    if (mode === 'free') {
      diver.avatar.root.visible = false;
      explorer.jump(explorer.current(), true);
      return;
    }
    press();
    if (mode === 'dive') {
      if (!placed) {
        const [village, middle] = WALKWAY;
        diver.place(middle[0], middle[1], Math.atan2(middle[0] - village[0], middle[1] - village[1]));
      }
      placed = true;
      diver.resumeCamera();
    } else if (mode === 'plane') {
      diver.avatar.root.visible = false;
      plane.board();
    } else fleet.board(mode);
  }
  for (const b of modeButtons) b.addEventListener('click', () => { setMode(b.dataset.mode as Mode); b.blur(); });

  /** the one thing E does right now */
  function action(): { label: string; run: () => void } | null {
    if (mode === 'plane') return plane.airborne ? null : { label: 'Get out', run: () => setMode('dive') };
    if (fleet.aboard) return { label: 'Get out', run: () => setMode('dive') };
    if (mode !== 'dive') return null;
    if (diver.ladder) return { label: 'Climb out', run: () => void diver.climb() };
    const craft = fleet.within(diver);
    if (craft) return { label: craft.kind === 'kayak' ? 'Board the kayak' : 'Board the boat', run: () => setMode(craft.kind) };
    const p = diver.position;
    if (diver.swimming && p.y > -0.8 && !plane.airborne && Math.hypot(p.x - plane.position.x, p.z - plane.position.z) < 4.5) {
      return { label: 'Board the plane', run: () => setMode('plane') };
    }
    return null;
  }
  prompt.addEventListener('click', () => { action()?.run(); prompt.blur(); });
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return;
    if ((document.getElementById('logbook') as HTMLDialogElement).open) return;
    const keys: Record<string, () => void> = {
      KeyG: () => setMode(mode === 'dive' ? 'free' : 'dive'),
      KeyK: () => setMode('kayak'),
      KeyB: () => setMode('boat'),
      KeyF: () => setMode('plane'),
      KeyE: () => action()?.run(),
      KeyV: () => { if (mode !== 'free') diver.firstPerson = fleet.firstPerson = plane.firstPerson = !diver.firstPerson; },
      KeyL: () => setLook(current === 'illustrated' ? 'realistic' : 'illustrated'),
      KeyT: () => setTime(TIME_NAMES[(TIME_NAMES.indexOf(time) + 1) % TIME_NAMES.length]),
      KeyM: () => void toggleSound(),
      KeyJ: () => logbook.open(),
    };
    keys[e.code]?.();
  });

  explorer.onSteer = () => press();
  explorer.onCapture = (captured) => {
    document.body.classList.toggle('captured', captured);
    if (captured) say('Mouse look on. Press Esc to let go of the mouse.');
  };
  explorer.onCaptureRefused = () => say('This browser did not allow mouse look here. Drag, or rest the cursor at a side edge, to turn.');
  for (const button of viewButtons) {
    button.addEventListener('click', () => {
      setMode('free');
      explorer.jump(VIEWS[button.dataset.view as string], calmMotion.matches);
      press(button);
      button.blur();
    });
  }

  let previous = performance.now(), elapsed = 0, wasAirborne = false, lastStroke = 0;
  const ahead = new THREE.Vector3(), afloat = new THREE.Vector3();
  webgl.setAnimationLoop((now) => {
    const dt = Math.min(Math.max((now - previous) / 1000, 0), 0.1);
    previous = now;
    elapsed += dt;
    explorer.look(dt);
    if (mode === 'dive') {
      diver.update(dt);
      fleet.keepOut(diver);
    }
    fleet.update(dt, diver);
    // the plane only moves while it is flown, or drifts to a stop on the water
    if (mode === 'plane' || plane.onWater) plane.update(dt, mode === 'plane');
    plane.pose();
    const landed = wasAirborne && plane.onWater;
    wasAirborne = plane.airborne;

    if (mode === 'free') explorer.update(dt);
    else if (mode === 'dive') diver.frame(camera, dt);
    else if (mode === 'plane') plane.frame(camera, dt);
    else fleet.frame(camera, dt);

    // a nearer near-plane on foot, a farther one in the air, for sharp depth everywhere
    const near = camera.position.y > 60 ? 2 : 0.3;
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }

    const offer = action();
    prompt.hidden = !offer;
    if (offer && promptText.textContent !== offer.label) promptText.textContent = offer.label;
    alertBox.hidden = mode !== 'plane' || !plane.warning;
    if (plane.warning && alertBox.textContent !== plane.warning) alertBox.textContent = plane.warning;

    // where "you" are: the diver, the craft, the plane or the camera
    const craft = fleet.aboard;
    const you = mode === 'dive' ? diver.position : mode === 'plane' ? plane.position
      : craft ? afloat.set(craft.position.x, 0.3, craft.position.y) : camera.position;
    let best = 0;
    anchors.forEach((a, i) => { if (Math.hypot(you.x - a.x, you.z - a.z) < Math.hypot(you.x - anchors[best].x, you.z - anchors[best].z)) best = i; });
    if (best !== anchor) placeSun(best);

    const shown = here();
    for (const f of shown.floaters) {
      f.object.position.y = f.y + Math.sin(elapsed * 1.3 + f.phase) * 0.06;
      f.object.rotation.z = Math.sin(elapsed * 0.9 + f.phase) * 0.035;
    }
    shown.creatures.update(elapsed);
    const breathed = drift.update(elapsed, dt, camera, mode === 'dive' ? diver.head : mode === 'free' ? undefined : diver.position);

    const dark = time === 'night' && camera.position.y < 0;
    torch.intensity = dark ? 70 : 0;
    if (dark) {
      camera.getWorldDirection(ahead);
      torch.position.copy(camera.position);
      torch.target.position.copy(camera.position).addScaledVector(ahead, 10);
      torch.target.updateMatrixWorld();
    }

    lake.render(scene, camera, drift.overlay, elapsed);

    const stroke = craft?.kind === 'kayak' ? Math.sign(Math.sin(craft.stroke)) : 0;
    sound.update({
      y: camera.position.y,
      windy: mode === 'plane' && plane.airborne ? Math.min(1, plane.speed / 70) : Math.min(1, Math.max(0, camera.position.y) / 300),
      motor: craft?.kind === 'boat' ? Math.min(1, Math.abs(craft.speed) / 12) : 0,
      plane: { on: mode === 'plane' || plane.speed > 1, throttle: plane.throttle, speed: plane.speed },
      night: time === 'night' ? 1 : 0,
      paddle: stroke !== 0 && stroke !== lastStroke && Math.abs(craft?.speed ?? 0) > 0.3,
      breath: breathed,
      splash: false,
    });
    lastStroke = stroke;

    logbook.check(dt, { x: you.x, y: you.y, z: you.z, mode, landed, time });

    const degrees = (yaw: number) => ((((-yaw * 180) / Math.PI) % 360) + 360) % 360;
    hud(dt, {
      y: mode === 'plane' ? plane.position.y : mode !== 'dive' ? camera.position.y : diver.activity === 'Walking' ? diver.position.y : diver.head.y,
      cameraY: camera.position.y,
      degrees: craft ? degrees(craft.yaw) : mode === 'plane' ? degrees(plane.yaw) : explorer.heading,
      activity: mode === 'plane' ? (plane.airborne ? 'Flying' : 'Taxiing') : craft ? craft.handling.name : mode === 'dive' ? diver.activity : undefined,
      speed: mode === 'plane' ? plane.speed : craft?.speed,
      altitude: mode === 'plane' ? plane.position.y : undefined,
    });
    document.body.classList.add('ready');
  });

  if (import.meta.env.DEV) {
    Object.assign(window, {
      __cove: {
        camera, explorer, VIEWS, webgl, setLook, setTime, setMode, diver, fleet, plane, logbook,
        go: (name: string) => { setMode('free'); explorer.jump(VIEWS[name], true); },
      },
    });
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
