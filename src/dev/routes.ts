// A development check, not part of the app: drives the diver with real key events,
// stepping time by hand, along the routes a person would take. Run it in the dev
// server's console:  (await import('/src/dev/routes.ts')).checkRoutes()
import type { Diver } from '../diver.ts';
import type { Explorer } from '../controls.ts';
import { at, inside, JETTY, LADDERS, PLATFORM, toPhoto, WALKWAY, type XZ } from '../site.ts';
import { heightAt } from '../terrain.ts';
import type { Ladder } from '../world.ts';

interface Cove { diver: Diver; explorer: Explorer; setMode(mode: 'free' | 'dive'): void }

export function checkRoutes() {
  const cove = (window as unknown as { __cove: Cove }).__cove;
  const { diver, explorer } = cove;
  cove.setMode('dive');
  const ladders = (diver as unknown as { world(): { ladders: Ladder[] } }).world().ladders;
  const results: { route: string; ok: boolean; detail: string }[] = [];

  const hold = (codes: string[], on: boolean) => {
    for (const code of codes) dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
  };
  const run = (codes: string[], seconds: number, each?: () => boolean | void) => {
    hold(codes, true);
    for (let i = 0; i < seconds * 60; i++) {
      if (each?.() === true) break;
      diver.update(1 / 60);
    }
    hold(codes, false);
  };
  const face = ([x, z]: XZ) => { explorer.yaw = Math.atan2(diver.position.x - x, diver.position.z - z); };
  const apart = ([x, z]: XZ) => Math.hypot(diver.position.x - x, diver.position.z - z);
  const go = (target: XZ, seconds = 40, near = 0.5) => {
    run(['KeyW'], seconds, () => { face(target); explorer.pitch = -0.22; return apart(target) < near; });
    return apart(target);
  };
  const where = () => {
    const p = diver.position;
    return `${diver.activity} at x ${p.x.toFixed(1)}, y ${p.y.toFixed(2)}, z ${p.z.toFixed(1)}`;
  };
  const check = (route: string, ok: boolean) => results.push({ route, ok, detail: where() });
  const settle = (seconds = 1.5) => run([], seconds);

  const [village, middle, landward] = WALKWAY;
  const restart = () => {
    diver.place(middle[0], middle[1], 0);
    settle(0.5);
  };

  restart();
  check('starts standing on the walkway', diver.activity === 'Walking' && Math.abs(diver.position.y - 1.45) < 0.05);

  go(village);
  check('walks along the walkway onto the platform', apart(village) < 0.8 && diver.position.y > 1.4 && !diver.swimming);

  go(middle);
  go(landward);
  const inland: XZ = [landward[0] + (landward[0] - middle[0]) * 0.5, landward[1] + (landward[1] - middle[1]) * 0.5];
  go(inland, 12);
  check('walks off the walkway onto land', !diver.swimming && diver.position.y > 0.3 && heightAt(diver.position.x, diver.position.z) > 0.3);

  // a railing holds the walker on the walkway
  restart();
  const along = Math.atan2(village[1] - middle[1], village[0] - middle[0]);
  const sideways: XZ = [middle[0] + Math.cos(along + Math.PI / 2) * 8, middle[1] + Math.sin(along + Math.PI / 2) * 8];
  go(sideways, 5);
  check('the walkway railing stops a walker', !diver.swimming && apart(middle) < 1.6 && diver.position.y > 1.4);

  restart();
  run(['KeyW', 'Space'], 3, () => face(sideways));
  settle();
  check('jumping clears the railing into the water', diver.position.y < 0);

  // a hut is solid
  restart();
  go(village);
  const hut = at(720, 560);
  let enteredHut = false;
  run(['KeyW'], 14, () => {
    face(hut);
    if (apart(hut) < 1.2) enteredHut = true;
  });
  check('a hut cannot be walked through', !enteredHut);

  // every platform ladder: swim up to it, climb, and stand on the deck
  ladders.slice(0, LADDERS.length).forEach((ladder, i) => {
    const [tx, tz] = ladder.top, [fx, fz] = ladder.foot;
    const out: XZ = [fx + (fx - tx) * 2.5, fz + (fz - tz) * 2.5];
    diver.place(tx, tz, 0);
    settle(0.3);
    go(out, 8, 0.8);
    settle();
    const wentIn = diver.swimming && !inside([diver.position.x, diver.position.z], PLATFORM);
    check(`ladder ${i + 1}: walks off through the gap into the water`, wentIn);
    go([fx, fz], 12, 0.7);
    settle();
    const offered = diver.ladder !== null;
    const climbed = diver.climb();
    settle(0.5);
    check(`ladder ${i + 1}: offers the climb and returns to the deck`, offered && climbed && !diver.swimming && diver.position.y > 1.4);
  });

  // diving: down to the bed, hold depth, come back up
  const spot = at(600, 800);
  diver.place(spot[0], spot[1], 0);
  settle(3);
  check('floats at the surface in deep water', diver.activity === 'Swimming' && Math.abs(diver.position.y + 0.12) < 0.1);
  explorer.pitch = -0.22;
  run(['KeyC'], 5);
  const bed = heightAt(diver.position.x, diver.position.z);
  check(`dives and stops above the bed (${bed.toFixed(1)} m)`, diver.activity === 'Diving' && diver.position.y >= bed + 0.4);
  const held = diver.position.y;
  settle(3);
  check('keeps its depth with no keys held', Math.abs(diver.position.y - held) < 0.4);
  run(['Space'], 6);
  settle();
  check('swims back to the surface', diver.activity === 'Swimming');
  explorer.pitch = -0.9;
  run(['KeyW'], 2);
  check('dives by looking down and swimming forward', diver.activity === 'Diving');

  // the jetty: ladder at its far end, and a dry walk back to shore
  const jetty = ladders[ladders.length - 1];
  const [jx, jz] = jetty.foot, [ex, ez] = jetty.top;
  diver.place(jx + (jx - ex) * 3, jz + (jz - ez) * 3, 0);
  settle(3);
  go(jetty.foot, 12, 0.6);
  settle(1);
  const offered = diver.ladder !== null;
  diver.climb();
  settle(0.5);
  check('climbs onto the jetty from the water', offered && !diver.swimming && Math.abs(diver.position.y - 0.75) < 0.1);
  for (const point of JETTY.slice(1)) go(point, 20);
  check('walks the jetty to the shore without swimming', !diver.swimming && diver.position.y > 0);

  // from open water, swimming at the shore ends on foot
  const sea = at(800, 800), land = at(960, 800);
  diver.place(sea[0], sea[1], 0);
  settle(2);
  go(land, 40, 1);
  check('swims ashore and stands up', !diver.swimming && diver.position.y > -0.4);

  cove.setMode('free');
  return {
    passed: results.filter((r) => r.ok).length,
    total: results.length,
    results: results.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.route}  [${r.detail}]`),
    ladderPixels: LADDERS.map((l) => toPhoto(...l).map(Math.round)),
  };
}
