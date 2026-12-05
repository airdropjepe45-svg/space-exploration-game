// Canvas 2D renderer: two star layers (one parallax) + nebulae, gradient planets
// with rings, glow and per-world surface detail, a drawn survey ship with engine
// plume, scan rings and discovery cards, damage flash and camera shake, HUD
// (fuel, hull, science, upgrades, minimap) and the survey log panel. Everything
// is drawn in code; no external assets.
import { WORLD, KIND_PLANET, KIND_ANOMALY, KIND_DEPOT, KIND_BEACON, SCANS_TO_TRIANGULATE } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function camera(state, time = 0) {
    const s = state.ship;
    const look = 0.35;
    let cx = s.x + s.vx * look - W / 2;
    let cy = s.y + s.vy * look - H / 2;
    cx = Math.min(WORLD.width - W, Math.max(0, cx));
    cy = Math.min(WORLD.height - H, Math.max(0, cy));
    if (W >= WORLD.width) cx = (WORLD.width - W) / 2;
    if (H >= WORLD.height) cy = (WORLD.height - H) / 2;
    // Impact shake: a decaying jitter, deterministic in time so screenshots
    // of the same moment agree.
    const sh = state.shake || 0;
    if (sh > 0) {
      cx += Math.sin(time * 47) * sh;
      cy += Math.cos(time * 39) * sh;
    }
    return { x: cx, y: cy };
  }

  // A tiny deterministic generator for surface detail, seeded per site so a
  // planet's face is the same every frame.
  function seeded(seed) {
    let t = Math.floor(seed * 1000) >>> 0 || 1;
    return () => {
      t = (t + 0x6d2b79f5) >>> 0;
      let x = t;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function panel(x, y, w, h, alpha = 0.72) {
    ctx.fillStyle = `rgba(8,14,28,${alpha})`;
    ctx.strokeStyle = 'rgba(120,180,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill(); ctx.stroke();
  }

  function bar(x, y, w, h, frac, color, label, value) {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(x, y, Math.max(4, w * Math.min(1, Math.max(0, frac))), h, 4); ctx.fill();
    ctx.fillStyle = '#dbe7ff';
    ctx.font = `600 11px ${FONT}`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y - 8);
    ctx.textAlign = 'right';
    ctx.fillText(value, x + w, y - 8);
    ctx.textAlign = 'left';
  }

  function drawShip(s, time) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.scale(1.3, 1.3);
    // engine flames: one per pod, longer and brighter on boost
    if (s.thrusting) {
      for (const py of [-7, 7]) {
        const flick = 9 + Math.sin(time * 40 + py) * 3 + (s.boosting ? 11 : 0);
        const g = ctx.createLinearGradient(-13, py, -13 - flick - 12, py);
        g.addColorStop(0, 'rgba(160,230,255,0.95)');
        g.addColorStop(0.5, 'rgba(70,150,255,0.55)');
        g.addColorStop(1, 'rgba(70,150,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-12, py - 3.4); ctx.lineTo(-13 - flick - 12, py); ctx.lineTo(-12, py + 3.4);
        ctx.closePath(); ctx.fill();
      }
    }
    const hull = ctx.createLinearGradient(0, -13, 0, 13);
    hull.addColorStop(0, '#f4f8ff'); hull.addColorStop(0.5, '#b9cbe8'); hull.addColorStop(1, '#5f789e');
    ctx.fillStyle = hull;
    ctx.strokeStyle = '#20324f'; ctx.lineWidth = 1.5;
    // twin engine pods
    for (const py of [-7, 7]) {
      ctx.beginPath(); ctx.roundRect(-14, py - 3.6, 15, 7.2, 3); ctx.fill(); ctx.stroke();
    }
    // main hull: a long survey spine with a blunt sensor prow
    ctx.beginPath();
    ctx.moveTo(21, 0); ctx.lineTo(12, -4.5); ctx.lineTo(-6, -5.5); ctx.lineTo(-13, 0); ctx.lineTo(-6, 5.5); ctx.lineTo(12, 4.5);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // sensor dish on a short mast — the silhouette that says "survey ship"
    ctx.strokeStyle = '#dbe7ff'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-2, -5); ctx.lineTo(-2, -11); ctx.stroke();
    ctx.fillStyle = '#e8f1ff';
    ctx.beginPath(); ctx.ellipse(-2, -12.5, 5.5, 2.4, -0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // canopy + survey stripe
    ctx.fillStyle = '#2ec4e6';
    ctx.beginPath(); ctx.ellipse(9, 0, 5.5, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb347';
    ctx.fillRect(-11, -1.6, 12, 3.2);
    ctx.restore();
  }

  // Surface painters, drawn clipped to the planet's disc. Each world reads as
  // a place at a glance: continents, an ocean, dunes, ice, a gas giant's storm,
  // craters, crystal facets, cooling lava.
  function paintSurface(s, r) {
    const rnd = seeded(s.seed || 1);
    const spot = (fx, fy, fr, color) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.ellipse(s.x + fx * r, s.y + fy * r, fr * r, fr * r * 0.72, rnd() * 3, 0, Math.PI * 2); ctx.fill();
    };
    if (s.surface === 'continents') {
      for (let i = 0; i < 6; i++) spot(rnd() * 1.3 - 0.65, rnd() * 1.3 - 0.65, 0.16 + rnd() * 0.2, 'rgba(120,230,150,0.35)');
      for (let i = 0; i < 4; i++) spot(rnd() * 1.4 - 0.7, rnd() * 1.4 - 0.7, 0.1 + rnd() * 0.12, 'rgba(255,255,255,0.22)');
    } else if (s.surface === 'ocean') {
      ctx.strokeStyle = 'rgba(200,235,255,0.4)'; ctx.lineWidth = Math.max(1.2, r * 0.05);
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(s.x + (rnd() * 1.2 - 0.6) * r, s.y + (rnd() * 1.2 - 0.6) * r, (0.2 + rnd() * 0.35) * r, rnd() * 3, rnd() * 3 + 2.2);
        ctx.stroke();
      }
      spot(0.3, -0.35, 0.14, 'rgba(255,255,255,0.3)');
    } else if (s.surface === 'desert') {
      ctx.strokeStyle = 'rgba(120,80,20,0.4)'; ctx.lineWidth = Math.max(1.2, r * 0.06);
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(s.x - r, s.y + i * r * 0.34);
        ctx.bezierCurveTo(s.x - r * 0.3, s.y + i * r * 0.34 - r * 0.16, s.x + r * 0.3, s.y + i * r * 0.34 + r * 0.16, s.x + r, s.y + i * r * 0.34);
        ctx.stroke();
      }
    } else if (s.surface === 'ice') {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.ellipse(s.x, s.y - r * 0.82, r * 0.62, r * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(s.x, s.y + r * 0.86, r * 0.5, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(90,140,180,0.55)'; ctx.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(s.x + (rnd() * 1.2 - 0.6) * r, s.y + (rnd() * 1.2 - 0.6) * r);
        ctx.lineTo(s.x + (rnd() * 1.2 - 0.6) * r, s.y + (rnd() * 1.2 - 0.6) * r);
        ctx.stroke();
      }
    } else if (s.surface === 'gas') {
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.13)' : 'rgba(120,80,20,0.16)';
        ctx.fillRect(s.x - r, s.y + i * r * 0.3 - r * 0.08 + Math.sin(s.spin + i) * 2, r * 2, r * 0.15);
      }
      spot(0.25, 0.18, 0.3, 'rgba(230,110,60,0.55)'); // the golden storm
      spot(0.25, 0.18, 0.17, 'rgba(255,180,110,0.6)');
    } else if (s.surface === 'cratered') {
      for (let i = 0; i < 7; i++) {
        const cx = s.x + (rnd() * 1.3 - 0.65) * r, cy = s.y + (rnd() * 1.3 - 0.65) * r, cr = (0.08 + rnd() * 0.16) * r;
        ctx.fillStyle = 'rgba(20,22,34,0.5)';
        ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(230,235,245,0.35)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(cx, cy, cr, Math.PI * 0.9, Math.PI * 1.7); ctx.stroke();
      }
    } else if (s.surface === 'crystal') {
      ctx.fillStyle = 'rgba(240,230,255,0.5)';
      for (let i = 0; i < 9; i++) {
        const cx = s.x + (rnd() * 1.4 - 0.7) * r, cy = s.y + (rnd() * 1.4 - 0.7) * r, d = (0.06 + rnd() * 0.1) * r;
        ctx.beginPath();
        ctx.moveTo(cx, cy - d); ctx.lineTo(cx + d * 0.6, cy); ctx.lineTo(cx, cy + d); ctx.lineTo(cx - d * 0.6, cy);
        ctx.closePath(); ctx.fill();
      }
    } else if (s.surface === 'lava') {
      ctx.strokeStyle = 'rgba(255,170,60,0.85)'; ctx.lineWidth = Math.max(1.4, r * 0.05);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        let px = s.x + (rnd() * 1.2 - 0.6) * r, py = s.y + (rnd() * 1.2 - 0.6) * r;
        ctx.moveTo(px, py);
        for (let j = 0; j < 3; j++) { px += (rnd() - 0.5) * r * 0.7; py += (rnd() - 0.5) * r * 0.7; ctx.lineTo(px, py); }
        ctx.stroke();
      }
      spot(-0.2, 0.25, 0.16, 'rgba(255,120,40,0.5)');
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      for (let i = -2; i <= 2; i++) {
        ctx.fillRect(s.x - r, s.y + i * r * 0.32 - r * 0.07 + Math.sin(s.spin + i) * 2, r * 2, r * 0.13);
      }
    }
  }

  function drawPlanet(s, time) {
    const r = s.radius;
    // atmosphere glow
    const glow = ctx.createRadialGradient(s.x, s.y, r * 0.8, s.x, s.y, r * 1.9);
    glow.addColorStop(0, s.c1 + '55'); glow.addColorStop(1, s.c1 + '00');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(s.x, s.y, r * 1.9, 0, Math.PI * 2); ctx.fill();
    // ring behind
    if (s.ring) {
      ctx.strokeStyle = 'rgba(220,225,240,0.5)';
      ctx.lineWidth = r * 0.16;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, r * 1.7, r * 0.5, -0.35, Math.PI * 0.95, Math.PI * 2.05); ctx.stroke();
    }
    // sphere with terminator shading
    const g = ctx.createRadialGradient(s.x - r * 0.4, s.y - r * 0.4, r * 0.15, s.x, s.y, r * 1.15);
    g.addColorStop(0, s.c1); g.addColorStop(0.65, s.c2); g.addColorStop(1, '#05070d');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
    // surface detail, one painter per world kind, seeded per site so each
    // planet keeps its own face
    ctx.save();
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.clip();
    paintSurface(s, r);
    ctx.restore();
    if (s.ring) {
      ctx.strokeStyle = 'rgba(230,235,250,0.75)';
      ctx.lineWidth = r * 0.16;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, r * 1.7, r * 0.5, -0.35, Math.PI * -0.05, Math.PI * 1.05); ctx.stroke();
    }
  }

  function drawSite(s, state, time) {
    if (s.kind === KIND_PLANET) drawPlanet(s, time);
    else if (s.kind === KIND_ANOMALY) {
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.spin * 2);
      ctx.strokeStyle = s.c1; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, s.radius, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = s.c1;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(Math.cos(a) * s.radius, Math.sin(a) * s.radius, 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.radius * 0.6);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, s.c2);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.radius * 0.45, 0, Math.PI * 2); ctx.fill();
    } else if (s.kind === KIND_DEPOT) {
      ctx.save(); ctx.translate(s.x, s.y);
      ctx.fillStyle = '#2b3a55'; ctx.strokeStyle = '#f0a35e'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-s.radius, -s.radius * 0.7, s.radius * 2, s.radius * 1.4, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f0a35e';
      ctx.font = `700 ${s.radius * 0.52}px ${FONT}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('FUEL', 0, 1);
      ctx.restore();
    } else if (s.kind === KIND_BEACON) {
      const pulse = 1 + Math.sin(time * 2.4) * 0.12;
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.radius * 2.6 * pulse);
      g.addColorStop(0, 'rgba(255,233,168,0.9)'); g.addColorStop(0.35, 'rgba(255,200,80,0.35)'); g.addColorStop(1, 'rgba(255,200,80,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.radius * 2.6 * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.radius * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = state.triangulated ? '#ffd76a' : 'rgba(255,215,106,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.radius * pulse, 0, Math.PI * 2); ctx.stroke();
    }

    // marker ring + label
    const scannable = (s.kind === KIND_PLANET || s.kind === KIND_ANOMALY) && !s.scanned;
    if (scannable) {
      const rr = s.radius + 14 + Math.sin(time * 3) * 3;
      ctx.strokeStyle = 'rgba(94,234,212,0.8)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(s.x, s.y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    // Unscanned sites advertise their science, so the richer far side of the
    // sector reads at a glance.
    const label = s.scanned ? s.name + ' ✓'
      : (s.kind === KIND_PLANET || s.kind === KIND_ANOMALY) ? s.name + ' · ' + s.science
      : s.name;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(5,10,22,0.65)';
    ctx.beginPath(); ctx.roundRect(s.x - tw / 2 - 6, s.y + s.radius + 10, tw + 12, 20, 5); ctx.fill();
    ctx.fillStyle = s.scanned ? '#8fe3c0' : '#e8f1ff';
    ctx.fillText(label, s.x, s.y + s.radius + 13);
  }

  function drawWorld(state, cam, time) {
    // background gradient
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#050810'); bg.addColorStop(0.55, '#081126'); bg.addColorStop(1, '#0a1730');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

    // Distant star layer at a third of the camera's pace, so drift shows.
    for (const st of state.farStars) {
      const px = (((st.x * W - cam.x * 0.3) % W) + W) % W;
      const py = (((st.y * H - cam.y * 0.3) % H) + H) % H;
      const a = 0.25 + 0.25 * Math.sin(time * 1.1 + st.tw);
      ctx.fillStyle = `rgba(180,205,255,${a.toFixed(2)})`;
      ctx.beginPath(); ctx.arc(px, py, st.r, 0, Math.PI * 2); ctx.fill();
    }

    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    for (const n of state.nebulae) {
      const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
      g.addColorStop(0, n.c); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fill();
    }
    for (const st of state.stars) {
      const a = 0.45 + 0.4 * Math.sin(time * 1.4 + st.tw);
      ctx.fillStyle = `rgba(220,232,255,${a.toFixed(2)})`;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
    }
    // sector border
    ctx.strokeStyle = 'rgba(120,180,255,0.25)'; ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, WORLD.width - 40, WORLD.height - 40);

    // storms
    for (const st of state.storms) {
      const g = ctx.createRadialGradient(st.x, st.y, 0, st.x, st.y, st.r);
      g.addColorStop(0, 'rgba(255,120,60,0.20)'); g.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,150,80,0.35)';
      ctx.setLineDash([4, 8]);
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, time * 0.1, time * 0.1 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,180,120,0.8)';
      ctx.font = `600 12px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText('SOLAR STORM', st.x, st.y - st.r - 8);
    }

    for (const s of state.sites) drawSite(s, state, time);

    // asteroids
    for (const a of state.asteroids) {
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.spin);
      ctx.fillStyle = '#6b7280'; ctx.strokeStyle = '#2f3540'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const ang = (i / 7) * Math.PI * 2;
        const rr = a.r * (0.75 + 0.35 * Math.sin(a.seed + i * 2.3));
        const px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // ship trail
    for (const t of state.ship.trail) {
      ctx.fillStyle = `rgba(120,200,255,${(t.life * 0.5).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(t.x, t.y, 3.2 * t.life + 0.6, 0, Math.PI * 2); ctx.fill();
    }
    drawShip(state.ship, time);

    // particles: sparks, bursts, scoop motes
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // scan beam, answering rings, and progress on ship and site alike
    if (state.scanning) {
      const s = state.scanning.site;
      ctx.strokeStyle = 'rgba(94,234,212,0.75)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(state.ship.x, state.ship.y); ctx.lineTo(s.x, s.y); ctx.stroke();
      for (let i = 0; i < 2; i++) {
        const rr = ((time * 55 + i * 34) % 68) + 8;
        ctx.strokeStyle = `rgba(94,234,212,${(0.55 * (1 - rr / 76)).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(state.ship.x, state.ship.y, rr, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#5eead4'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(state.ship.x, state.ship.y, 26, -Math.PI / 2, -Math.PI / 2 + state.scanning.progress * Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.radius + 8, -Math.PI / 2, -Math.PI / 2 + state.scanning.progress * Math.PI * 2); ctx.stroke();
    }
    ctx.restore();

    // off-screen beacon arrow
    if (state.triangulated) {
      const b = state.sites.find((s) => s.kind === KIND_BEACON);
      const bx = b.x - cam.x, by = b.y - cam.y;
      if (bx < 0 || bx > W || by < 0 || by > H) {
        const ang = Math.atan2(by - H / 2, bx - W / 2);
        const ax = W / 2 + Math.cos(ang) * (Math.min(W, H) / 2 - 46);
        const ay = H / 2 + Math.sin(ang) * (Math.min(W, H) / 2 - 46);
        ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang);
        ctx.fillStyle = '#ffd76a';
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -8); ctx.lineTo(-8, 8); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawHud(state, best) {
    const s = state.ship;
    const fitted = state.upgrades.list();
    panel(14, 14, 252, 128 + (fitted.length ? 18 : 0) + (best > 0 ? 18 : 0));
    ctx.fillStyle = '#e8f1ff';
    ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('ISS MERIDIAN', 26, 22);
    bar(26, 58, 228, 12, s.fuel / 100, s.fuel < 25 ? '#ff6b5e' : '#ffb347', 'FUEL', Math.round(s.fuel) + '%');
    bar(26, 92, 228, 12, s.hull / 100, s.hull < 30 ? '#ff6b5e' : '#2ec4e6', 'HULL', Math.round(s.hull) + '%');
    ctx.font = `600 13px ${FONT}`; ctx.fillStyle = '#cfe3ff';
    ctx.fillText('SCIENCE  ' + state.science, 26, 112);
    ctx.fillText('SITES  ' + state.scanned + ' / ' + state.sites.filter((x) => x.kind === KIND_PLANET || x.kind === KIND_ANOMALY).length, 150, 112);
    let rowY = 130;
    if (fitted.length) {
      ctx.fillStyle = '#ffd76a'; ctx.font = `600 11px ${FONT}`;
      ctx.fillText('⬢ ' + fitted.map((u) => u.name).join('  ·  '), 26, rowY);
      rowY += 18;
    }
    if (best > 0) { ctx.fillStyle = '#8fa8c8'; ctx.font = `600 13px ${FONT}`; ctx.fillText('BEST ' + best, 26, rowY); }

    // minimap
    const mw = 196, mh = Math.round(mw * WORLD.height / WORLD.width);
    const mx = W - mw - 14, my = 14;
    panel(mx - 8, my - 8, mw + 16, mh + 30);
    ctx.fillStyle = '#0a1428'; ctx.fillRect(mx, my, mw, mh);
    const sx = mw / WORLD.width, sy = mh / WORLD.height;
    for (const st of state.storms) { ctx.fillStyle = 'rgba(255,120,60,0.5)'; ctx.beginPath(); ctx.arc(mx + st.x * sx, my + st.y * sy, st.r * sx, 0, Math.PI * 2); ctx.fill(); }
    for (const site of state.sites) {
      ctx.fillStyle = site.kind === KIND_BEACON ? '#ffd76a' : site.kind === KIND_DEPOT ? '#f0a35e' : site.scanned ? '#8fe3c0' : '#5eead4';
      ctx.beginPath(); ctx.arc(mx + site.x * sx, my + site.y * sy, site.kind === KIND_BEACON ? 4 : 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(mx + s.x * sx, my + s.y * sy, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#cfe3ff'; ctx.font = `600 11px ${FONT}`;
    ctx.fillText('SECTOR K-9', mx, my + mh + 6);

    // survey log
    const lw = 330, lx = W - lw - 14, ly = my + mh + 40;
    const entries = state.log.slice(-6);
    const lh = 34 + entries.length * 44;
    panel(lx, ly, lw, lh);
    ctx.fillStyle = '#ffd76a'; ctx.font = `700 13px ${FONT}`;
    ctx.fillText('SURVEY LOG', lx + 12, ly + 8);
    ctx.textBaseline = 'top';
    entries.forEach((e, i) => {
      const ey = ly + 30 + i * 44;
      ctx.fillStyle = '#e8f1ff'; ctx.font = `600 12px ${FONT}`;
      ctx.fillText(e.title, lx + 12, ey);
      ctx.fillStyle = '#9fb6d8'; ctx.font = `11px ${FONT}`;
      wrapText(e.text, lx + 12, ey + 15, lw - 24, 13, 2);
    });

    // context hint + message
    let hint = '';
    const near = state.sites.find((x) => (x.kind === KIND_PLANET || x.kind === KIND_ANOMALY) && !x.scanned &&
      Math.hypot(s.x - x.x, s.y - x.y) < 110 + x.radius);
    if (state.scanning) hint = 'Scanning ' + state.scanning.site.name + '… hold position';
    else if (state.refueling) hint = 'Refueling…';
    else if (state.scooping) hint = 'Fuel scoop collecting…';
    else if (near) hint = 'Hold E to scan ' + near.name;
    else if (state.triangulated) hint = 'Beacon triangulated — fly to the Meridian Beacon';
    else hint = 'Scan ' + (SCANS_TO_TRIANGULATE - state.scanned) + ' more site(s) to triangulate the Beacon';
    ctx.font = `600 15px ${FONT}`; ctx.textAlign = 'center';
    const hw = ctx.measureText(hint).width;
    panel(W / 2 - hw / 2 - 14, H - 52, hw + 28, 34, 0.8);
    ctx.fillStyle = '#e8f1ff';
    ctx.fillText(hint, W / 2, H - 44);
    if (state.message && state.time < state.messageUntil) {
      ctx.font = `700 17px ${FONT}`;
      ctx.fillStyle = '#ffd76a';
      ctx.fillText(state.message, W / 2, 26);
    }
    ctx.textAlign = 'left';
  }

  function wrapText(text, x, y, maxW, lineH, maxLines) {
    const words = text.split(' ');
    let line = '', lines = 0;
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y + lines * lineH);
        lines++; line = w;
        if (lines >= maxLines) return;
      } else line = test;
    }
    if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lineH);
  }

  // The discovery card: the moment a scan lands, named and priced, with any
  // upgrade it fitted. Fades in fast, out slow.
  function drawCard(state, time) {
    const card = state.card;
    if (!card || time > card.until) return;
    const fadeIn = Math.min(1, (time - card.born) / 0.25);
    const fadeOut = Math.min(1, (card.until - time) / 0.6);
    const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
    const w = 470, x = W / 2 - w / 2, y = H * 0.16;
    const h = card.upgrade ? 118 : 96;
    ctx.globalAlpha = alpha;
    panel(x, y, w, h, 0.88);
    ctx.strokeStyle = 'rgba(94,234,212,0.7)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#5eead4'; ctx.font = `700 12px ${FONT}`;
    ctx.fillText('DISCOVERY', x + 16, y + 10);
    ctx.fillStyle = '#e8f1ff'; ctx.font = `700 19px ${FONT}`;
    ctx.fillText(card.title, x + 16, y + 26);
    ctx.fillStyle = '#ffd76a'; ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'right';
    ctx.fillText('+' + card.science + ' science', x + w - 16, y + 28);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cfe3ff'; ctx.font = `13px ${FONT}`;
    wrapText(card.text, x + 16, y + 52, w - 32, 16, 2);
    if (card.upgrade) {
      ctx.fillStyle = '#ffd76a'; ctx.font = `600 12.5px ${FONT}`;
      wrapText('⬢ Upgrade fitted: ' + card.upgrade, x + 16, y + 86, w - 32, 15, 2);
    }
    ctx.globalAlpha = 1;
  }

  function centerText(text, y, size, color, weight = 700) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, y);
    ctx.textAlign = 'left';
  }

  function draw(state, screen, best) {
    const time = state.time;
    const cam = camera(state, time);
    drawWorld(state, cam, time);
    // Damage flash: red edges that fade as the hull settles.
    if (state.hurtFlash > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(255,60,40,0)');
      g.addColorStop(1, `rgba(255,60,40,${(state.hurtFlash * 0.4).toFixed(2)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (screen !== SCREEN_TITLE) { drawHud(state, best); drawCard(state, time); }

    if (screen === SCREEN_TITLE) {
      ctx.fillStyle = 'rgba(4,8,18,0.55)'; ctx.fillRect(0, 0, W, H);
      centerText('STARWARD SURVEY', H * 0.3, 64, '#e8f1ff');
      centerText('Chart sector K-9. Scan the worlds. Reach the Beacon.', H * 0.3 + 52, 20, '#9fd8ff', 500);
      centerText('WASD / Arrows or hold mouse — fly      Shift — boost      E — scan      P — pause', H * 0.62, 17, '#cfe3ff', 500);
      centerText('Watch your fuel. Refuel at depots. Mind the drifting storms.', H * 0.62 + 30, 17, '#cfe3ff', 500);
      centerText('Anomalies carry ship upgrades — and the far worlds pay the most science.', H * 0.62 + 58, 17, '#ffd76a', 500);
      centerText('Press Space or click to launch', H * 0.62 + 84, 22, '#ffd76a');
    } else if (screen === SCREEN_PAUSED) {
      ctx.fillStyle = 'rgba(4,8,18,0.6)'; ctx.fillRect(0, 0, W, H);
      centerText('PAUSED', H / 2 - 20, 44, '#e8f1ff');
      centerText('Press P to resume', H / 2 + 24, 18, '#9fd8ff', 500);
    } else if (screen === SCREEN_OVER) {
      ctx.fillStyle = 'rgba(4,8,18,0.62)'; ctx.fillRect(0, 0, W, H);
      centerText(state.won ? 'SURVEY COMPLETE' : 'MISSION LOST', H * 0.32, 52, state.won ? '#8fe3c0' : '#ff8a7a');
      centerText(state.endReason, H * 0.32 + 46, 19, '#cfe3ff', 500);
      centerText('Science ' + state.science + '   •   Sites ' + state.scanned + '   •   Score ' + state.score, H * 0.32 + 92, 22, '#e8f1ff', 600);
      const fitted = state.upgrades.list();
      if (fitted.length) centerText('Upgrades fitted: ' + fitted.map((u) => u.name).join('  ·  '), H * 0.32 + 120, 16, '#ffd76a', 500);
      if (best > 0) centerText('Best score ' + best, H * 0.32 + 126, 17, '#9fd8ff', 500);
      centerText('Press Space or click to fly again', H * 0.32 + 176, 20, '#ffd76a');
    }
  }

  return { draw, size: () => ({ W, H }), shipScreen: (state) => {
    const cam = camera(state, state.time);
    return { x: state.ship.x - cam.x, y: state.ship.y - cam.y };
  } };
}
