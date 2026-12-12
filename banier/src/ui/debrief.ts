/**
 * Nabespreking van een veldslag: waarom won of verloor je?
 * Leest de statistieken die de slagsimulatie bijhoudt (core.ts: BattleStats).
 */
import { UNITS, UNIT_IDS } from '../config/balance';
import { BattleStats, CAUSES, Cause } from '../battle/core';
import { BattleSummary } from '../battle/resolve';
import { tr } from '../i18n';

const CAUSE_NAME: Record<Cause, [string, string]> = {
  melee: ['het gevecht van voren', 'frontal fighting'],
  flank: ['aanvallen in flank en rug', 'attacks on flank and rear'],
  charge: ['charges van ruiters', 'cavalry charges'],
  ranged: ['pijlen en bouten', 'arrows and bolts'],
  rout: ['het afslachten van vluchters', 'cutting down fleeing men'],
};

const ZONE: [string, string][] = [
  ['linkerflank', 'left flank'],
  ['midden', 'centre'],
  ['rechterflank', 'right flank'],
];

function time(tick: number): string {
  const sec = Math.floor(tick / 10);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function unitName(u: number): string {
  return UNITS[UNIT_IDS[u]]?.name ?? '?';
}

function causeShare(st: BattleStats, side: 0 | 1): { cause: Cause; share: number; men: number }[] {
  const tot = CAUSES.reduce((n, c) => n + st.lost[c][side], 0) || 1;
  return CAUSES.map((c) => ({ cause: c, share: st.lost[c][side] / tot, men: st.lost[c][side] })).sort((a, b) => b.men - a.men);
}

/** Korte, concrete zinnen over het verloop. */
export function debriefLines(sum: BattleSummary, me: 0 | 1): string[] {
  const st = sum.stats;
  if (!st) return [];
  const foe = (1 - me) as 0 | 1;
  const out: string[] = [];
  const mine = causeShare(st, me);
  const theirs = causeShare(st, foe);
  const lostMe = mine.reduce((n, x) => n + x.men, 0);
  if (lostMe >= 3 && mine[0].share >= 0.25) {
    const c = mine[0];
    out.push(tr(`${Math.round(c.share * 100)}% van je verliezen kwam door ${CAUSE_NAME[c.cause][0]}.`, `${Math.round(c.share * 100)}% of your losses came from ${CAUSE_NAME[c.cause][1]}.`));
  }
  const firstRout = st.events.find((e) => e.side === me && e.kind === 'rout');
  if (firstRout)
    out.push(
      tr(
        `Op ${time(firstRout.tick)} brak je ${ZONE[firstRout.zone][0]} als eerste (${unitName(firstRout.unit)}).`,
        `At ${time(firstRout.tick)} your ${ZONE[firstRout.zone][1]} broke first (${unitName(firstRout.unit)}).`,
      ),
    );
  const enemyRout = st.events.find((e) => e.side === foe && e.kind === 'rout');
  if (enemyRout)
    out.push(
      tr(
        `Bij de vijand brak eerst de ${ZONE[enemyRout.zone][0]} (${unitName(enemyRout.unit)}) op ${time(enemyRout.tick)}.`,
        `The enemy ${ZONE[enemyRout.zone][1]} (${unitName(enemyRout.unit)}) broke first, at ${time(enemyRout.tick)}.`,
      ),
    );
  const flanks = st.events.filter((e) => e.side === me && e.kind === 'flank');
  if (flanks.length >= 2 && st.lost.flank[me] >= 5)
    out.push(tr(`${flanks.length} van je blokken werden in flank of rug aangevallen; dat kostte ${Math.round(st.lost.flank[me])} man.`, `${flanks.length} of your blocks were hit in the flank or rear; that cost ${Math.round(st.lost.flank[me])} men.`));
  const braceMine = st.events.filter((e) => e.side === me && e.kind === 'brace').length;
  const braceFoe = st.events.filter((e) => e.side === foe && e.kind === 'brace').length;
  if (braceFoe) out.push(tr(`Hun ruiters braken ${braceFoe} keer op je gezette speren of schildmuur.`, `Their cavalry broke ${braceFoe === 1 ? 'once' : braceFoe + ' times'} on your braced spears or shield wall.`));
  if (braceMine) out.push(tr(`Je ruiters chargeerden ${braceMine} keer recht in gezette speren: dat kost je ruiters veel.`, `Your cavalry charged ${braceMine === 1 ? 'once' : braceMine + ' times'} straight into braced spears: that costs your riders dearly.`));
  const lostFoe = theirs.reduce((n, x) => n + x.men, 0);
  if (lostFoe >= 3 && theirs[0].share >= 0.35)
    out.push(tr(`Wat bij hen het meeste pijn deed: ${CAUSE_NAME[theirs[0].cause][0]} (${Math.round(theirs[0].share * 100)}%).`, `What hurt them most: ${CAUSE_NAME[theirs[0].cause][1]} (${Math.round(theirs[0].share * 100)}%).`));
  // Eén tip, op basis van de grootste oorzaak van je verlies.
  if (sum.winner !== me && lostMe >= 3) {
    const tip: Record<Cause, [string, string]> = {
      ranged: ['Tip: laat voetvolk verspreid (los) oprukken, zet schilden in een schildmuur, of breng zelf meer schutters mee.', 'Tip: advance infantry spread out (loose), put shields in a shield wall, or bring more archers yourself.'],
      flank: ['Tip: dek je flanken met ruiters of een reserve, en houd een tweede linie achter je front.', 'Tip: cover your flanks with cavalry or a reserve, and keep a second line behind your front.'],
      charge: ['Tip: speren of een schildmuur van voren breken een charge; een kring beschermt tegen ruiters in de flank.', 'Tip: spears or a shield wall from the front break a charge; a square protects against cavalry in the flank.'],
      melee: ['Tip: een bredere linie of betere eenheden van voren; los vermoeide blokken af met je tweede linie.', 'Tip: a wider line or better units up front; relieve tired blocks with your second line.'],
      rout: ['Tip: je verloor vooral mannen op de vlucht. Trek je eerder terug als het misloopt (minder verlies dan een vlucht).', 'Tip: most of your losses were men cut down while fleeing. Retreat earlier when it goes wrong (fewer losses than a rout).'],
    };
    out.push(tr(...tip[mine[0].cause]));
  }
  return out;
}

/** Kleine grafiek: mannen van beide kanten over de tijd. */
export function timelineSvg(sum: BattleSummary, colors: [string, string]): string {
  const tl = sum.stats?.timeline;
  if (!tl || tl.length < 3) return '';
  const W = 360;
  const H = 70;
  const maxMen = Math.max(1, ...tl.map((p) => Math.max(p.men[0], p.men[1])));
  const maxT = tl[tl.length - 1].t || 1;
  const path = (side: 0 | 1) => tl.map((p, k) => `${k ? 'L' : 'M'}${((p.t / maxT) * W).toFixed(1)},${(H - (p.men[side] / maxMen) * (H - 4)).toFixed(1)}`).join('');
  const marks = (sum.stats?.events ?? [])
    .filter((e) => e.kind === 'rout')
    .map((e) => `<line x1="${((e.tick / maxT) * W).toFixed(1)}" x2="${((e.tick / maxT) * W).toFixed(1)}" y1="${H - 6}" y2="${H}" stroke="${colors[e.side]}" stroke-width="2"/>`)
    .join('');
  return `<svg class="tl" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${tr('Mannen over de tijd', 'Men over time')}">
    <path d="${path(0)}" fill="none" stroke="${colors[0]}" stroke-width="2"/>
    <path d="${path(1)}" fill="none" stroke="${colors[1]}" stroke-width="2"/>${marks}</svg>
    <p class="muted small">${tr('Mannen per kant over de tijd; streepjes onderaan = een blok slaat op de vlucht.', 'Men per side over time; ticks at the bottom = a block routs.')}</p>`;
}
