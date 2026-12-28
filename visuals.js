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

function renderChevronHead(x, y, angleDeg, color, cls = '') {
  return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})" class="${cls}">
    <path d="M -13 -8 L 3 0 L -13 8" fill="none" stroke="${color}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" />
  </g>`;
}

function renderPerimeterRing(sq, flipped, color, variant = 'pulse') {
  const c = sqCenter(sq, flipped);
  if (variant === 'danger') {
    return `<g class="tele-reticle-danger" transform="translate(${c.x}, ${c.y})">
      <circle r="41" fill="none" stroke="${color}" stroke-width="2.6" stroke-dasharray="14 8" class="tele-spin-slow" />
      <circle r="34" fill="rgba(239, 83, 80, 0.12)" stroke="${color}" stroke-width="2" class="tele-pulse" />
    </g>`;
  }
  if (variant === 'target') {
    return `<g class="tele-reticle-target" transform="translate(${c.x}, ${c.y})">
      <circle r="39" fill="rgba(46, 196, 122, 0.1)" stroke="${color}" stroke-width="2.6" class="tele-pulse" />
      <circle r="45" fill="none" stroke="${color}" stroke-width="1.4" stroke-dasharray="6 8" opacity="0.75" class="tele-spin-slow" />
    </g>`;
  }
  return `<g transform="translate(${c.x}, ${c.y})">
    <circle r="38" fill="none" stroke="${color}" stroke-width="2.2" opacity="0.65" class="tele-pulse" />
  </g>`;
}

function renderCalloutBadge(sq, flipped, label, theme = 'gold') {
  const tl = sqTopLeft(sq, flipped);
  const colors = {
    gold: { bg: 'rgba(20, 16, 10, 0.88)', border: '#f7cd70', text: '#fde68a' },
    red: { bg: 'rgba(32, 10, 14, 0.9)', border: '#ff6b6b', text: '#fecaca' },
    green: { bg: 'rgba(9, 28, 20, 0.9)', border: '#34d399', text: '#a7f3d0' },
    cyan: { bg: 'rgba(10, 24, 36, 0.9)', border: '#4cc9f0', text: '#bae6fd' }
  };
  const c = colors[theme] || colors.gold;
  const width = Math.max(54, label.length * 8.4 + 14);
  // Position neatly along top edge of square (or bottom edge if top row) so piece face stays visible
  const bx = Math.max(6, Math.min(794 - width, tl.x + 50 - width / 2));
  const by = tl.y < 80 ? tl.y + 76 : tl.y + 4;

  return `<g class="tele-badge-pop">
    <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${width.toFixed(1)}" height="20" rx="6"
          fill="${c.bg}" stroke="${c.border}" stroke-width="1.4" />
    <text x="${(bx + width / 2).toFixed(1)}" y="${(by + 13.8).toFixed(1)}"
          text-anchor="middle" fill="${c.text}" font-size="11.2" font-weight="800"
          font-family="Plus Jakarta Sans, system-ui, sans-serif" letter-spacing="0.4">${label}</text>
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
    <filter id="teleGlowGold" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="3.5" result="blur" />
      <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
    <filter id="teleGlowRed" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="4" result="blur" />
      <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
    <filter id="teleGlowGreen" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="3.8" result="blur" />
      <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
    <linearGradient id="rookBeamGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f7cd70" stop-opacity="0.03" />
      <stop offset="50%" stop-color="#f7cd70" stop-opacity="0.2" />
      <stop offset="100%" stop-color="#f7cd70" stop-opacity="0.03" />
    </linearGradient>
  </defs>`;

  const layers = [];
  const isUser = entry.color === userColor;
  const isSlip = entry.classification === 'blunder' || entry.classification === 'mistake' || entry.classification === 'inaccuracy';

  // --- 1. Strategic Zone Overlays (Center Box / Rook File Beam / Castling Shield / Checkmate Burst) ---
  const voiceClip = entry.coach?.voiceClip || '';

  if (voiceClip === 'turn_center_open' || (entry.moveNumber <= 3 && entry.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(entry.to))) {
    // 2x2 glowing center-control quadrant frame (d4, e4, d5, e5 => cols 3..4, rows 3..4 regardless of flip!)
    layers.push(`<rect x="203" y="203" width="394" height="394" rx="14" fill="none" stroke="rgba(247, 205, 112, 0.14)" stroke-width="1.5" stroke-dasharray="8 8" />`);
    layers.push(`<rect x="302" y="302" width="196" height="196" rx="10"
      fill="rgba(247, 205, 112, 0.08)" stroke="#f7cd70" stroke-width="2.4"
      stroke-dasharray="12 8" class="tele-zone-breathe" />`);
    layers.push(`<g class="tele-badge-pop">
      <rect x="336" y="278" width="128" height="20" rx="6" fill="rgba(20, 16, 10, 0.88)" stroke="#f7cd70" stroke-width="1.4" />
      <text x="400" y="291.8" text-anchor="middle" fill="#fde68a" font-size="10.8" font-weight="800"
        font-family="Plus Jakarta Sans, system-ui, sans-serif" letter-spacing="0.9">CENTER CONTROL</text>
    </g>`);
  }

  if (voiceClip === 'turn_rook_file' || (entry.piece === 'r' && !entry.captured && !isSlip)) {
    const c = sqCenter(entry.to, flipped);
    layers.push(`<rect x="${c.col * 100 + 8}" y="8" width="84" height="784" rx="10"
      fill="url(#rookBeamGrad)" stroke="rgba(247, 205, 112, 0.35)" stroke-width="1.6" stroke-dasharray="10 8" class="tele-zone-breathe" />`);
  }

  if (entry.san === 'O-O' || entry.san === 'O-O-O') {
    // Protective fortress shield over castled king & pawn wall
    const kCenter = sqCenter(entry.to, flipped);
    const shieldRank = entry.color === 'w' ? '2' : '7';
    const shieldFiles = entry.san === 'O-O' ? ['f', 'g', 'h'] : ['a', 'b', 'c'];
    for (const sf of shieldFiles) {
      const tl = sqTopLeft(`${sf}${shieldRank}`, flipped);
      layers.push(`<rect x="${tl.x + 6}" y="${tl.y + 6}" width="88" height="88" rx="10"
        fill="rgba(76, 201, 240, 0.1)" stroke="#4cc9f0" stroke-width="1.8" stroke-dasharray="8 6" class="tele-zone-breathe" />`);
    }
    layers.push(renderCalloutBadge(entry.to, flipped, 'KING SAFE', 'cyan'));
    layers.push(`<circle cx="${kCenter.x}" cy="${kCenter.y}" r="42" fill="none" stroke="#4cc9f0" stroke-width="2.4" class="tele-pulse" />`);
  }

  // --- 2. Trajectory Arc of the Move Just Played ---
  const moveColor = isSlip && isUser ? '#ff7b72' : '#f7cd70';
  const curvature = entry.piece === 'n' ? 0.3 : 0.13;
  const playedCurve = buildTrimmedCurve(entry.from, entry.to, flipped, { curvature });
  layers.push(`<g filter="${isSlip && isUser ? 'url(#teleGlowRed)' : 'url(#teleGlowGold)'}" class="tele-fade-settle">
    <circle cx="${playedCurve.p1.x}" cy="${playedCurve.p1.y}" r="10" fill="none" stroke="${moveColor}" stroke-width="2.2" opacity="0.6" />
    <path d="${playedCurve.d}" fill="none" stroke="${moveColor}" stroke-width="4.5" stroke-linecap="round"
          stroke-dasharray="${playedCurve.approxLen}" stroke-dashoffset="${playedCurve.approxLen}"
          class="tele-draw-line" />
    ${renderChevronHead(playedCurve.ex, playedCurve.ey, playedCurve.angleDeg, moveColor, 'tele-head-appear')}
  </g>`);

  // --- 3. Active Threat Rays OR Blunder Refutation Ray ---
  if (isUser && isSlip && entry.pvAfterPlayed?.length >= 1) {
    // Show WHY this move hurt: animate the opponent's punishing refutation ray in pulsing crimson!
    const refUci = entry.pvAfterPlayed[0];
    if (refUci && refUci.length >= 4) {
      const rFrom = refUci.slice(0, 2);
      const rTo = refUci.slice(2, 4);
      const refCurve = buildTrimmedCurve(rFrom, rTo, flipped, { curvature: -0.18 });
      layers.push(`<g filter="url(#teleGlowRed)">
        <path d="${refCurve.d}" fill="none" stroke="#ff5a5f" stroke-width="3.8" stroke-linecap="round"
              stroke-dasharray="11 9" class="tele-flow-dash" />
        ${renderChevronHead(refCurve.ex, refCurve.ey, refCurve.angleDeg, '#ff5a5f')}
        ${renderPerimeterRing(rTo, flipped, '#ff5a5f', 'danger')}
      </g>`);
      const tagLabel = entry.coach?.tags?.includes('hung-piece')
        ? 'HANGING!'
        : entry.coach?.tags?.includes('trapped-piece')
        ? 'TRAPPED!'
        : entry.coach?.tags?.includes('ignored-threat')
        ? 'EXPOSED!'
        : 'PUNISHES';
      layers.push(renderCalloutBadge(rTo, flipped, tagLabel, 'red'));
    }
  } else {
    // Show active threats / checks / pins created by this move!
    const threats = findThreatRays(entry);
    for (const t of threats) {
      const tCurve = buildTrimmedCurve(t.from, t.to, flipped, { curvature: 0.16 });
      const rayColor = !isUser ? '#ff5a5f' : '#f59e0b';
      layers.push(`<g filter="url(#teleGlowRed)">
        <path d="${tCurve.d}" fill="none" stroke="${rayColor}" stroke-width="3.4" stroke-linecap="round"
              stroke-dasharray="10 8" class="tele-flow-dash" />
        ${renderChevronHead(tCurve.ex, tCurve.ey, tCurve.angleDeg, rayColor)}
        ${renderPerimeterRing(t.to, flipped, rayColor, 'danger')}
      </g>`);
      layers.push(renderCalloutBadge(t.to, flipped, t.label, !isUser ? 'red' : 'gold'));
    }
  }

  // --- 4. Beat 2: Captain Calico's Recommended Compass Course (Sequenced after Beat 1!) ---
  if (phase === 'beat2') {
    if (isUser && (isSlip || (entry.classification === 'good' && entry.winDrop >= 5)) && entry.bestUci?.length >= 4) {
      const bFrom = entry.bestUci.slice(0, 2);
      const bTo = entry.bestUci.slice(2, 4);
      const bestCurve = buildTrimmedCurve(bFrom, bTo, flipped, { curvature: -0.22 });
      layers.push(`<g filter="url(#teleGlowGreen)" class="tele-beat2-enter">
        ${renderPerimeterRing(bFrom, flipped, '#34d399', 'pulse')}
        <path d="${bestCurve.d}" fill="none" stroke="#34d399" stroke-width="4.6" stroke-linecap="round"
              stroke-dasharray="${bestCurve.approxLen}" stroke-dashoffset="${bestCurve.approxLen}"
              class="tele-draw-line" />
        ${renderChevronHead(bestCurve.ex, bestCurve.ey, bestCurve.angleDeg, '#34d399', 'tele-head-appear')}
        ${renderPerimeterRing(bTo, flipped, '#34d399', 'target')}
        ${renderCalloutBadge(bTo, flipped, `BETTER: ${entry.bestSan}`, 'green')}
      </g>`);
    } else if (!isUser && (entry.classification === 'blunder' || entry.classification === 'mistake') && entry.pvAfterPlayed?.length >= 1) {
      // Opponent slipped — highlight YOUR golden opportunity move in Beat 2!
      const punishUci = entry.pvAfterPlayed[0];
      if (punishUci && punishUci.length >= 4) {
        const pFrom = punishUci.slice(0, 2);
        const pTo = punishUci.slice(2, 4);
        const pCurve = buildTrimmedCurve(pFrom, pTo, flipped, { curvature: 0.2 });
        layers.push(`<g filter="url(#teleGlowGreen)" class="tele-beat2-enter">
          <path d="${pCurve.d}" fill="none" stroke="#34d399" stroke-width="4.4" stroke-linecap="round"
                stroke-dasharray="${pCurve.approxLen}" stroke-dashoffset="${pCurve.approxLen}"
                class="tele-draw-line" />
          ${renderChevronHead(pCurve.ex, pCurve.ey, pCurve.angleDeg, '#34d399', 'tele-head-appear')}
          ${renderPerimeterRing(pTo, flipped, '#34d399', 'target')}
          ${renderCalloutBadge(pTo, flipped, 'OPPORTUNITY', 'green')}
        </g>`);
      }
    }
  }

  // --- 5. Checkmate Victory Crown Burst ---
  if (entry.san.includes('#')) {
    const c = sqCenter(entry.to, flipped);
    layers.push(`<g transform="translate(${c.x}, ${c.y})">
      <circle r="46" fill="none" stroke="#f7cd70" stroke-width="3" class="tele-burst-ring" />
    </g>`);
  }

  return defs + layers.join('\n');
}
