// Vlaggen van de 14 landen als inline SVG (verhouding 3:2, vereenvoudigd waar het embleem klein is).

let teller = 0;

function ster(cx: number, cy: number, r: number, rot = -90): string {
  const p: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.382;
    const a = ((rot + i * 36) * Math.PI) / 180;
    p.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return `<polygon points="${p.join(" ")}"/>`;
}

const h3 = (a: string, b: string, c: string) => `<rect width="90" height="20" fill="${a}"/><rect y="20" width="90" height="20" fill="${b}"/><rect y="40" width="90" height="20" fill="${c}"/>`;
const v3 = (a: string, b: string, c: string) => `<rect width="30" height="60" fill="${a}"/><rect x="30" width="30" height="60" fill="${b}"/><rect x="60" width="30" height="60" fill="${c}"/>`;

const TEKEN: Record<string, () => string> = {
  NL: () => h3("#AE1C28", "#FFFFFF", "#21468B"),
  DE: () => h3("#000000", "#DD0000", "#FFCE00"),
  RU: () => h3("#FFFFFF", "#0039A6", "#D52B1E"),
  BE: () => v3("#000000", "#FDDA24", "#EF3340"),
  FR: () => v3("#0055A4", "#FFFFFF", "#EF4135"),
  PL: () => `<rect width="90" height="30" fill="#FFFFFF"/><rect y="30" width="90" height="30" fill="#DC143C"/>`,
  UA: () => `<rect width="90" height="30" fill="#0057B7"/><rect y="30" width="90" height="30" fill="#FFD700"/>`,
  JP: () => `<rect width="90" height="60" fill="#FFFFFF"/><circle cx="45" cy="30" r="18" fill="#BC002D"/>`,
  CN: () => `<rect width="90" height="60" fill="#EE1C25"/><g fill="#FFFF00">${ster(15, 15, 9)}${ster(30, 6, 3, -60)}${ster(36, 12, 3, -40)}${ster(36, 21, 3, -90)}${ster(30, 27, 3, -110)}</g>`,
  TR: () => `<rect width="90" height="60" fill="#E30A17"/><circle cx="33" cy="30" r="15" fill="#FFFFFF"/><circle cx="37" cy="30" r="12" fill="#E30A17"/><g fill="#FFFFFF">${ster(52, 30, 7.5, 180)}</g>`,
  IN: () => {
    const spaken = Array.from({ length: 24 }, (_, i) => {
      const a = (i * 15 * Math.PI) / 180;
      return `<line x1="45" y1="30" x2="${(45 + 7.5 * Math.cos(a)).toFixed(2)}" y2="${(30 + 7.5 * Math.sin(a)).toFixed(2)}"/>`;
    }).join("");
    return `${h3("#FF9933", "#FFFFFF", "#138808")}<circle cx="45" cy="30" r="8" fill="none" stroke="#000080" stroke-width="1.2"/><g stroke="#000080" stroke-width="0.6">${spaken}</g>`;
  },
  IR: () => `${h3("#239F40", "#FFFFFF", "#DA0000")}<g fill="#DA0000"><path d="M45 22c-3 3-3 9 0 13c3-4 3-10 0-13z"/><path d="M40 25c-2 4-1 8 3 10c-3-2-4-6-3-10z"/><path d="M50 25c2 4 1 8-3 10c3-2 4-6 3-10z"/></g>`,
  VS: () => {
    const strepen = Array.from({ length: 13 }, (_, i) => `<rect y="${(i * 60) / 13}" width="90" height="${60 / 13}" fill="${i % 2 ? "#FFFFFF" : "#B22234"}"/>`).join("");
    let sterren = "";
    for (let r = 0; r < 9; r++) {
      const n = r % 2 === 0 ? 6 : 5;
      for (let k = 0; k < n; k++) sterren += ster(3 + (r % 2 ? 3 : 0) + k * 6, 2.6 + r * 3.6, 1.3);
    }
    return `${strepen}<rect width="36" height="${(60 / 13) * 7}" fill="#3C3B6E"/><g fill="#FFFFFF">${sterren}</g>`;
  },
  VK: () => {
    const id = `uj${++teller}`;
    return `<clipPath id="${id}"><path d="M45,30 h45 v30 z v30 h-45 z h-45 v-30 z v-30 h45 z"/></clipPath>
      <rect width="90" height="60" fill="#012169"/>
      <path d="M0,0 L90,60 M90,0 L0,60" stroke="#FFFFFF" stroke-width="12"/>
      <path d="M0,0 L90,60 M90,0 L0,60" clip-path="url(#${id})" stroke="#C8102E" stroke-width="7"/>
      <path d="M45,0 v60 M0,30 h90" stroke="#FFFFFF" stroke-width="18"/>
      <path d="M45,0 v60 M0,30 h90" stroke="#C8102E" stroke-width="11"/>`;
  },
};

/** SVG-markup van een vlag. Breedte in px; hoogte volgt 3:2. */
export function vlag(land: string, breedte = 48, klasse = "vlag"): string {
  const inhoud = TEKEN[land]?.() ?? `<rect width="90" height="60" fill="#777"/>`;
  return `<svg class="${klasse}" viewBox="0 0 90 60" width="${breedte}" height="${(breedte * 2) / 3}" preserveAspectRatio="none" aria-label="vlag ${land}">${inhoud}</svg>`;
}
