/** Procedurele iconen: heraldische schilden, eenheden, gebouwen, nederzettingen. */
import { BuildingType } from '../config/balance';

export function rgb(c: [number, number, number], k = 1, a = 1): string {
  return `rgba(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)},${a})`;
}

function luminance(c: [number, number, number]): number {
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
}

/** Kleur voor de heraldische 'lading' (wit of zwart, afhankelijk van het veld). */
export function chargeColor(c: [number, number, number]): string {
  return luminance(c) > 0.62 ? '#2a2420' : '#f3ead2';
}

export function shieldPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y - h / 2);
  ctx.lineTo(x + w / 2, y - h / 2);
  ctx.lineTo(x + w / 2, y + h * 0.05);
  ctx.quadraticCurveTo(x + w / 2, y + h * 0.38, x, y + h / 2);
  ctx.quadraticCurveTo(x - w / 2, y + h * 0.38, x - w / 2, y + h * 0.05);
  ctx.closePath();
}

/** Teken een heraldisch schild met het wapen (emblem) van een factie. */
export function drawShield(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: [number, number, number],
  emblem: number,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  shieldPath(ctx, x, y, w, h);
  ctx.fillStyle = rgb(color);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = chargeColor(color);
  const l = x - w / 2;
  const t = y - h / 2;
  switch (emblem % 12) {
    case 0: // keper
      ctx.beginPath();
      ctx.moveTo(l, y + h * 0.15);
      ctx.lineTo(x, y - h * 0.18);
      ctx.lineTo(l + w, y + h * 0.15);
      ctx.lineTo(l + w, y + h * 0.36);
      ctx.lineTo(x, y + h * 0.02);
      ctx.lineTo(l, y + h * 0.36);
      ctx.fill();
      break;
    case 1: // paal
      ctx.fillRect(x - w * 0.14, t, w * 0.28, h);
      break;
    case 2: // schuinbalk
      ctx.beginPath();
      ctx.moveTo(l, t);
      ctx.lineTo(l + w * 0.3, t);
      ctx.lineTo(l + w, t + h * 0.75);
      ctx.lineTo(l + w, t + h);
      ctx.lineTo(l + w * 0.7, t + h);
      ctx.lineTo(l, t + h * 0.25);
      ctx.fill();
      break;
    case 3: // kruis
      ctx.fillRect(x - w * 0.1, t, w * 0.2, h);
      ctx.fillRect(l, y - h * 0.16, w, h * 0.18);
      break;
    case 4: // schuinkruis
      ctx.lineWidth = w * 0.18;
      ctx.strokeStyle = chargeColor(color);
      ctx.beginPath();
      ctx.moveTo(l, t);
      ctx.lineTo(l + w, t + h);
      ctx.moveTo(l + w, t);
      ctx.lineTo(l, t + h);
      ctx.stroke();
      break;
    case 5: // dwarsbalk
      ctx.fillRect(l, y - h * 0.16, w, h * 0.26);
      break;
    case 6: // schildhoofd
      ctx.fillRect(l, t, w, h * 0.28);
      break;
    case 7: // zoom
      ctx.lineWidth = w * 0.22;
      ctx.strokeStyle = chargeColor(color);
      shieldPath(ctx, x, y, w, h);
      ctx.stroke();
      break;
    case 8: // gevierendeeld
      ctx.fillRect(l, t, w / 2, h / 2);
      ctx.fillRect(x, y, w / 2, h / 2);
      break;
    case 9: // schijf
      ctx.beginPath();
      ctx.arc(x, y - h * 0.04, w * 0.24, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 10: // gedeeld
      ctx.fillRect(x, t, w / 2, h);
      break;
    case 11: { // ster
      ctx.beginPath();
      const r1 = w * 0.3;
      const r2 = w * 0.12;
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const r = k % 2 ? r2 : r1;
        const px = x + Math.cos(a) * r;
        const py = y - h * 0.04 + Math.sin(a) * r;
        if (k) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
  }
  ctx.restore();
  shieldPath(ctx, x, y, w, h);
  ctx.lineWidth = Math.max(1, w * 0.07);
  ctx.strokeStyle = '#1b1612';
  ctx.stroke();
  ctx.restore();
}

/** Kleine eenheidsiconen (lijnwerk) gecentreerd op (x, y) met grootte s. */
export function drawUnitGlyph(ctx: CanvasRenderingContext2D, unit: number, x: number, y: number, s: number, color = '#1b1612'): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 10, s / 10);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  switch (unit) {
    case 0: // militie: hooivork
      ctx.moveTo(0, 5);
      ctx.lineTo(0, -2);
      ctx.moveTo(-3, -5);
      ctx.lineTo(-3, -2);
      ctx.lineTo(3, -2);
      ctx.lineTo(3, -5);
      ctx.moveTo(0, -2);
      ctx.lineTo(0, -5);
      ctx.stroke();
      break;
    case 1: // speer
      ctx.moveTo(0, 5);
      ctx.lineTo(0, -2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -5.5);
      ctx.lineTo(2, -1.5);
      ctx.lineTo(-2, -1.5);
      ctx.closePath();
      ctx.fill();
      break;
    case 2: // zwaard
      ctx.moveTo(0, 5);
      ctx.lineTo(0, -5);
      ctx.moveTo(-3, 2);
      ctx.lineTo(3, 2);
      ctx.stroke();
      break;
    case 3: // boog
      ctx.arc(-1, 0, 5, -Math.PI / 2.4, Math.PI / 2.4);
      ctx.moveTo(1.1, -4.4);
      ctx.lineTo(1.1, 4.4);
      ctx.moveTo(-4, 0);
      ctx.lineTo(4.5, 0);
      ctx.stroke();
      break;
    case 4: // kruisboog
      ctx.arc(0, 1, 4.6, Math.PI * 1.15, Math.PI * 1.85);
      ctx.moveTo(0, -3.6);
      ctx.lineTo(0, 5);
      ctx.moveTo(-3.9, -1.3);
      ctx.lineTo(3.9, -1.3);
      ctx.stroke();
      break;
    case 5: // verkenner: hoefijzer
      ctx.arc(0, -0.5, 4, Math.PI, 0, false);
      ctx.moveTo(-4, -0.5);
      ctx.lineTo(-4, 4.5);
      ctx.moveTo(4, -0.5);
      ctx.lineTo(4, 4.5);
      ctx.stroke();
      break;
    case 6: // ridder: lans met wimpel
      ctx.moveTo(-5, 5);
      ctx.lineTo(4, -4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(2.5, -2.5);
      ctx.lineTo(5.5, -0.5);
      ctx.lineTo(1, -1);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-2.5, 2.5, 2, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 7: // stormram
      ctx.fillRect(-5, -2, 10, 3);
      ctx.beginPath();
      ctx.arc(-3, 3, 1.6, 0, Math.PI * 2);
      ctx.arc(3, 3, 1.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 8: // trebuchet
      ctx.moveTo(-4, 5);
      ctx.lineTo(0, -1);
      ctx.lineTo(4, 5);
      ctx.moveTo(-5, -5);
      ctx.lineTo(4, 1);
      ctx.stroke();
      ctx.fillRect(2.5, 0.5, 3, 2.5);
      break;
    case 9: // heerban: zeis
      ctx.moveTo(-1, 5);
      ctx.lineTo(1, -5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(1, -5);
      ctx.quadraticCurveTo(-3, -5.5, -5, -2);
      ctx.quadraticCurveTo(-2.5, -3.6, 0.8, -3.6);
      ctx.closePath();
      ctx.fill();
      break;
  }
  ctx.restore();
}

const BUILDING_BG: Partial<Record<BuildingType, string>> = {
  farm: '#d9b85a',
  lumber: '#6b8f4e',
  quarry: '#a8a49a',
  ironmine: '#8c5a42',
  goldmine: '#e6c24a',
  market: '#c9794a',
  barracks: '#8a3b32',
  range: '#6f7d3a',
  stable: '#7a5a3a',
  smithy: '#4d4a48',
  siegeworks: '#5d4a36',
  tower: '#8d867c',
  castle: '#77716a',
  granary: '#b0874e',
  harbour: '#4f7fa8',
};

/** Gebouwicoon: gekleurd blokje met een eenvoudig symbool. */
export function drawBuilding(ctx: CanvasRenderingContext2D, type: BuildingType, x: number, y: number, s: number, owner: [number, number, number], done: boolean): void {
  ctx.save();
  ctx.globalAlpha = done ? 1 : 0.55;
  if (type === 'tower') {
    ctx.fillStyle = BUILDING_BG.tower!;
    ctx.fillRect(x - s * 0.22, y - s * 0.55, s * 0.44, s * 1.05);
    ctx.fillRect(x - s * 0.32, y - s * 0.62, s * 0.64, s * 0.22);
    ctx.fillStyle = rgb(owner);
    ctx.fillRect(x - s * 0.04, y - s * 0.95, s * 0.06, s * 0.35);
    ctx.fillRect(x + s * 0.02, y - s * 0.95, s * 0.26, s * 0.16);
    ctx.strokeStyle = '#1b1612';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - s * 0.22, y - s * 0.55, s * 0.44, s * 1.05);
    ctx.restore();
    return;
  }
  if (type === 'castle') {
    const w = s * 1.3;
    ctx.fillStyle = BUILDING_BG.castle!;
    ctx.fillRect(x - w / 2, y - s * 0.3, w, s * 0.8);
    for (let k = 0; k < 4; k++) ctx.fillRect(x - w / 2 + (k * w) / 3.5, y - s * 0.45, w / 7, s * 0.17);
    ctx.fillRect(x - s * 0.25, y - s * 0.75, s * 0.5, s * 0.6);
    ctx.fillStyle = rgb(owner);
    ctx.fillRect(x - s * 0.02, y - s * 1.15, s * 0.05, s * 0.42);
    ctx.fillRect(x + s * 0.03, y - s * 1.15, s * 0.3, s * 0.18);
    ctx.fillStyle = '#2a2420';
    ctx.fillRect(x - s * 0.1, y + s * 0.15, s * 0.2, s * 0.35);
    ctx.strokeStyle = '#1b1612';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - w / 2, y - s * 0.3, w, s * 0.8);
    ctx.restore();
    return;
  }
  const r = s * 0.5;
  ctx.fillStyle = BUILDING_BG[type] ?? '#999';
  ctx.beginPath();
  ctx.roundRect(x - r, y - r, r * 2, r * 2, r * 0.3);
  ctx.fill();
  ctx.lineWidth = Math.max(1, s * 0.1);
  ctx.strokeStyle = rgb(owner, 0.8);
  ctx.stroke();
  ctx.strokeStyle = '#1b1612';
  ctx.fillStyle = '#1b1612';
  ctx.lineWidth = Math.max(1, s * 0.08);
  ctx.beginPath();
  const u = s / 10;
  switch (type) {
    case 'farm':
      for (let k = -2; k <= 2; k += 2) {
        ctx.moveTo(x + k * u, y + 3 * u);
        ctx.lineTo(x + k * u * 0.6, y - 3 * u);
      }
      ctx.stroke();
      break;
    case 'lumber':
      ctx.moveTo(x - 3 * u, y + 3 * u);
      ctx.lineTo(x + 2 * u, y - 2 * u);
      ctx.stroke();
      ctx.fillRect(x + 0.5 * u, y - 3.5 * u, 3 * u, 2.5 * u);
      break;
    case 'quarry':
      ctx.fillRect(x - 3 * u, y, 2.6 * u, 2.6 * u);
      ctx.fillRect(x + 0.4 * u, y, 2.6 * u, 2.6 * u);
      ctx.fillRect(x - 1.3 * u, y - 2.8 * u, 2.6 * u, 2.6 * u);
      break;
    case 'ironmine':
    case 'goldmine':
      ctx.moveTo(x - 3 * u, y + 3 * u);
      ctx.lineTo(x + 2 * u, y - 2 * u);
      ctx.moveTo(x - 1 * u, y - 3.5 * u);
      ctx.quadraticCurveTo(x + 3 * u, y - 3 * u, x + 3.5 * u, y + 1 * u);
      ctx.stroke();
      break;
    case 'market':
      for (let k = -3; k < 3; k += 2) ctx.fillRect(x + k * u, y - 3 * u, u, 2 * u);
      ctx.fillRect(x - 3 * u, y - 1 * u, 6 * u, u);
      ctx.fillRect(x - 3 * u, y + 1 * u, 6 * u, 2 * u);
      break;
    case 'barracks':
      ctx.moveTo(x - 3 * u, y - 3 * u);
      ctx.lineTo(x + 3 * u, y + 3 * u);
      ctx.moveTo(x + 3 * u, y - 3 * u);
      ctx.lineTo(x - 3 * u, y + 3 * u);
      ctx.moveTo(x - 3 * u, y + 1 * u);
      ctx.lineTo(x - 1 * u, y + 3 * u);
      ctx.moveTo(x + 3 * u, y + 1 * u);
      ctx.lineTo(x + 1 * u, y + 3 * u);
      ctx.stroke();
      break;
    case 'range':
      ctx.arc(x, y, 3.5 * u, 0, Math.PI * 2);
      ctx.moveTo(x + 1.6 * u, y);
      ctx.arc(x, y, 1.6 * u, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'stable':
      ctx.arc(x, y - 0.5 * u, 3 * u, Math.PI, 0, false);
      ctx.moveTo(x - 3 * u, y - 0.5 * u);
      ctx.lineTo(x - 3 * u, y + 3.5 * u);
      ctx.moveTo(x + 3 * u, y - 0.5 * u);
      ctx.lineTo(x + 3 * u, y + 3.5 * u);
      ctx.stroke();
      break;
    case 'smithy':
      ctx.fillRect(x - 3.5 * u, y - 2 * u, 7 * u, 2 * u);
      ctx.fillRect(x - 1.2 * u, y, 2.4 * u, 2 * u);
      ctx.fillRect(x - 3 * u, y + 2 * u, 6 * u, 1.2 * u);
      break;
    case 'siegeworks':
      ctx.arc(x, y, 3 * u, 0, Math.PI * 2);
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 4;
        ctx.moveTo(x + Math.cos(a) * 3 * u, y + Math.sin(a) * 3 * u);
        ctx.lineTo(x - Math.cos(a) * 3 * u, y - Math.sin(a) * 3 * u);
      }
      ctx.stroke();
      break;
    case 'harbour':
      // Anker.
      ctx.beginPath();
      ctx.arc(x, y - 2.6 * u, 0.9 * u, 0, Math.PI * 2);
      ctx.moveTo(x, y - 1.7 * u);
      ctx.lineTo(x, y + 3 * u);
      ctx.moveTo(x - 2 * u, y - 0.8 * u);
      ctx.lineTo(x + 2 * u, y - 0.8 * u);
      ctx.moveTo(x - 3 * u, y + 1 * u);
      ctx.quadraticCurveTo(x - 2.5 * u, y + 3.2 * u, x, y + 3 * u);
      ctx.quadraticCurveTo(x + 2.5 * u, y + 3.2 * u, x + 3 * u, y + 1 * u);
      ctx.stroke();
      break;
    case 'granary':
      // Schuur met puntdak en zakken.
      ctx.moveTo(x - 3.5 * u, y - 0.5 * u);
      ctx.lineTo(x, y - 3.8 * u);
      ctx.lineTo(x + 3.5 * u, y - 0.5 * u);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(x - 2.8 * u, y - 0.5 * u, 5.6 * u, 0.9 * u);
      ctx.fillRect(x - 2.6 * u, y + 1.2 * u, 2 * u, 2.2 * u);
      ctx.fillRect(x + 0.6 * u, y + 1.2 * u, 2 * u, 2.2 * u);
      break;
  }
  ctx.restore();
}

/** Kleine bolletjes onder een gebouw voor zijn niveau. */
export function drawLevelPips(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, level: number): void {
  if (level <= 1 || s < 10) return;
  ctx.save();
  const r = Math.max(1.5, s * 0.09);
  for (let k = 0; k < level; k++) {
    const px = x + (k - (level - 1) / 2) * r * 2.6;
    ctx.beginPath();
    ctx.arc(px, y + s * 0.68, r, 0, Math.PI * 2);
    ctx.fillStyle = '#f2c94c';
    ctx.fill();
    ctx.strokeStyle = '#1b1612';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.restore();
}

/** Nederzetting: huisjes in factiekleur, groter per niveau, met muurring. */
export function drawSettlement(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  tier: number,
  color: [number, number, number],
  walls: number,
  wallHp: number,
  capital: boolean,
): void {
  ctx.save();
  const houses = tier === 0 ? 3 : tier === 1 ? 5 : 8;
  const spread = s * (0.35 + tier * 0.18);
  if (walls > 0) {
    ctx.beginPath();
    ctx.arc(x, y, spread + s * 0.45, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(2, s * (walls === 2 ? 0.2 : 0.12));
    ctx.strokeStyle = wallHp > 0 ? (walls === 2 ? '#9c968c' : '#7a5632') : '#3b3430';
    if (walls === 1) ctx.setLineDash([s * 0.15, s * 0.08]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (let k = 0; k < houses; k++) {
    const a = k * 2.399 + tier;
    const d = k === 0 ? 0 : spread * Math.sqrt(k / houses);
    const hx = x + Math.cos(a) * d;
    const hy = y + Math.sin(a) * d * 0.8;
    const hw = s * (k === 0 && tier > 0 ? 0.42 : 0.3);
    ctx.fillStyle = '#e7dcc2';
    ctx.fillRect(hx - hw / 2, hy - hw * 0.2, hw, hw * 0.6);
    ctx.fillStyle = rgb(color, 0.85);
    ctx.beginPath();
    ctx.moveTo(hx - hw * 0.62, hy - hw * 0.15);
    ctx.lineTo(hx, hy - hw * 0.75);
    ctx.lineTo(hx + hw * 0.62, hy - hw * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1b1612';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  if (tier >= 1) {
    // Kerktoren of donjon.
    ctx.fillStyle = '#d9d2c2';
    ctx.fillRect(x + spread * 0.3, y - s * 0.9, s * 0.18, s * 0.8);
    ctx.fillStyle = rgb(color, 0.7);
    ctx.beginPath();
    ctx.moveTo(x + spread * 0.3 - s * 0.04, y - s * 0.9);
    ctx.lineTo(x + spread * 0.3 + s * 0.09, y - s * 1.2);
    ctx.lineTo(x + spread * 0.3 + s * 0.22, y - s * 0.9);
    ctx.fill();
  }
  if (capital) {
    ctx.fillStyle = '#f2c94c';
    ctx.strokeStyle = '#1b1612';
    ctx.lineWidth = 1;
    const cy = y - s * 0.9 - spread * 0.4;
    ctx.beginPath();
    ctx.moveTo(x - s * 0.3, cy + s * 0.15);
    ctx.lineTo(x - s * 0.3, cy - s * 0.1);
    ctx.lineTo(x - s * 0.15, cy + s * 0.03);
    ctx.lineTo(x, cy - s * 0.15);
    ctx.lineTo(x + s * 0.15, cy + s * 0.03);
    ctx.lineTo(x + s * 0.3, cy - s * 0.1);
    ctx.lineTo(x + s * 0.3, cy + s * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
