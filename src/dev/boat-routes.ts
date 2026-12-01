// A development check for kayak and boat, not part of the app. It sends key events and
// steps time by hand. In the dev server's console:
//   (await import('/src/dev/boat-routes.ts')).checkBoats()
import type { BoatKind } from '../boat-models.ts';
import type { Craft, Fleet } from '../boats.ts';
import { supportAt, type Diver } from '../diver.ts';
import type { Explorer } from '../controls.ts';
import { at, inside, JETTY, PLATFORM, type XZ } from '../site.ts';
import { heightAt } from '../terrain.ts';
import type { Ladder } from '../world.ts';
import type { LookName } from '../theme.ts';

interface Cove {
  diver: Diver; explorer: Explorer; fleet: Fleet;
  setMode(mode: 'free' | 'dive' | BoatKind): void;
  setLook(name: LookName, remember?: boolean): void;
}

export function checkBoats() {
  const cove = (window as unknown as { __cove: Cove }).__cove;
  const { diver, explorer, fleet } = cove;
  const ladders = () => (diver as unknown as { world(): { ladders: Ladder[] } }).world().ladders;
  const results: { route: string; ok: boolean; detail: string }[] = [];
  const kayak = fleet.crafts[0], boat = fleet.crafts[1];
  const home = fleet.crafts.map((c) => ({ x: c.position.x, z: c.position.y, yaw: c.yaw }));
  const reset = () => {
    cove.setMode('free');
    fleet.crafts.forEach((c, i) => {
      c.position.set(home[i].x, home[i].z);
      c.yaw = home[i].yaw;
      c.speed = c.turnRate = 0;
    });
  };

  const hold = (codes: string[], on: boolean) => {
    for (const code of codes) dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
  };
  /** steps the world as the app's frame does */
  const run = (codes: string[], seconds: number, each?: () => boolean | void) => {
    hold(codes, true);
    for (let i = 0; i < seconds * 60; i++) {
      if (each?.() === true) break;
      if (!fleet.aboard) {
        diver.update(1 / 60);
        fleet.keepOut(diver);
      }
      fleet.update(1 / 60, diver);
    }
    hold(codes, false);
  };
  let craft: Craft = kayak;
  const apart = ([x, z]: XZ) => Math.hypot(craft.position.x - x, craft.position.y - z);
  /** drives towards a point, steering with A and D */
  const sail = (target: XZ, seconds: number, near: number, extra: string[] = []) => {
    let steering = '';
    run(['KeyW', ...extra], seconds, () => {
      const wanted = Math.atan2(craft.position.x - target[0], craft.position.y - target[1]);
      const off = Math.atan2(Math.sin(wanted - craft.yaw), Math.cos(wanted - craft.yaw));
      const next = off > 0.08 ? 'KeyA' : off < -0.08 ? 'KeyD' : '';
      if (next !== steering) {
        if (steering) hold([steering], false);
        if (next) hold([next], true);
        steering = next;
      }
      return apart(target) < near;
    });
    if (steering) hold([steering], false);
    return apart(target);
  };
  const state = () => `${fleet.aboard ? fleet.aboard.kind : diver.activity}; ${craft.kind} at x ${craft.position.x.toFixed(1)}, z ${craft.position.y.toFixed(1)}, ${(craft.speed * 3.6).toFixed(1)} km/h; diver y ${diver.position.y.toFixed(2)}`;
  const check = (route: string, ok: boolean) => results.push({ route, ok, detail: state() });

  const jettySpot = (along: number): XZ => {
    const [end, next] = JETTY;
    const length = Math.hypot(next[0] - end[0], next[1] - end[1]);
    return [end[0] + ((next[0] - end[0]) / length) * along, end[1] + ((next[1] - end[1]) / length) * along];
  };

  for (const c of [kayak, boat]) {
    craft = c;
    reset();
    cove.setMode('dive');
    const spot = jettySpot(5);
    diver.place(spot[0], spot[1], 0);
    // step to the side of the jetty the craft is moored on
    const dx = c.position.x - spot[0], dz = c.position.y - spot[1], d = Math.hypot(dx, dz);
    diver.position.x += (dx / d) * 0.85;
    diver.position.z += (dz / d) * 0.85;
    run([], 0.2);
    check(`${c.kind}: offered to a diver standing on the jetty`, fleet.within(diver) === c);

    cove.setMode(c.kind);
    const start: XZ = [c.position.x, c.position.y];
    run(['KeyW'], 6);
    check(`${c.kind}: leaves its mooring`, apart(start) > 6);
    const cruising = c.speed;
    run([], 3);
    check(`${c.kind}: glides and slows with no keys held`, c.speed < cruising && c.speed > 0);
    const heading = c.yaw;
    run(['KeyA', 'KeyW'], 2);
    check(`${c.kind}: turns`, Math.abs(c.yaw - heading) > 0.4);
  }

  // speeds, in open water
  const sea = at(300, 760), far = at(-900, 760);
  const topSpeed = (c: Craft, extra: string[]) => {
    craft = c;
    reset();
    cove.setMode(c.kind);
    c.position.set(...sea);
    c.yaw = Math.atan2(sea[0] - far[0], sea[1] - far[1]);
    let best = 0;
    run(['KeyW', ...extra], 9, () => { best = Math.max(best, c.speed); });
    return best * 3.6;
  };
  const paddle = topSpeed(kayak, []), motor = topSpeed(boat, []), motorFast = topSpeed(boat, ['ShiftLeft']);
  check(`the boat (${motor.toFixed(0)} km/h, ${motorFast.toFixed(0)} with Shift) outruns the kayak (${paddle.toFixed(0)} km/h)`, motor > paddle * 1.4 && motorFast > motor + 5);
  check('leaves a wake behind', fleet.wake.some((w) => w.w > 0.3 && w.z < 2));

  // nothing goes into the platform or up the beach
  for (const c of [kayak, boat]) {
    craft = c;
    reset();
    cove.setMode(c.kind);
    const outside = at(560, 790), middle = at(720, 560);
    c.position.set(...outside);
    c.yaw = Math.atan2(outside[0] - middle[0], outside[1] - middle[1]);
    let entered = false;
    run(['KeyW', 'ShiftLeft'], 14, () => {
      if (c.handling.hull.some((h) => inside(c.point(h.along), PLATFORM))) entered = true;
    });
    check(`${c.kind}: cannot pass into the platform`, !entered);

    const water = at(790, 820), land = at(980, 820);
    c.position.set(...water);
    c.speed = 0;
    c.yaw = Math.atan2(water[0] - land[0], water[1] - land[1]);
    let shallowest = -99;
    run(['KeyW'], 14, () => {
      for (const h of c.handling.hull) shallowest = Math.max(shallowest, heightAt(...c.point(h.along)));
    });
    check(`${c.kind}: stops at the shallows (shallowest water under the hull ${(-shallowest).toFixed(2)} m)`, shallowest <= -c.handling.draught + 0.01);
    run(['KeyS'], 5);
    check(`${c.kind}: backs off again`, apart(water) < 60 && heightAt(c.position.x, c.position.y) < -c.handling.draught - 0.1);
  }

  // getting off: ashore from the shallows, over the side far out, and up a platform ladder
  craft = kayak;
  reset();
  cove.setMode('kayak');
  const cove1 = at(790, 820), beach = at(980, 820);
  kayak.position.set(...cove1);
  kayak.yaw = Math.atan2(cove1[0] - beach[0], cove1[1] - beach[1]);
  run(['KeyW'], 16);
  cove.setMode('dive');
  run([], 1);
  check('kayak: gets out onto the shallows or shore', !diver.swimming && diver.position.y > -1.1);

  craft = boat;
  reset();
  cove.setMode('boat');
  boat.position.set(...sea);
  cove.setMode('dive');
  run([], 2);
  check('boat: getting out in open water leaves the diver swimming beside it', diver.swimming && boat.distanceTo(diver.position.x, diver.position.z) < 2);
  check('boat: can be boarded again from the water', fleet.within(diver) === boat);

  craft = kayak;
  reset();
  cove.setMode('kayak');
  const ladder = ladders()[0];
  const [fx, fz] = ladder.foot, [tx, tz] = ladder.top;
  const length = Math.hypot(fx - tx, fz - tz), ox = (fx - tx) / length, oz = (fz - tz) / length;
  const berth: XZ = [fx + ox * 0.75, fz + oz * 0.75];
  kayak.position.set(...berth);
  kayak.yaw = Math.atan2(oz, -ox);
  run([], 0.5);
  cove.setMode('dive');
  run([], 0.5);
  check('kayak: getting out beside a ladder puts the diver on the platform', !diver.swimming && diver.position.y > 1.4);

  // a long trip: kayak from the jetty round to a platform ladder
  craft = kayak;
  reset();
  cove.setMode('kayak');
  // out past the lake end of the jetty first, then across to the village
  const [tip, next] = JETTY;
  const reach = Math.hypot(tip[0] - next[0], tip[1] - next[1]);
  const round: XZ = [tip[0] + ((tip[0] - next[0]) / reach) * 7, tip[1] + ((tip[1] - next[1]) / reach) * 7];
  sail(round, 40, 2.5);
  const left = sail(at(520, 800), 40, 2);
  const arrived = sail(berth, 60, 2.5);
  check('kayak: paddles from the jetty to a platform ladder', left < 2.5 && arrived < 3);

  // a swimmer cannot pass through a moored hull
  reset();
  cove.setMode('dive');
  craft = boat;
  const [bx, bz] = [boat.position.x, boat.position.y];
  const sideX = Math.cos(boat.yaw), sideZ = -Math.sin(boat.yaw);
  diver.enterWater(bx - sideX * 3.2, bz - sideZ * 3.2, 0);
  let through = false;
  run(['KeyW'], 4, () => {
    explorer.yaw = Math.atan2(diver.position.x - bx, diver.position.z - bz);
    explorer.pitch = -0.22;
    if (boat.distanceTo(diver.position.x, diver.position.z) < 0.15) through = true;
  });
  check('a swimmer cannot pass through the boat', !through);

  // switching looks keeps the craft where they are
  craft = kayak;
  const before = [kayak.position.x, kayak.position.y];
  cove.setLook('illustrated', false);
  fleet.update(1 / 60, diver);
  cove.setLook('realistic', false);
  fleet.update(1 / 60, diver);
  check('switching looks keeps each craft in place', kayak.position.x === before[0] && kayak.position.y === before[1]);

  reset();
  return {
    passed: results.filter((r) => r.ok).length,
    total: results.length,
    results: results.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.route}  [${r.detail}]`),
    jettySupport: +supportAt(...jettySpot(5), 2).toFixed(2),
  };
}
