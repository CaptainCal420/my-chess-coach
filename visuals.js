// Broadcast Chess Telestrator & Animated Motion-Graphics Overlay (visuals.js)
// Draws perimeter-trimmed curved trajectories, flowing threat rays, radar reticles,
// center-control quadrants, rook-file beams, castling shields, and mating nets
// WITHOUT ever covering piece faces or cluttering interactive puzzle turns.

import { Chess } from './vendor/chess.js';

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

function sqCenter(sq, flipped) {
  const file = sq.charCodeAt(0) - 97; // 0..7
  const rank = 8 - Number(sq[1]);     // 0..7 (0 = rank 8)
  const col = flipped ? 7 - file : file;
  const row = flipped ? 7 - rank : rank;
  return { x: col * 100 + 50, y: row * 100 + 50, col, row };
}

function sqTopLeft(sq, flipped) {
  const c = sqCenter(sq, flipped);
  return { x: c.col * 100, y: c.row * 100 };
}

/**
 * Compute a smooth quadratic Bezier path between two squares, trimmed at `startTrim` and `endTrim`
 * so the line starts and ends cleanly at the edge ring of each piece rather than covering the piece!
 */
function buildTrimmedCurve(fromSq, toSq, flipped, { curvature = 0.16, startTrim = 34, endTrim = 36 } = {}) {
  const p1 = sqCenter(fromSq, flipped);
  const p2 = sqCenter(toSq, flipped);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy) || 1;

  // Perpendicular normal for subtle elegant curve
  const nx = -dy / dist;
  const ny = dx / dist;
  const bend = Math.min(58, dist * curvature);
  const cx = (p1.x + p2.x) / 2 + nx * bend;
  const cy = (p1.y + p2.y) / 2 + ny * bend;

  // Direction from p1 toward control point for clean start trim
  const d1x = cx - p1.x;
  const d1y = cy - p1.y;
  const l1 = Math.hypot(d1x, d1y) || 1;
  const sx = p1.x + (d1x / l1) * Math.min(startTrim, dist * 0.32);
  const sy = p1.y + (d1y / l1) * Math.min(startTrim, dist * 0.32);

  // Direction from control point toward p2 for clean end trim + arrowhead angle
  const d2x = p2.x - cx;
  const d2y = p2.y - cy;
  const l2 = Math.hypot(d2x, d2y) || 1;
  const ex = p2.x - (d2x / l2) * Math.min(endTrim, dist * 0.34);
  const ey = p2.y - (d2y / l2) * Math.min(endTrim, dist * 0.34);
  const angleDeg = (Math.atan2(d2y, d2x) * 180) / Math.PI;

  const approxLen = Math.round(dist * 1.12);
  return {
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    sx,
    sy,
    ex,
    ey,
    cx,
    cy,
    p1,
    p2,
    angleDeg,
    approxLen
  };
}

function renderChevronHead(x, y, angleDeg, color, casingColor = 'rgba(8, 12, 20, 0.9)', cls = '') {
  return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})" class="${cls}">
    <path d="M -15 -9.5 L 4 0 L -15 9.5" fill="none" stroke="${casingColor}" stroke-width="8.4" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M -15 -9.5 L 4 0 L -15 9.5" fill="none" stroke="${color}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round" />
  </g>`;
}

function renderPerimeterRing(sq, flipped, color, variant = 'pulse') {
  const c = sqCenter(sq, flipped);
  const darkRing = 'rgba(8, 12, 20, 0.85)';
  if (variant === 'danger') {
    return `<g class="tele-reticle-danger" transform="translate(${c.x}, ${c.y})">
      <circle r="41" fill="none" stroke="${darkRing}" stroke-width="5.8" stroke-dasharray="14 8" class="tele-spin-slow" />
      <circle r="41" fill="none" stroke="${color}" stroke-width="3.2" stroke-dasharray="14 8" class="tele-spin-slow" />
      <circle r="34" fill="rgba(255, 42, 85, 0.18)" stroke="${color}" stroke-width="2.6" class="tele-pulse" />
    </g>`;
  }
  if (variant === 'target') {
    return `<g class="tele-reticle-target" transform="translate(${c.x}, ${c.y})">
      <circle r="39" fill="rgba(0, 255, 136, 0.16)" stroke="${darkRing}" stroke-width="6" class="tele-pulse" />
      <circle r="39" fill="none" stroke="${color}" stroke-width="3.4" class="tele-pulse" />
      <circle r="45" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="7 7" class="tele-spin-slow" />
    </g>`;
  }
  return `<g transform="translate(${c.x}, ${c.y})">
    <circle r="38" fill="none" stroke="${darkRing}" stroke-width="5.2" class="tele-pulse" />
    <circle r="38" fill="none" stroke="${color}" stroke-width="2.8" class="tele-pulse" />
  </g>`;
}

function renderCalloutBadge(sq, flipped, label, theme = 'cyan') {
  const tl = sqTopLeft(sq, flipped);
  const colors = {
    gold: { bg: '#10141d', border: '#00e5ff', text: '#7ef9ff' },
    red: { bg: '#1f060d', border: '#ff2a55', text: '#ffd1dc' },
    green: { bg: '#041f13', border: '#00ff88', text: '#b8ffe0' },
    cyan: { bg: '#071929', border: '#00e5ff', text: '#b8f7ff' }
  };
  const c = colors[theme] || colors.cyan;
  const width = Math.max(58, label.length * 8.6 + 16);
  const bx = Math.max(6, Math.min(794 - width, tl.x + 50 - width / 2));
  const by = tl.y < 80 ? tl.y + 75 : tl.y + 3;

  return `<g class="tele-badge-pop">
    <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${width.toFixed(1)}" height="21" rx="6"
          fill="${c.bg}" stroke="${c.border}" stroke-width="1.8" />
    <text x="${(bx + width / 2).toFixed(1)}" y="${(by + 14.5).toFixed(1)}"
          text-anchor="middle" fill="${c.text}" font-size="11.4" font-weight="800"
          font-family="Plus Jakarta Sans, system-ui, sans-serif" letter-spacing="0.45">${label}</text>
  </g>`;
}

/**
 * Find concrete threats created by the move on `fenAfter` so we can animate live threat rays!
 */
function findThreatRays(entry) {
  const rays = [];
  try {
    const after = new Chess(entry.fenAfter);
    const moverColor = entry.color;
    const targetColor = moverColor === 'w' ? 'b' : 'w';
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const grid = after.board();

    // 1. If the move gave check, draw a check ray from `entry.to` to the enemy king!
    if (entry.san.includes('+') || entry.san.includes('#')) {
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const p = grid[r][f];
          if (p && p.color === targetColor && p.type === 'k') {
            rays.push({
              from: entry.to,
              to: `${files[f]}${8 - r}`,
              label: entry.san.includes('#') ? 'CHECKMATE' : 'CHECK!',
              priority: 100
            });
          }
        }
      }
    }

    // 2. Check what squares the piece that just landed on `entry.to` directly attacks!
    // Put a temporary turn flip to inspect attacks from `entry.to`
    const fenParts = entry.fenAfter.split(' ');
    fenParts[1] = moverColor;
    fenParts[3] = '-';
    const probe = new Chess(fenParts.join(' '));
    const pseudoAttacks = probe.moves({ square: entry.to, verbose: true });
    for (const m of pseudoAttacks) {
      const victim = after.get(m.to);
      if (victim && victim.color === targetColor) {
        const undefended = !after.isAttacked(m.to, targetColor);
        const val = PIECE_VALUES[victim.type] || 1;
        const myVal = PIECE_VALUES[entry.piece] || 1;
        if (undefended || val > myVal || val >= 5) {
          rays.push({
            from: entry.to,
            to: m.to,
            label: undefended ? 'UNDEFENDED' : 'THREAT',
            priority: (undefended ? 20 : 10) + val
          });
        }
      }
    }

    // 3. Special opening diagonal watch: Bc4 / Bc5 eyeing f7 / f2
    if (entry.piece === 'b' && (entry.to === 'c4' || entry.to === 'c5') && entry.moveNumber <= 10) {
      const fSq = moverColor === 'w' ? 'f7' : 'f2';
      if (!rays.some((r) => r.to === fSq)) {
        rays.push({ from: entry.to, to: fSq, label: `EYES ${fSq.toUpperCase()}`, priority: 8 });
      }
    }
  } catch {
    // ignore probe errors on check/mate edge cases
  }

  rays.sort((a, b) => b.priority - a.priority);
  return rays.slice(0, 2);
}

/**
 * Build complete animated SVG telestrator markup for the current turn.
 * `phase`:
 *   - 'beat1': shows what happened on the board (move arc, zones, threat/refutation rays)
 *   - 'beat2': adds Captain Calico's recommended alternative plan (if move was a slip/good alternative)
 */
export function buildTelestratorSvg(entry, { flipped = false, userColor = 'w', phase = 'beat2' } = {}) {
  if (!entry) return '';

  const defs = `<defs>
    <filter id="teleGlowCyan" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.75" />
    </filter>
    <filter id="teleGlowRed" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.8" />
    </filter>
    <filter id="teleGlowGreen" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.8" />
    </filter>
    <linearGradient id="rookBeamGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#00e5ff" stop-opacity="0.06" />
      <stop offset="50%" stop-color="#00e5ff" stop-opacity="0.24" />
      <stop offset="100%" stop-color="#00e5ff" stop-opacity="0.06" />
    </linearGradient>
  </defs>`;

  const layers = [];
  const badges = [];
  const isUser = entry.color === userColor;
  const isSlip = entry.classification === 'blunder' || entry.classification === 'mistake' || entry.classification === 'inaccuracy';

  // --- 1. Strategic Zone Overlays (High-Contrast Electric Cyan + Dark Casing) ---
  const voiceClip = entry.coach?.voiceClip || '';

  if (voiceClip === 'turn_center_open' || (entry.moveNumber <= 3 && entry.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(entry.to))) {
    layers.push(`<rect x="302" y="302" width="196" height="196" rx="10"
      fill="rgba(0, 229, 255, 0.1)" stroke="rgba(8, 12, 20, 0.85)" stroke-width="6"
      stroke-dasharray="14 9" class="tele-zone-breathe" />`);
    layers.push(`<rect x="302" y="302" width="196" height="196" rx="10"
      fill="none" stroke="#00e5ff" stroke-width="3.2"
      stroke-dasharray="14 9" class="tele-zone-breathe" />`);
    layers.push(`<g class="tele-badge-pop">
      <rect x="334" y="276" width="132" height="22" rx="6" fill="#071929" stroke="#00e5ff" stroke-width="1.8" />
      <text x="400" y="291" text-anchor="middle" fill="#b8f7ff" font-size="11" font-weight="800"
        font-family="Plus Jakarta Sans, system-ui, sans-serif" letter-spacing="0.9">CENTER CONTROL</text>
    </g>`);
  }

  if (voiceClip === 'turn_rook_file' || (entry.piece === 'r' && !entry.captured && !isSlip)) {
    const c = sqCenter(entry.to, flipped);
    layers.push(`<rect x="${c.col * 100 + 8}" y="8" width="84" height="784" rx="10"
      fill="url(#rookBeamGrad)" stroke="#00e5ff" stroke-width="2.6" stroke-dasharray="12 8" class="tele-zone-breathe" />`);
  }

  if (entry.san === 'O-O' || entry.san === 'O-O-O') {
    const kCenter = sqCenter(entry.to, flipped);
    const shieldRank = entry.color === 'w' ? '2' : '7';
    const shieldFiles = entry.san === 'O-O' ? ['f', 'g', 'h'] : ['a', 'b', 'c'];
    for (const sf of shieldFiles) {
      const tl = sqTopLeft(`${sf}${shieldRank}`, flipped);
      layers.push(`<rect x="${tl.x + 6}" y="${tl.y + 6}" width="88" height="88" rx="10"
        fill="rgba(0, 229, 255, 0.14)" stroke="rgba(8, 12, 20, 0.8)" stroke-width="5" stroke-dasharray="9 6" />`);
      layers.push(`<rect x="${tl.x + 6}" y="${tl.y + 6}" width="88" height="88" rx="10"
        fill="none" stroke="#00e5ff" stroke-width="2.6" stroke-dasharray="9 6" class="tele-zone-breathe" />`);
    }
    badges.push(renderCalloutBadge(entry.to, flipped, 'KING SAFE', 'cyan'));
    layers.push(`<circle cx="${kCenter.x}" cy="${kCenter.y}" r="42" fill="none" stroke="#00e5ff" stroke-width="3.2" class="tele-pulse" />`);
  }

  // --- 2. Trajectory Arc of the Move Just Played (Electric Cyan with Dark Obsidian Casing — Vivid on ALL Squares!) ---
  const moveCore = isSlip && isUser ? '#ff4d6d' : '#00e5ff';
  const moveCasing = isSlip && isUser ? 'rgba(28, 4, 10, 0.92)' : 'rgba(6, 18, 30, 0.92)';
  const curvature = entry.piece === 'n' ? 0.3 : 0.13;
  const playedCurve = buildTrimmedCurve(entry.from, entry.to, flipped, { curvature });
  layers.push(`<g filter="${isSlip && isUser ? 'url(#teleGlowRed)' : 'url(#teleGlowCyan)'}">
    <circle cx="${playedCurve.p1.x}" cy="${playedCurve.p1.y}" r="11" fill="rgba(6, 18, 30, 0.75)" stroke="${moveCore}" stroke-width="3" />
    <path d="${playedCurve.d}" fill="none" stroke="${moveCasing}" stroke-width="9.6" stroke-linecap="round"
          stroke-dasharray="${playedCurve.approxLen}" stroke-dashoffset="${playedCurve.approxLen}"
          class="tele-draw-line" />
    <path d="${playedCurve.d}" fill="none" stroke="${moveCore}" stroke-width="5.2" stroke-linecap="round"
          stroke-dasharray="${playedCurve.approxLen}" stroke-dashoffset="${playedCurve.approxLen}"
          class="tele-draw-line" />
    ${renderChevronHead(playedCurve.ex, playedCurve.ey, playedCurve.angleDeg, moveCore, moveCasing, 'tele-head-appear')}
  </g>`);

  // --- 3. Active Threat Rays OR Blunder Refutation Ray (Vivid Hot Crimson #ff2a55 with Dark Casing!) ---
  if (isUser && isSlip && entry.pvAfterPlayed?.length >= 1) {
    const refUci = entry.pvAfterPlayed[0];
    if (refUci && refUci.length >= 4) {
      const rFrom = refUci.slice(0, 2);
      const rTo = refUci.slice(2, 4);
      const refCurve = buildTrimmedCurve(rFrom, rTo, flipped, { curvature: -0.18 });
      layers.push(`<g filter="url(#teleGlowRed)">
        <path d="${refCurve.d}" fill="none" stroke="rgba(26, 4, 10, 0.92)" stroke-width="9.2" stroke-linecap="round"
              stroke-dasharray="13 10" class="tele-flow-dash" />
        <path d="${refCurve.d}" fill="none" stroke="#ff2a55" stroke-width="5" stroke-linecap="round"
              stroke-dasharray="13 10" class="tele-flow-dash" />
        ${renderChevronHead(refCurve.ex, refCurve.ey, refCurve.angleDeg, '#ff2a55', 'rgba(26, 4, 10, 0.92)')}
        ${renderPerimeterRing(rTo, flipped, '#ff2a55', 'danger')}
      </g>`);
      const tagLabel = entry.coach?.tags?.includes('hung-piece')
        ? 'HANGING!'
        : entry.coach?.tags?.includes('trapped-piece')
        ? 'TRAPPED!'
        : entry.coach?.tags?.includes('ignored-threat')
        ? 'EXPOSED!'
        : 'PUNISHES';
      badges.push(renderCalloutBadge(rTo, flipped, tagLabel, 'red'));
    }
  } else {
    const threats = findThreatRays(entry);
    for (const t of threats) {
      const tCurve = buildTrimmedCurve(t.from, t.to, flipped, { curvature: 0.16 });
      const rayCore = !isUser ? '#ff2a55' : '#ff9f1c';
      const rayCasing = !isUser ? 'rgba(26, 4, 10, 0.92)' : 'rgba(28, 14, 2, 0.92)';
      layers.push(`<g filter="url(#teleGlowRed)">
        <path d="${tCurve.d}" fill="none" stroke="${rayCasing}" stroke-width="8.8" stroke-linecap="round"
              stroke-dasharray="13 10" class="tele-flow-dash" />
        <path d="${tCurve.d}" fill="none" stroke="${rayCore}" stroke-width="4.8" stroke-linecap="round"
              stroke-dasharray="13 10" class="tele-flow-dash" />
        ${renderChevronHead(tCurve.ex, tCurve.ey, tCurve.angleDeg, rayCore, rayCasing)}
        ${renderPerimeterRing(t.to, flipped, rayCore, 'danger')}
      </g>`);
      badges.push(renderCalloutBadge(t.to, flipped, t.label, 'red'));
    }
  }

  // --- 4. Beat 2: Captain Calico's Recommended Course (Electric Neon Emerald #00ff88 with Dark Casing!) ---
  if (phase === 'beat2') {
    if ((isSlip || (entry.classification === 'good' && entry.winDrop >= 5)) && entry.bestUci?.length >= 4) {
      const bFrom = entry.bestUci.slice(0, 2);
      const bTo = entry.bestUci.slice(2, 4);
      const bestCurve = buildTrimmedCurve(bFrom, bTo, flipped, { curvature: -0.22 });
      const greenCasing = 'rgba(3, 24, 14, 0.94)';
      layers.push(`<g filter="url(#teleGlowGreen)" class="tele-beat2-enter">
        ${renderPerimeterRing(bFrom, flipped, '#00ff88', 'pulse')}
        <path d="${bestCurve.d}" fill="none" stroke="${greenCasing}" stroke-width="10" stroke-linecap="round"
              stroke-dasharray="${bestCurve.approxLen}" stroke-dashoffset="${bestCurve.approxLen}"
              class="tele-draw-line" />
        <path d="${bestCurve.d}" fill="none" stroke="#00ff88" stroke-width="5.6" stroke-linecap="round"
              stroke-dasharray="${bestCurve.approxLen}" stroke-dashoffset="${bestCurve.approxLen}"
              class="tele-draw-line" />
        ${renderChevronHead(bestCurve.ex, bestCurve.ey, bestCurve.angleDeg, '#00ff88', greenCasing, 'tele-head-appear')}
        ${renderPerimeterRing(bTo, flipped, '#00ff88', 'target')}
      </g>`);
      badges.push(renderCalloutBadge(bTo, flipped, `BETTER: ${entry.bestSan}`, 'green'));
    } else if (!isUser && (entry.classification === 'blunder' || entry.classification === 'mistake') && entry.pvAfterPlayed?.length >= 1) {
      const punishUci = entry.pvAfterPlayed[0];
      if (punishUci && punishUci.length >= 4) {
        const pFrom = punishUci.slice(0, 2);
        const pTo = punishUci.slice(2, 4);
        const pCurve = buildTrimmedCurve(pFrom, pTo, flipped, { curvature: 0.2 });
        const greenCasing = 'rgba(3, 24, 14, 0.94)';
        layers.push(`<g filter="url(#teleGlowGreen)" class="tele-beat2-enter">
          <path d="${pCurve.d}" fill="none" stroke="${greenCasing}" stroke-width="10" stroke-linecap="round"
                stroke-dasharray="${pCurve.approxLen}" stroke-dashoffset="${pCurve.approxLen}"
                class="tele-draw-line" />
          <path d="${pCurve.d}" fill="none" stroke="#00ff88" stroke-width="5.6" stroke-linecap="round"
                stroke-dasharray="${pCurve.approxLen}" stroke-dashoffset="${pCurve.approxLen}"
                class="tele-draw-line" />
          ${renderChevronHead(pCurve.ex, pCurve.ey, pCurve.angleDeg, '#00ff88', greenCasing, 'tele-head-appear')}
          ${renderPerimeterRing(pTo, flipped, '#00ff88', 'target')}
        </g>`);
        badges.push(renderCalloutBadge(pTo, flipped, 'OPPORTUNITY', 'green'));
      }
    }
  }

  // --- 5. Checkmate Victory Crown Burst ---
  if (entry.san.includes('#')) {
    const c = sqCenter(entry.to, flipped);
    layers.push(`<g transform="translate(${c.x}, ${c.y})">
      <circle r="46" fill="none" stroke="#00e5ff" stroke-width="4" class="tele-burst-ring" />
    </g>`);
  }

  return defs + layers.join('\n') + '\n' + badges.join('\n');
}

/** Plain arrows and rings, for the playing, opening and puzzle boards. */
const INK = { good: ['#00ff88', 'rgba(3, 24, 14, 0.94)'], bad: ['#ff2a55', 'rgba(26, 4, 10, 0.92)'], plain: ['#00e5ff', 'rgba(6, 18, 30, 0.92)'] };
export function buildArrowsSvg({ arrows = [], rings = [] } = {}, flipped = false) {
  return arrows.map(([from, to, tone = 'plain']) => {
    const [core, casing] = INK[tone], c = buildTrimmedCurve(from, to, flipped, { curvature: 0.08 });
    return `<g><path d="${c.d}" fill="none" stroke="${casing}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${c.approxLen}" stroke-dashoffset="${c.approxLen}" class="tele-draw-line" />
      <path d="${c.d}" fill="none" stroke="${core}" stroke-width="5.6" stroke-linecap="round" stroke-dasharray="${c.approxLen}" stroke-dashoffset="${c.approxLen}" class="tele-draw-line" />
      ${renderChevronHead(c.ex, c.ey, c.angleDeg, core, casing, 'tele-head-appear')}</g>`;
  }).join('') + rings.map(([sq, tone = 'good']) => renderPerimeterRing(sq, flipped, INK[tone][0], tone === 'bad' ? 'danger' : 'pulse')).join('');
}
