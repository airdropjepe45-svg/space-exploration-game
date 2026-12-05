// Screenshot scenes behind ?shot=cover|scan|beacon|title. Each one plays the real
// rules forward from a fresh world with a simple autopilot (fly to the nearest
// unscanned site, scan it, refuel when low, then head for the Beacon), so every
// frame is what a real survey looks like and the same seed gives the same frame.
import { STEP, WORLD, KIND_PLANET, KIND_ANOMALY, KIND_DEPOT, KIND_BEACON } from './world.js';
import { SCREEN_TITLE, SCREEN_PLAY } from './render.js';

const MAX_STEPS = 60 * 240;

function autopilot(state) {
  const ship = state.ship;
  let target = null;
  if (ship.fuel < 32) {
    let best = Infinity;
    for (const s of state.sites) {
      if (s.kind !== KIND_DEPOT) continue;
      const d = Math.hypot(s.x - ship.x, s.y - ship.y);
      if (d < best) { best = d; target = s; }
    }
  }
  if (!target) {
    let best = Infinity;
    for (const s of state.sites) {
      if ((s.kind === KIND_PLANET || s.kind === KIND_ANOMALY) && !s.scanned) {
        const d = Math.hypot(s.x - ship.x, s.y - ship.y);
        if (d < best) { best = d; target = s; }
      }
    }
  }
  if (!target || state.triangulated) {
    target = state.sites.find((s) => s.kind === KIND_BEACON);
  }
  // PD steering toward the target, braking as we arrive so scans can start.
  const dx = target.x - ship.x, dy = target.y - ship.y;
  const d = Math.hypot(dx, dy) || 1;
  const want = Math.min(240, d * 0.9);
  const dvx = (dx / d) * want - ship.vx;
  const dvy = (dy / d) * want - ship.vy;
  const dm = Math.hypot(dvx, dvy);
  const input = { x: 0, y: 0, boost: d > 700, scan: true };
  if (dm > 12) { input.x = dvx / dm; input.y = dvy / dm; }
  return input;
}

export function stageShot(name, world) {
  world.reset();
  if (name === 'title') {
    // Park the ship beside the biggest planet so the title sits over real scenery.
    const planet = world.state.sites
      .filter((s) => s.kind === KIND_PLANET)
      .sort((a, b) => b.radius - a.radius)[0];
    world.state.ship.x = planet.x - planet.radius - 190;
    world.state.ship.y = planet.y + 60;
    world.state.ship.angle = -0.4;
    for (let i = 0; i < 60 * 3; i++) world.step(STEP, { x: 0, y: 0, boost: false, scan: false }, true);
    return { screen: SCREEN_TITLE, best: 0 };
  }
  const wantScans = name === 'cover' ? 3 : name === 'scan' ? 2 : 5;
  for (let i = 0; i < MAX_STEPS; i++) {
    const events = world.step(STEP, autopilot(world.state));
    if (world.state.over) break;
    if (name === 'scan' && world.state.scanning && world.state.scanning.progress > 0.45 && world.state.scanned >= 1) break;
    if (name === 'cover' && world.state.scanned >= wantScans && !world.state.scanning) {
      // cruise past the last scan until its discovery card has faded, so the
      // frame shows the ship in flight — flame, trail, planets, HUD, log
      for (let j = 0; j < 60 * 7; j++) world.step(STEP, autopilot(world.state));
      break;
    }
    if (name === 'beacon' && world.state.triangulated) {
      const b = world.state.sites.find((s) => s.kind === KIND_BEACON);
      if (Math.hypot(b.x - world.state.ship.x, b.y - world.state.ship.y) < 420) break;
    }
    if (events & 16) break;
  }
  // Park the camera nicely: keep the world inside view.
  world.state.ship.x = Math.min(WORLD.width - 60, Math.max(60, world.state.ship.x));
  world.state.ship.y = Math.min(WORLD.height - 60, Math.max(60, world.state.ship.y));
  return { screen: SCREEN_PLAY, best: 0 };
}
