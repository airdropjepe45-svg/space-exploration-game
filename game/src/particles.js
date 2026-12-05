// Short-lived particles: impact sparks, scan-complete bursts, fuel-scoop motes.
// Simulation only — the renderer draws whatever sits in state.particles.
// A particle is {x, y, vx, vy, life, maxLife, r, color}; life counts down.

export function spawnParticle(list, p) {
  list.push({
    x: p.x, y: p.y,
    vx: p.vx || 0, vy: p.vy || 0,
    life: p.life, maxLife: p.life,
    r: p.r || 2, color: p.color || '#9fd8ff',
  });
}

// A radial spray of `count` particles from (x, y).
export function burst(list, x, y, count, color, speed, life, random) {
  for (let i = 0; i < count; i++) {
    const a = random.range(0, Math.PI * 2);
    const v = speed * random.range(0.35, 1);
    spawnParticle(list, {
      x, y,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: life * random.range(0.6, 1.15),
      r: random.range(1.4, 3.2),
      color,
    });
  }
}

export function updateParticles(list, dt) {
  for (const p of list) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-1.6 * dt);
    p.vy *= Math.exp(-1.6 * dt);
    p.life -= dt;
  }
  return list.filter((p) => p.life > 0);
}
