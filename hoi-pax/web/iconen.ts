// Kleine lijn-iconen voor de HUD (24×24, currentColor).

const svg = (pad: string) => `<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${pad}</svg>`;

export const ICOON: Record<string, string> = {
  pk: svg(`<path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M12 13v4M8 21h8M9 17h6"/>`),
  stabiliteit: svg(`<path d="M4 20h16M6 20V9M10 20V9M14 20V9M18 20V9M3 9l9-5 9 5z"/>`),
  oorlogssteun: svg(`<path d="M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6z"/>`),
  legitimiteit: svg(`<path d="M12 3l2.5 5 5.5.8-4 3.9 1 5.5L12 15.6 7 18.2l1-5.5-4-3.9 5.5-.8z"/>`),
  kas: svg(`<circle cx="12" cy="12" r="8"/><path d="M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.7 0-3 .9-3 2s1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2c-1.2 0-2.2-.6-2.7-1.5M12 6.5v11"/>`),
  schuld: svg(`<path d="M9 15l-2 2a3 3 0 0 1-4-4l3-3a3 3 0 0 1 4 0M15 9l2-2a3 3 0 0 1 4 4l-3 3a3 3 0 0 1-4 0M9 15l6-6"/>`),
  inflatie: svg(`<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>`),
  werk: svg(`<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>`),
  rating: svg(`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`),
  leger: svg(`<path d="M4 14c0-5 3.5-9 8-9s8 4 8 9v2H4z"/><path d="M2 16h20"/>`),
  vloot: svg(`<circle cx="12" cy="5" r="2"/><path d="M12 7v14M5 13a7 7 0 0 0 14 0M8 11h8"/>`),
  bbp: svg(`<path d="M3 21h18M5 21V11h4v10M10 21V6h4v15M15 21v-8h4v8"/>`),
};
