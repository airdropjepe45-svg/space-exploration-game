// Keyboard + mouse input. WASD/arrows thrust; holding the mouse steers the ship
// toward the pointer; E (or the on-screen prompt) scans; Shift boosts.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  let pointer = null; // {x, y} in canvas pixels while held

  const down = (e) => {
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') actions |= ACTION_CONFIRM;
    if (e.code === 'KeyP' || e.code === 'Escape') actions |= ACTION_PAUSE;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  };
  const up = (e) => keys.delete(e.code);
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);

  canvas.addEventListener('pointerdown', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    actions |= ACTION_CONFIRM;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointer) pointer = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointerup', () => { pointer = null; });

  return {
    // Thrust vector for this frame. `shipScreen` is the ship's screen position,
    // used to turn a held pointer into a steering direction.
    read(shipScreen) {
      let x = 0, y = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
      if (x === 0 && y === 0 && pointer && shipScreen) {
        const dx = pointer.x - shipScreen.x;
        const dy = pointer.y - shipScreen.y;
        const d = Math.hypot(dx, dy);
        if (d > 24) { x = dx / d; y = dy / d; }
      }
      return {
        x, y,
        boost: keys.has('ShiftLeft') || keys.has('ShiftRight'),
        scan: keys.has('KeyE') || keys.has('KeyF') || pointer !== null,
      };
    },
    takeActions() {
      const a = actions;
      actions = 0;
      return a;
    },
  };
}
