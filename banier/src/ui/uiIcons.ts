/**
 * Kleine SVG-iconen voor de interface (geen emoji: die ontbreken op veel systemen),
 * plus plaatjes van gebouwen en eenheden uit de kaarttekeningen.
 */
import { BuildingType, Cost, RES_KEYS, RES_NAMES, ResKey } from '../config/balance';
import { drawBuilding, drawUnitGlyph } from '../render/icons';

const P: Record<string, string> = {
  // Grondstoffen
  food: '<path d="M8 15V5"/><path d="M8 6c-2-1-3-3-3-5 2 0 3 2 3 4 0-2 1-4 3-4 0 2-1 4-3 5z" fill="currentColor"/><path d="M8 10c-2-1-3.5-2-3.5-4M8 10c2-1 3.5-2 3.5-4"/>',
  wood: '<rect x="2" y="5" width="12" height="6" rx="3"/><circle cx="12" cy="8" r="1.6"/>',
  stone: '<path d="M2 12l2-6 4-2 5 2 1 6z" fill="currentColor" fill-opacity=".35"/><path d="M2 12l2-6 4-2 5 2 1 6zM6 6l2 6"/>',
  iron: '<path d="M2 11l3-5h6l3 5z" fill="currentColor" fill-opacity=".35"/><path d="M2 11l3-5h6l3 5z"/>',
  gold: '<circle cx="8" cy="8" r="5.5" fill="currentColor" fill-opacity=".3"/><circle cx="8" cy="8" r="5.5"/><path d="M8 5v6"/>',
  pop: '<circle cx="8" cy="5" r="2.5"/><path d="M3 14c0-3 2-5 5-5s5 2 5 5"/>',
  soldiers: '<path d="M3 13L13 3M10 3h3v3M13 13L3 3M3 6V3h3"/>',
  land: '<path d="M4 15V2M4 3h8l-2 3 2 3H4"/>',
  // Bevelen
  shield: '<path d="M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4z"/>',
  swords: '<path d="M3 13L12 4V2h2v2l-9 9M13 13L4 4V2H2v2l9 9"/>',
  fire: '<path d="M8 15c-3 0-5-2-5-5 0-3 3-4 3-8 2 1 4 3 4 6 1-1 1-2 1-3 2 2 2 3 2 5 0 3-2 5-5 5z"/>',
  split: '<circle cx="4" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><path d="M5 10l7-8M11 10L4 2"/>',
  merge: '<path d="M3 3l5 5 5-5M8 8v6"/>',
  castle: '<path d="M2 14V6h2v2h2V6h4v2h2V6h2v8zM7 14v-3h2v3"/>',
  stop: '<rect x="4" y="4" width="8" height="8" fill="currentColor"/>',
  star: '<path d="M8 1.5l2 4.3 4.6.5-3.4 3.1 1 4.6L8 11.7 3.8 14l1-4.6L1.4 6.3 6 5.8z" fill="currentColor"/>',
  cart: '<path d="M1 4h10v6H1z"/><circle cx="4" cy="12" r="1.6"/><circle cx="9" cy="12" r="1.6"/><path d="M11 6h2l2 3v1h-4"/>',
  auto: '<path d="M13 8a5 5 0 1 1-2-4M13 2v3h-3"/>',
  trade: '<path d="M8 2v12M3 14h10M3 4h10M3 4l-2 5h4zM13 4l-2 5h4z"/>',
  levy: '<path d="M8 15V5M5 2v3c0 2 6 2 6 0V2M8 2v3"/>',
  sortie: '<path d="M2 8h10M9 4l4 4-4 4"/>',
  up: '<path d="M8 14V3M3 8l5-5 5 5"/>',
  hammer: '<path d="M3 13l6-6M7 3l4-1 3 3-1 4-2-2-2-2z"/>',
  line: '<path d="M1 12l4-6 4 4 6-7"/><circle cx="1.5" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="3" r="1" fill="currentColor"/>',
  plan: '<path d="M2 13C5 6 9 5 13 4M10 2l3 2-2 3"/>',
  play: '<path d="M4 2l10 6-10 6z" fill="currentColor"/>',
  select: '<path d="M3 2l9 6-4 1 2 5-2 1-2-5-3 3z"/>',
  close: '<path d="M3 3l10 10M13 3L3 13"/>',
  check: '<path d="M2 8l4 4 8-8"/>',
  flag: '<path d="M3 15V2M3 3c3-2 5 2 10 0v6c-5 2-7-2-10 0"/>',
  peace: '<path d="M2 9l3-3 3 2 3-2 3 3-6 5z"/>',
  ally: '<circle cx="5.5" cy="8" r="3.5"/><circle cx="10.5" cy="8" r="3.5"/>',
  map: '<path d="M1 3l4-1 6 2 4-1v11l-4 1-6-2-4 1zM5 2v11M11 4v11"/>',
  help: '<circle cx="8" cy="8" r="6.5"/><path d="M6 6a2 2 0 1 1 3 2c-1 .5-1 1-1 2"/><circle cx="8" cy="12" r=".6" fill="currentColor"/>',
  road: '<path d="M5 15L7 1M11 15L9 1M8 4v2M8 9v2"/>',
  bridge: '<path d="M1 10h14M2 10c2-5 10-5 12 0M4 10v4M12 10v4"/>',
  expand: '<path d="M2 8h12M8 2v12M2 8l2-2M2 8l2 2M14 8l-2-2M14 8l-2 2M8 2L6 4M8 2l2 2M8 14l-2-2M8 14l2-2"/>',
  grow: '<path d="M2 14V8l4-4 4 4v6zM12 10V3M10 5l2-2 2 2"/>',
  wall: '<path d="M1 6h14v8H1zM1 10h14M5 6v4M11 6v4M8 10v4M3 3v3M8 3v3M13 3v3"/>',
  info: '<circle cx="8" cy="8" r="6.5"/><path d="M8 7v5"/><circle cx="8" cy="4.5" r=".6" fill="currentColor"/>',
  econ: '<path d="M2 14h12M4 14V9M8 14V5M12 14V7"/>',
  army: '<path d="M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4zM5 8l2 2 4-4"/>',
  tower: '<path d="M5 15V6H4V2h2v1h1V2h2v1h1V2h2v4h-1v9z"/>',
  sword: '<path d="M3 13L12 4V2h2v2l-9 9M4 10l2 2"/>',
  ship: '<path d="M2 10h12l-2 4H4z" fill="currentColor" fill-opacity=".35"/><path d="M2 10h12l-2 4H4zM8 10V2M8 3l4 5H8"/>',
  armor: '<path d="M4 2h8l1 4-2 1v7H5V7L3 6z"/>',
  arrowL: '<path d="M10 3L5 8l5 5"/>',
};

/** Inline SVG-icoon. */
export function ic(name: string, cls = ''): string {
  const p = P[name] ?? P.info;
  return `<svg class="ic ${cls}" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

/** Grondstof-icoon in een gekleurd rondje. */
export function resIcon(k: ResKey | 'pop' | 'soldiers' | 'land'): string {
  return `<i class="ri r-${k === 'soldiers' ? 'sol' : k}">${ic(k)}</i>`;
}

/** Kosten als icoontjes: 40 [hout] 15 [goud]. */
export function costHtml(cost: Cost, mult = 1): string {
  return `<span class="cost">${RES_KEYS.filter((k) => (cost[k] ?? 0) > 0)
    .map((k) => `<span title="${RES_NAMES[k]}">${Math.ceil((cost[k] ?? 0) * mult)}<i class="ci r-${k}">${ic(k)}</i></span>`)
    .join('')}</span>`;
}

const imgCache = new Map<string, string>();

function render(key: string, size: number, draw: (c: CanvasRenderingContext2D) => void): string {
  const hit = imgCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.scale(2, 2);
  draw(ctx);
  const url = c.toDataURL();
  imgCache.set(key, url);
  return url;
}

/** Plaatje van een gebouw zoals op de kaart. */
export function buildingImg(type: BuildingType, color: [number, number, number]): string {
  const url = render(`b:${type}:${color.join(',')}`, 30, (c) => drawBuilding(c, type, 15, 16, 24, color, true));
  return url ? `<img class="bimg" src="${url}" alt="">` : '';
}

/** Plaatje van een eenheidstype (glyph op een schildje). */
export function unitImg(u: number): string {
  const url = render(`u:${u}`, 22, (c) => {
    c.fillStyle = '#efe4c8';
    c.beginPath();
    c.arc(11, 11, 10, 0, Math.PI * 2);
    c.fill();
    drawUnitGlyph(c, u, 11, 11, 16);
  });
  return url ? `<img class="uimg" src="${url}" alt="">` : '';
}
