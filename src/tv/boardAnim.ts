// Small balance-board picture (side view) that shows kids what to do without reading:
// "live" follows the real tilt, "demo" shows "tilt right and hold" in a loop, "flat" stays level.

export const BOARD_MAX_DEG = 14;

/** Pivot = top of the roller under the board */
const PIVOT = '0 9';

export const BOARD_SVG = `<svg viewBox="-60 -30 120 56" aria-hidden="true">
  <rect x="-56" y="22" width="112" height="3" rx="1.5" fill="rgba(255,255,255,.35)"/>
  <path d="M-13 22 A13 13 0 0 1 13 22 Z" fill="#c98b52"/>
  <g class="tilt">
    <rect x="-52" y="3" width="104" height="6" rx="3" fill="#ffd23f" stroke="#e0a800" stroke-width="1"/>
    <rect x="-8" y="-1" width="16" height="4" rx="1.5" fill="#1d2433"/>
    <rect x="-6.5" y="-0.4" width="13" height="2.6" rx="1" fill="#4cc9f0"/>
    <ellipse cx="-30" cy="1" rx="9" ry="3" fill="#ff5d8f"/>
    <ellipse cx="30" cy="1" rx="9" ry="3" fill="#ff5d8f"/>
  </g>
</svg>`;

const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** Demo loop (3.2 s): tilt right, hold, back to level, short rest. Degrees, right = positive. */
export function demoAngle(time: number): number {
  const p = ((time % 3.2) + 3.2) % 3.2;
  if (p < 0.7) return BOARD_MAX_DEG * smooth(p / 0.7);
  if (p < 2.2) return BOARD_MAX_DEG;
  if (p < 2.8) return BOARD_MAX_DEG * (1 - smooth((p - 2.2) / 0.6));
  return 0;
}

/** Updates all visible board pictures. steer: -1..1 for "live" mode. */
export function updateBoards(root: ParentNode, steer: number, time: number) {
  for (const el of root.querySelectorAll<HTMLElement>('.boardAnim')) {
    if (el.offsetParent === null) continue; // hidden: no work
    let g = el.querySelector('.tilt');
    if (!g) {
      el.insertAdjacentHTML('afterbegin', BOARD_SVG);
      g = el.querySelector('.tilt')!;
    }
    const mode = el.dataset.mode;
    const deg = mode === 'live' ? Math.max(-1, Math.min(1, steer)) * BOARD_MAX_DEG : mode === 'demo' ? demoAngle(time) : 0;
    g.setAttribute('transform', `rotate(${deg.toFixed(1)} ${PIVOT})`);
  }
}
