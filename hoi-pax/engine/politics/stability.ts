import { regiosVan } from "../core/index.js";
import type { Tx } from "../core/ledger.js";
import { FACTIONS, type Country, type CountryId, type FactionId, type Modifier, type Sector, type WorldState } from "../core/types.js";
import { lawShift } from "../policy.js";
import { FACTION_LABEL, gewogenTevredenheid } from "./factions.js";
import { ministerEffect } from "./kabinet.js";

export interface Deel {
  naam: string;
  waarde: number;
}

/** De stabiliteit waar het land naartoe beweegt, per oorzaak. */
export function stabiliteitsDoel(c: Country, modifiers: Modifier[], state?: WorldState): Deel[] {
  const d: Deel[] = [];
  if (state) {
    const oorlog = state.oorlogen.some((w) => w.aanvallers.includes(c.id) || w.verdedigers.includes(c.id));
    if (oorlog && c.metrics.oorlogssteun < 40) d.push({ naam: `Weinig steun voor de oorlog (${c.metrics.oorlogssteun.toFixed(0)})`, waarde: -(40 - c.metrics.oorlogssteun) * 0.3 });
    const verzet = regiosVan(state, c.id).filter((r) => r.kern !== c.id).reduce((s, r) => s + r.verzet, 0);
    if (verzet > 0) d.push({ naam: "Verzet in bezet gebied", waarde: -verzet / 20 });
  }
  const fx = (gewogenTevredenheid(c) - gewogenTevredenheid(c, true)) * 0.6;
  if (Math.abs(fx) > 1e-6) d.push({ naam: fx < 0 ? "Ontevreden facties" : "Tevreden facties", waarde: fx });
  const infl = c.metrics.inflatie - c.basis.inflatie;
  if (infl > 0) d.push({ naam: "Stijgende prijzen", waarde: -Math.min(40, infl * 0.3) });
  for (const m of modifiers) if (m.land === c.id && m.stabiliteitsdoel) d.push({ naam: m.naam, waarde: m.stabiliteitsdoel });
  const bz = ministerEffect(c, "binnenland");
  if (bz !== 0) d.push({ naam: `Minister van Binnenlandse Zaken (${bz > 0 ? "sterk" : "zwak"})`, waarde: bz * 1.5 });
  const wl = c.metrics.werkloosheid - c.basis.werkloosheid;
  if (wl > 0.05) d.push({ naam: `Werkloosheid (${c.metrics.werkloosheid.toFixed(1)}%)`, waarde: -wl * 0.8 });
  return d;
}

export function legitimiteitsDoel(c: Country): Deel[] {
  const d: Deel[] = [];
  const stab = (c.metrics.stabiliteit - c.basis.stabiliteit) * 0.4;
  if (Math.abs(stab) > 1e-6) d.push({ naam: stab < 0 ? "Het land is onrustiger" : "Het land is rustiger", waarde: stab });
  const pers = lawShift(c, "pers");
  if (pers > 0 && c.regering === "democratie") d.push({ naam: "Persvrijheid ingeperkt in een democratie", waarde: -8 * pers });
  return d;
}

/** Doel = normaal niveau + afwijkingen; elke maand een vast deel van de afstand. */
function beweeg(tx: Tx, id: CountryId, key: "stabiliteit" | "legitimiteit", doel: Deel[], snelheid: number): void {
  const c = tx.land(id);
  const normaal = c.basis[key];
  tx.add(id, key, (normaal - c.metrics[key]) * snelheid, `Trekt terug naar het normale niveau (${normaal.toFixed(0)})`, "politiek");
  for (const x of doel) tx.add(id, key, x.waarde * snelheid, x.naam, "politiek");
}

export function politiekfase(tx: Tx, id: CountryId): void {
  beweeg(tx, id, "stabiliteit", stabiliteitsDoel(tx.land(id), tx.state.modifiers, tx.state), 0.1);
  // Oorlogssteun keert in vrede terug naar het normale niveau.
  const c0 = tx.land(id);
  const oorlog = tx.state.oorlogen.some((w) => w.aanvallers.includes(id) || w.verdedigers.includes(id));
  if (!oorlog) tx.add(id, "oorlogssteun", (c0.basis.oorlogssteun - c0.metrics.oorlogssteun) * 0.05, "Vrede: oorlogssteun keert terug naar normaal", "politiek");
  beweeg(tx, id, "legitimiteit", legitimiteitsDoel(tx.land(id)), 0.05);
  const c = tx.land(id);
  const factor = c.regering === "democratie" ? 1 : c.regering === "hybride" ? 1.2 : 1.4;
  tx.add(id, "politiekKapitaal", (0.4 + c.metrics.legitimiteit / 100) * factor, "Maandelijkse aanwas (legitimiteit)", "politiek");
  // Politieke schuld: je hebt meer gevraagd dan het land je gunde. Dat kost elke maand.
  const pk = tx.land(id).metrics.politiekKapitaal;
  if (pk < 0) {
    const zwaarte = Math.min(1, -pk / 20);
    tx.add(id, "legitimiteit", -0.6 - 1.4 * zwaarte, "Politieke schuld: te veel doorgedrukt", "politiek");
    tx.add(id, "stabiliteit", -0.3 - 0.9 * zwaarte, "Politieke schuld: te veel doorgedrukt", "politiek");
    for (const p of c.parlement.filter((x) => x.inRegering)) tx.add(id, `factie.${p.factie}`, -0.5 - zwaarte, "Coalitiepartner moppert over het doordrukken", "politiek");
  }
}

/** Wat een factie doet als ze machtig en heel ontevreden is. Geen toeval: onder de drempel gebeurt het. */
const UNREST: Record<FactionId, { naam: string; groei?: Partial<Record<Sector, number>>; stab: number }> = {
  werknemers: { naam: "Algemene staking", groei: { industrie: -4, diensten: -2 }, stab: -8 },
  bedrijfsleven: { naam: "Kapitaalvlucht", groei: { industrie: -1.5, diensten: -1.5 }, stab: -3 },
  leger: { naam: "Onrust in het leger", stab: -12 },
  boeren: { naam: "Boerenprotesten", groei: { landbouw: -5 }, stab: -4 },
  religieuzen: { naam: "Religieus verzet", stab: -6 },
  nationalisten: { naam: "Nationalistische onrust", stab: -6 },
  minderheden: { naam: "Opstand in minderheidsregio's", groei: { grondstoffen: -3 }, stab: -8 },
};

export const ONRUST_DREMPEL = 25;
export const ONRUST_EINDE = 35;
export const ONRUST_MIN_INVLOED = 12;

export const COUP = { leger: 15, invloed: 15, legitimiteit: 35 };
export const REVOLUTIE = { stabiliteit: 10, legitimiteit: 20 };

/** Gevaren die de speler moet zien aankomen: hoe ver het land van een coup of revolutie zit. */
export function gevaren(c: Country): string[] {
  const g: string[] = [];
  const l = c.facties.leger;
  if (l.invloed >= COUP.invloed && l.tevredenheid < COUP.leger + 10 && c.metrics.legitimiteit < COUP.legitimiteit + 10) {
    g.push(`Coupgevaar: leger ${l.tevredenheid.toFixed(0)} (grens ${COUP.leger}) en legitimiteit ${c.metrics.legitimiteit.toFixed(0)} (grens ${COUP.legitimiteit}).`);
  }
  if (c.metrics.stabiliteit < REVOLUTIE.stabiliteit + 10 && c.metrics.legitimiteit < REVOLUTIE.legitimiteit + 10) {
    g.push(`Revolutiegevaar: stabiliteit ${c.metrics.stabiliteit.toFixed(0)} (grens ${REVOLUTIE.stabiliteit}) en legitimiteit ${c.metrics.legitimiteit.toFixed(0)} (grens ${REVOLUTIE.legitimiteit}).`);
  }
  return g;
}

/** Coup of revolutie. Voor de speler is het spel dan voorbij; een computerland krijgt een nieuw regime. */
export function regimefase(tx: Tx, id: CountryId): void {
  const s = tx.state;
  const c = tx.land(id);
  const l = c.facties.leger;
  let reden: string | null = null;
  if (l.invloed >= COUP.invloed && l.tevredenheid < COUP.leger && c.metrics.legitimiteit < COUP.legitimiteit) reden = "Coup: de legertop grijpt de macht";
  else if (c.metrics.stabiliteit < REVOLUTIE.stabiliteit && c.metrics.legitimiteit < REVOLUTIE.legitimiteit) reden = "Revolutie: de regering wordt verdreven";
  if (!reden) return;
  if (id === s.speler) {
    s.einde = { land: id, reden, beurt: s.beurt };
    tx.event(id, `${reden}. Je regering is gevallen: het spel is voorbij.`);
    return;
  }
  const coup = reden.startsWith("Coup");
  if (coup) c.regering = "autocratie";
  else if (c.regering === "autocratie") c.regering = "hybride";
  s.modifiers = s.modifiers.filter((m) => m.land !== id);
  tx.set(id, "politiekKapitaal", 15, reden, "regime");
  tx.set(id, "legitimiteit", 35, reden, "regime");
  tx.set(id, "stabiliteit", 35, reden, "regime");
  if (coup) {
    tx.add(id, "invloed.leger", 15, reden, "regime");
    tx.set(id, "factie.leger", 65, reden, "regime");
  } else tx.set(id, "factie.werknemers", 55, reden, "regime");
  // Het nieuwe regime stelt de verwachtingen opnieuw: dit is het nieuwe normaal.
  c.basis.stabiliteit = 35;
  c.basis.legitimiteit = 35;
  for (const f of Object.keys(c.facties) as (keyof typeof c.facties)[]) c.basis.tevredenheid[f] = c.facties[f].tevredenheid;
  tx.event(id, `${reden} in ${c.naam}. Nieuw regime: ${c.regering}.`);
  for (const x of Object.keys(s.landen)) if (x !== id) tx.event(x, `${reden} in ${c.naam}.`);
}

export function onrustfase(tx: Tx, id: CountryId): void {
  const c = tx.land(id);
  const s = tx.state;
  // Lopende onrust stopt pas als de factie weer boven de eindgrens zit.
  s.modifiers = s.modifiers.filter((m) => {
    if (m.land !== id) return true;
    const t = m.tot;
    if ("beurt" in t) return s.beurt < t.beurt;
    const klaar = c.facties[t.factieBoven.factie].tevredenheid > t.factieBoven.waarde;
    if (klaar) tx.event(id, `${m.naam} voorbij: ${FACTION_LABEL[t.factieBoven.factie].toLowerCase()} zijn weer boven ${t.factieBoven.waarde}.`);
    return !klaar;
  });
  for (const f of FACTIONS) {
    const fx = c.facties[f];
    if (fx.invloed < ONRUST_MIN_INVLOED || fx.tevredenheid >= ONRUST_DREMPEL) continue;
    const mid = `onrust.${id}.${f}`;
    if (s.modifiers.some((m) => m.id === mid)) continue;
    const u = UNREST[f];
    s.modifiers.push({
      id: mid,
      land: id,
      naam: u.naam,
      oorzaak: `${FACTION_LABEL[f]} zakten onder ${ONRUST_DREMPEL} tevredenheid (${fx.tevredenheid.toFixed(0)}) met invloed ${fx.invloed.toFixed(0)}`,
      ...(u.groei ? { groei: u.groei } : {}),
      stabiliteitsdoel: u.stab,
      tot: { factieBoven: { factie: f, waarde: ONRUST_EINDE } },
    });
    tx.event(id, `${u.naam}! ${FACTION_LABEL[f]} zijn op ${fx.tevredenheid.toFixed(0)} tevredenheid gezakt. Het stopt pas boven ${ONRUST_EINDE}.`);
  }
}
