// The sector and its rules. A survey ship crosses a 2600x1800 sector, burns fuel to
// thrust, scans planets and anomalies for science, refuels at depots, takes hull
// damage in asteroid fields and solar storms, and wins by reaching the Meridian
// Beacon once four sites are scanned and its signal is triangulated. Anomalies
// carry ship upgrades (upgrades.js) that change how the next leg is flown, solar
// storms drift so routes must be replanned, and science scales with distance
// from the start, so the far side of the sector pays for the fuel it costs.
import { createUpgrades } from './upgrades.js';
import { burst, spawnParticle, updateParticles } from './particles.js';

export const WORLD = { width: 2600, height: 1800 };
export const STEP = 1 / 60;

export const EVENT_SCAN = 1;
export const EVENT_REFUEL = 2;
export const EVENT_HIT = 4;
export const EVENT_WIN = 8;
export const EVENT_OVER = 16;

export const KIND_PLANET = 'planet';
export const KIND_ANOMALY = 'anomaly';
export const KIND_DEPOT = 'depot';
export const KIND_BEACON = 'beacon';

export const SCANS_TO_TRIANGULATE = 4;

const SHIP = {
  accel: 150,
  boostAccel: 270,
  drag: 0.35,
  maxSpeed: 300,
  radius: 14,
  fuelUse: 1.7,
  boostFuelUse: 4.6,
  tank: 100,
  hull: 100,
};

const SCAN = { range: 110, maxSpeed: 70, seconds: 2.6 };
const DEPOT_RANGE = 120;
const BEACON_RANGE = 90;

// name, kind, radius, base science, colour pair, ring?, surface kind, discovery line
// Science is scaled up by distance from the start when sites are placed, so the
// far side of the sector is worth the fuel. Surface kinds are painted in render.js.
const SITE_DEFS = [
  ['Verdant Prime', KIND_PLANET, 46, 150, '#3fae6a', '#14532d', false, 'continents', 'Jungle canopy under twin moons. Oxygen-rich air; seed vaults recommended.'],
  ['Cinderfall', KIND_PLANET, 38, 180, '#e07b39', '#5b2410', false, 'lava', 'Basalt plains still cooling. Geothermal vents mapped for a future outpost.'],
  ['Thalassa', KIND_PLANET, 52, 200, '#3f8fd2', '#123a5e', false, 'ocean', 'One world-ocean, no dry land. Sonar returns hint at something vast below.'],
  ["Kestrel's Rest", KIND_PLANET, 34, 130, '#d9b45b', '#6e5416', false, 'desert', 'Dune seas and glass storms. A crashed probe beacon still pings, faintly.'],
  ['Umbriel Minor', KIND_PLANET, 30, 160, '#bcd8e8', '#3d5a73', true, 'ice', 'Ice shell over a dark sea. Cryovolcanoes vent ammonia into a thin sky.'],
  ['Aurum Veil', KIND_PLANET, 62, 220, '#e8c97a', '#7a5a1e', true, 'gas', 'Gas giant with a golden storm wider than Earth. Ring ice is pure water.'],
  ['Nix Hollow', KIND_PLANET, 28, 120, '#8d8fa3', '#33364a', false, 'cratered', 'Airless and cratered. Regolith holds rare-earth traces worth mining.'],
  ['Solace', KIND_PLANET, 40, 260, '#c9a7eb', '#4b2a6e', false, 'crystal', 'Crystal spires sing in the wind. The survey choir requests a return trip.'],
  ['Derelict SS Hesperus', KIND_ANOMALY, 24, 400, '#a8b0b8', '#3a4048', false, null, 'A colony ship lost in 2189, lights still on. Her log ends mid-sentence.'],
  ['Comet Veyra', KIND_ANOMALY, 20, 350, '#a5e8e0', '#1d5a54', false, null, 'Long-period comet on its first pass in 4,000 years. Tail samples secured.'],
  ['Pulsar Lumen-9', KIND_ANOMALY, 22, 450, '#f2e6a2', '#6e5a14', false, null, 'Millisecond pulsar; its beam sweeps the sector like a lighthouse.'],
  ['Depot Anvil', KIND_DEPOT, 30, 0, '#f0a35e', '#6e3f14', false, null, ''],
  ['Depot Lantern', KIND_DEPOT, 30, 0, '#f0a35e', '#6e3f14', false, null, ''],
  ['The Meridian Beacon', KIND_BEACON, 26, 500, '#ffe9a8', '#7a5c14', false, null, 'The Beacon answers. Survey complete — the sector is charted.'],
];

const START = { x: 300, y: 1520 };

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function createWorld(random) {
  const state = {
    ship: null,
    sites: [],
    asteroids: [],
    storms: [],
    log: [],
    science: 0,
    scanned: 0,
    triangulated: false,
    scanning: null,
    refueling: false,
    time: 0,
    over: false,
    won: false,
    endReason: '',
    score: 0,
    message: '',
    messageUntil: 0,
    stars: [],
    farStars: [],
    nebulae: [],
    upgrades: createUpgrades(),
    particles: [],
    card: null,
    shake: 0,
    hurtFlash: 0,
    scooping: false,
  };

  function placeSites() {
    // Hand-anchored anchors (start, depots, beacon) with seeded jitter for the rest,
    // kept apart so the sector reads as a journey from bottom-left to top-right.
    const anchors = [
      { x: 620, y: 1180 }, { x: 1650, y: 950 }, { x: 2380, y: 260 },
    ];
    const placed = [{ x: 300, y: 1520 }];
    const sites = SITE_DEFS.map((def, index) => {
      const [name, kind, radius, baseScience, c1, c2, ring, surface, flavor] = def;
      let pos;
      if (kind === KIND_DEPOT) pos = anchors[index - 11];
      else if (kind === KIND_BEACON) pos = anchors[2];
      else {
        for (let tries = 0; tries < 200; tries++) {
          pos = { x: random.range(220, WORLD.width - 220), y: random.range(200, WORLD.height - 200) };
          if (placed.every((p) => Math.hypot(p.x - pos.x, p.y - pos.y) > 330)) break;
        }
      }
      placed.push(pos);
      // Going further pays: +8 science per 100 px from the start (depots and the
      // Beacon keep their flat values).
      const far = Math.hypot(pos.x - START.x, pos.y - START.y);
      const science = (kind === KIND_PLANET || kind === KIND_ANOMALY)
        ? baseScience + Math.round(far * 0.08)
        : baseScience;
      return {
        name, kind, radius, science, c1, c2, ring, surface, flavor,
        x: pos.x, y: pos.y,
        scanned: false,
        spin: random.range(0, Math.PI * 2),
        seed: random.range(0, 1000),
      };
    });
    return sites;
  }

  function reset() {
    state.ship = {
      x: 300, y: 1520, vx: 0, vy: 0, angle: -Math.PI / 4,
      fuel: SHIP.tank, hull: SHIP.hull, thrusting: false, boosting: false,
      trail: [],
    };
    state.sites = placeSites();
    state.asteroids = [];
    const fields = [{ x: 1050, y: 700 }, { x: 1900, y: 1250 }, { x: 800, y: 350 }];
    for (const f of fields) {
      for (let i = 0; i < 16; i++) {
        state.asteroids.push({
          x: f.x + random.range(-190, 190), y: f.y + random.range(-150, 150),
          vx: random.range(-9, 9), vy: random.range(-9, 9),
          r: random.range(9, 22), spin: random.range(0, Math.PI * 2),
          spinRate: random.range(-0.5, 0.5), seed: random.range(0, 100),
        });
      }
    }
    // Storm fronts drift and bounce off the sector edge, so a route that was
    // clear a minute ago may not be clear now.
    state.storms = [
      { x: 1400, y: 420, r: 230, vx: 7, vy: 4 },
      { x: 450, y: 850, r: 200, vx: -5, vy: 6 },
    ];
    state.log = [{ title: 'Survey begun', text: 'Sector K-9 uncharted. Scan 4 sites to triangulate the Meridian Beacon.' }];
    state.science = 0;
    state.scanned = 0;
    state.triangulated = false;
    state.scanning = null;
    state.refueling = false;
    state.time = 0;
    state.over = false;
    state.won = false;
    state.endReason = '';
    state.score = 0;
    state.message = '';
    state.messageUntil = 0;
    state.stars = [];
    for (let i = 0; i < 420; i++) {
      state.stars.push({ x: random.range(0, WORLD.width), y: random.range(0, WORLD.height), r: random.range(0.6, 2.1), tw: random.range(0, Math.PI * 2) });
    }
    // A second, distant star layer in screen space (0..1), drawn with parallax
    // so the ship's drift reads against it.
    state.farStars = [];
    for (let i = 0; i < 160; i++) {
      state.farStars.push({ x: random.next(), y: random.next(), r: random.range(0.5, 1.3), tw: random.range(0, Math.PI * 2) });
    }
    state.upgrades = createUpgrades();
    state.particles = [];
    state.card = null;
    state.shake = 0;
    state.hurtFlash = 0;
    state.scooping = false;
    state.nebulae = [
      { x: 700, y: 500, r: 520, c: 'rgba(88,60,180,0.16)' },
      { x: 2000, y: 1300, r: 620, c: 'rgba(20,110,140,0.15)' },
      { x: 1500, y: 250, r: 420, c: 'rgba(180,110,40,0.10)' },
    ];
  }

  function say(text, seconds = 4) {
    state.message = text;
    state.messageUntil = state.time + seconds;
  }

  function finish(won, reason) {
    state.over = true;
    state.won = won;
    state.endReason = reason;
    state.score = state.science + Math.round(state.ship.fuel) * 2 + Math.round(state.ship.hull);
  }

  // input: {x, y, boost, scan} with x/y in -1..1 (thrust direction), scan held.
  function step(dt, input, idle = false) {
    let events = 0;
    if (state.over) return events;
    state.time += dt;
    const ship = state.ship;

    for (const a of state.asteroids) {
      a.x += a.vx * dt; a.y += a.vy * dt; a.spin += a.spinRate * dt;
      if (a.x < 40 || a.x > WORLD.width - 40) a.vx *= -1;
      if (a.y < 40 || a.y > WORLD.height - 40) a.vy *= -1;
      a.x = Math.min(WORLD.width - 40, Math.max(40, a.x));
      a.y = Math.min(WORLD.height - 40, Math.max(40, a.y));
    }
    for (const s of state.sites) s.spin += dt * 0.05;

    // Storm fronts drift across the sector and bounce off its edge.
    for (const st of state.storms) {
      st.x += st.vx * dt; st.y += st.vy * dt;
      if (st.x < st.r || st.x > WORLD.width - st.r) st.vx *= -1;
      if (st.y < st.r || st.y > WORLD.height - st.r) st.vy *= -1;
      st.x = Math.min(WORLD.width - st.r, Math.max(st.r, st.x));
      st.y = Math.min(WORLD.height - st.r, Math.max(st.r, st.y));
    }
    state.particles = updateParticles(state.particles, dt);
    state.shake = Math.max(0, state.shake - dt * 26);
    state.hurtFlash = Math.max(0, state.hurtFlash - dt * 2.2);
    if (state.card && state.time > state.card.until) state.card = null;

    if (idle) return events;

    // Thrust and fuel.
    const mag = Math.hypot(input.x, input.y);
    ship.thrusting = mag > 0.05 && ship.fuel > 0;
    ship.boosting = ship.thrusting && input.boost;
    if (ship.thrusting) {
      const accel = ship.boosting ? SHIP.boostAccel : SHIP.accel;
      ship.vx += (input.x / mag) * accel * dt;
      ship.vy += (input.y / mag) * accel * dt;
      ship.angle = Math.atan2(input.y, input.x);
      ship.fuel = Math.max(0, ship.fuel - (ship.boosting ? SHIP.boostFuelUse : SHIP.fuelUse) * dt);
      // Two exhaust motes a step with a little spread, so the trail reads as a
      // plume behind the ship rather than a dotted line.
      for (let i = 0; i < 2; i++) {
        const back = 16 + random.range(0, 5);
        const side = random.range(-3.5, 3.5);
        ship.trail.push({
          x: ship.x - Math.cos(ship.angle) * back - Math.sin(ship.angle) * side,
          y: ship.y - Math.sin(ship.angle) * back + Math.cos(ship.angle) * side,
          life: random.range(0.45, 0.75),
        });
      }
    }
    const dragK = Math.exp(-SHIP.drag * dt);
    ship.vx *= dragK; ship.vy *= dragK;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > SHIP.maxSpeed) { ship.vx *= SHIP.maxSpeed / speed; ship.vy *= SHIP.maxSpeed / speed; }
    if (speed > 4 && !ship.thrusting) ship.angle = Math.atan2(ship.vy, ship.vx);
    ship.x += ship.vx * dt; ship.y += ship.vy * dt;
    ship.x = Math.min(WORLD.width - 30, Math.max(30, ship.x));
    ship.y = Math.min(WORLD.height - 30, Math.max(30, ship.y));
    for (const t of ship.trail) t.life -= dt;
    ship.trail = ship.trail.filter((t) => t.life > 0);

    // Asteroid collisions.
    for (const a of state.asteroids) {
      const d = Math.hypot(ship.x - a.x, ship.y - a.y);
      if (d < a.r + SHIP.radius) {
        ship.hull = Math.max(0, ship.hull - 7 * state.upgrades.damageFactor());
        const nx = (ship.x - a.x) / (d || 1), ny = (ship.y - a.y) / (d || 1);
        ship.vx = nx * 120; ship.vy = ny * 120;
        ship.x = a.x + nx * (a.r + SHIP.radius + 2);
        ship.y = a.y + ny * (a.r + SHIP.radius + 2);
        events |= EVENT_HIT;
        state.shake = 9;
        state.hurtFlash = 1;
        burst(state.particles, ship.x - nx * SHIP.radius, ship.y - ny * SHIP.radius, 14, '#ffb347', 130, 0.6, random);
        say('Asteroid impact! Hull at ' + Math.round(ship.hull) + '%.', 2.5);
        if (ship.hull <= 0) { finish(false, 'Hull breached in an asteroid field.'); return events | EVENT_OVER; }
      }
    }

    // Solar storms.
    for (const st of state.storms) {
      if (Math.hypot(ship.x - st.x, ship.y - st.y) < st.r) {
        ship.hull = Math.max(0, ship.hull - 3.2 * state.upgrades.damageFactor() * dt);
        state.hurtFlash = Math.max(state.hurtFlash, 0.45);
        if (state.time > state.messageUntil) say('Solar storm — hull taking damage!', 1.5);
        if (ship.hull <= 0) { finish(false, 'Lost in a solar storm.'); return events | EVENT_OVER; }
      }
    }

    // Refuel at depots.
    state.refueling = false;
    for (const s of state.sites) {
      if (s.kind === KIND_DEPOT && dist(ship, s) < DEPOT_RANGE + s.radius) {
        if (ship.fuel < SHIP.tank) {
          ship.fuel = Math.min(SHIP.tank, ship.fuel + 26 * dt);
          state.refueling = true;
          if (ship.fuel >= SHIP.tank) { events |= EVENT_REFUEL; say(s.name + ': tanks full. Fly safe, surveyor.'); }
        }
      }
    }

    // Fuel scoop (Comet Veyra's upgrade): skim any planet to collect fuel
    // slowly, so a planet-hopping route can skip the depot detour.
    state.scooping = false;
    if (state.upgrades.scoopRate() > 0 && ship.fuel < SHIP.tank) {
      const nearPlanet = state.sites.some((s) =>
        s.kind === KIND_PLANET && dist(ship, s) < state.upgrades.scoopRange() + s.radius);
      if (nearPlanet) {
        ship.fuel = Math.min(SHIP.tank, ship.fuel + state.upgrades.scoopRate() * dt);
        state.scooping = true;
        if (random.next() < dt * 6) {
          spawnParticle(state.particles, {
            x: ship.x + random.range(-46, 46), y: ship.y + random.range(-46, 46),
            vx: -ship.vx * 0.2, vy: -ship.vy * 0.2,
            life: 0.7, r: 1.8, color: '#ffd76a',
          });
        }
      }
    }

    // Scanning: hold scan near an unscanned planet/anomaly, slow enough.
    const scanRange = state.upgrades.scanRange(SCAN.range);
    const scanSeconds = state.upgrades.scanSeconds(SCAN.seconds);
    const target = state.sites.find((s) =>
      (s.kind === KIND_PLANET || s.kind === KIND_ANOMALY) && !s.scanned && dist(ship, s) < scanRange + s.radius);
    if (target && input.scan && speed < SCAN.maxSpeed) {
      if (!state.scanning || state.scanning.site !== target) state.scanning = { site: target, progress: 0 };
      state.scanning.progress += dt / scanSeconds;
      if (state.scanning.progress >= 1) {
        target.scanned = true;
        state.scanned += 1;
        state.science += target.science;
        state.log.push({ title: target.name + ' — +' + target.science + ' science', text: target.flavor });
        events |= EVENT_SCAN;
        say('Surveyed ' + target.name + ' (+' + target.science + ' science).');
        state.scanning = null;
        burst(state.particles, target.x, target.y, 26, '#5eead4', 90, 0.9, random);
        // Anomalies carry ship upgrades; the discovery card announces them.
        const upgrade = state.upgrades.grant(target.name);
        if (upgrade) {
          state.log.push({ title: 'Upgrade fitted: ' + upgrade.name, text: upgrade.blurb });
        }
        state.card = {
          title: target.name,
          science: target.science,
          text: target.flavor,
          upgrade: upgrade ? upgrade.name + ' — ' + upgrade.blurb : '',
          born: state.time,
          until: state.time + (upgrade ? 5.2 : 3.8),
        };
        if (!state.triangulated && state.scanned >= SCANS_TO_TRIANGULATE) {
          state.triangulated = true;
          state.log.push({ title: 'Beacon triangulated', text: 'The Meridian Beacon\'s signal is locked. Fly to the beacon to complete the survey.' });
          say('Beacon signal triangulated! Follow the beacon marker.', 6);
        }
      }
    } else if (state.scanning && (!target || state.scanning.site !== target)) {
      state.scanning = null;
    }

    // The beacon.
    const beacon = state.sites.find((s) => s.kind === KIND_BEACON);
    if (dist(ship, beacon) < BEACON_RANGE + beacon.radius) {
      if (state.triangulated) {
        state.science += beacon.science;
        state.log.push({ title: beacon.name, text: beacon.flavor });
        finish(true, 'Survey complete.');
        return events | EVENT_WIN | EVENT_OVER;
      }
      if (state.time > state.messageUntil) say('The Beacon is silent — scan ' + (SCANS_TO_TRIANGULATE - state.scanned) + ' more site(s) to triangulate its signal.', 3);
    }

    // Stranded.
    if (ship.fuel <= 0 && speed < 6 && !state.refueling) {
      finish(false, 'Stranded: tanks dry in deep space.');
      return events | EVENT_OVER;
    }

    return events;
  }

  return { state, reset, step };
}
