// Speelbare terminalversie (fase 1: economie en binnenland, nog zonder AI en zonder oorlog).
// Gebruik: npm run speel [-- LAND]   bv. npm run speel -- NL

import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";
import { computerOrders } from "../engine/ai/regels.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import { FACTIONS, LAWS, SPENDING, TAXES, type FactionId, type LawKind, type LedgerEntry, type SpendKind, type StatKey, type TaxKind, type WorldState } from "../engine/core/types.js";
import { berekenBegroting, SPEND_LABEL, TAX_LABEL, type Begroting } from "../engine/economy/budget.js";
import { nieuweRente, rating, ruweKredietscore } from "../engine/economy/credit.js";
import { HORIZON, oorzaakVerschil, quote, snapshot, waarom, type Snapshot } from "../engine/feedback/quote.js";
import { validate, type Order } from "../engine/orders/orders.js";
import { FACTION_LABEL, factieDoel } from "../engine/politics/factions.js";
import { ONRUST_DREMPEL } from "../engine/politics/stability.js";
import { resolveTurn } from "../engine/turn.js";
import Anthropic from "@anthropic-ai/sdk";
import { vertaal } from "../engine/ai/vertaler.js";
import { praat, type Gesprekbeurt } from "../engine/ai/leider.js";
import { speelBeurt } from "../engine/ai/sessie.js";
import { naarSave, uitSave } from "../engine/core/save.js";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { adviesraad } from "../engine/feedback/adviseurs.js";
import { dealwaarde, heeftVerdrag, type Clausule } from "../engine/diplomacy/diplomacy.js";
import { BESLUITEN, besluitStatus } from "../engine/events/situations.js";
import { BOUW } from "../engine/industry/industry.js";
import { dossier, niveau } from "../engine/intel/intel.js";
import { fabrieken, inOorlog, legerbudget, mankrachtMax, vulling } from "../engine/military/army.js";
import { berekenGevecht, frontRegios } from "../engine/military/war.js";
import { kranten } from "../engine/news/news.js";
import { peiling, WINGRENS } from "../engine/politics/elections.js";
import { scenario2026 } from "../scenario/2026.js";

const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const nl = (x: number, d = 1) => x.toLocaleString("nl-NL", { minimumFractionDigits: d, maximumFractionDigits: d });
const mld = (x: number) => `${nl(x, Math.abs(x) >= 100 ? 0 : 1)} mld`;
const teken = (x: number, d = 1) => (x > 0 ? "+" : "") + nl(x, d);
const pct = (x: number) => `${nl(x * 100)}%`;
const vet = (s: string) => `\x1b[1m${s}\x1b[0m`;
const grijs = (s: string) => `\x1b[2m${s}\x1b[0m`;
const rood = (s: string) => `\x1b[31m${s}\x1b[0m`;
const groen = (s: string) => `\x1b[32m${s}\x1b[0m`;
const kleur = (x: number, s: string, goedIsHoog = true) => (Math.abs(x) < 1e-9 ? s : (x > 0) === goedIsHoog ? groen(s) : rood(s));

let state: WorldState = scenario2026();
let speler = (process.argv[2] ?? "").toUpperCase();
let pending: Order[] = [];
let vorigeLedger: LedgerEntry[] = [];
let vorigeSnap: Snapshot | null = null;
let vorigeBegroting: Begroting | null = null;
let laatsteKrant: ReturnType<typeof kranten> = [];

const rl = createInterface({ input: stdin, output: stdout });
const regels: string[] = [];
const wachtend: ((s: string) => void)[] = [];
let gesloten = false;
rl.on("line", (l) => {
  const w = wachtend.shift();
  if (w) w(l);
  else regels.push(l);
});
rl.on("close", () => {
  gesloten = true;
  for (const w of wachtend.splice(0)) w("stop");
});
function vraag(prompt: string): Promise<string> {
  stdout.write(prompt);
  const r = regels.shift();
  if (r !== undefined) {
    if (!stdin.isTTY) stdout.write(r + "\n");
    return Promise.resolve(r);
  }
  if (gesloten) return Promise.resolve("stop");
  return new Promise((res) => wachtend.push((l) => { if (!stdin.isTTY) stdout.write(l + "\n"); res(l); }));
}

function land() {
  return state.landen[speler]!;
}

function datum() {
  return `${MAANDEN[state.maand - 1]} ${state.jaar}`;
}

function topbalk() {
  const c = land();
  const s = snapshot(c);
  const b = berekenBegroting(c);
  const v = vorigeSnap;
  const d = (k: keyof Snapshot, goedIsHoog = true, dec = 1) => {
    if (!v) return "";
    const x = (s[k] as number) - (v[k] as number);
    return Math.abs(x) < 0.05 ? "" : " " + kleur(x, `(${teken(x, dec)})`, goedIsHoog);
  };
  console.log(
    `\n${vet(c.naam)} · ${datum()} · ${c.regering}\n` +
      `bbp ${mld(s.bbp)}${d("bbp", true, 0)} | kas ${mld(s.kas)} | schuld ${nl(s.schuldPct, 0)}%${d("schuldPct", false)} | ` +
      `tekort ${nl(b.tekortPct)}% | inflatie ${nl(s.inflatie)}%${d("inflatie", false)} | rating ${s.rating} (${nl(nieuweRente(c))}%)\n` +
      `stabiliteit ${nl(s.stabiliteit, 0)}${d("stabiliteit")} | legitimiteit ${nl(s.legitimiteit, 0)}${d("legitimiteit")} | ` +
      `politiek kapitaal ${nl(s.politiekKapitaal)}${pending.length ? grijs(` (${pending.length} bevel(en) klaar)`) : ""}`,
  );
}

function toonBegroting() {
  const c = land();
  const b = berekenBegroting(c);
  const v = vorigeBegroting;
  console.log(vet(`\nBegroting per maand (${datum()})`));
  for (const t of TAXES) console.log(`  + ${TAX_LABEL[t].padEnd(32)} ${mld(b.inkomsten[t] ?? 0).padStart(10)}  tarief ${pct(c.belasting[t])}${v ? grijs(`  vorige ${mld(v.inkomsten[t] ?? 0)}`) : ""}`);
  if (b.inkomsten.steun) console.log(`  + ${"Buitenlandse steun".padEnd(32)} ${mld(b.inkomsten.steun).padStart(10)}`);
  for (const s of SPENDING) console.log(`  - ${SPEND_LABEL[s].padEnd(32)} ${mld(b.uitgaven[s] ?? 0).padStart(10)}  ${pct(c.uitgave[s])} van bbp`);
  console.log(`  - ${"Rente op de staatsschuld".padEnd(32)} ${mld(b.uitgaven.rente ?? 0).padStart(10)}  gemiddeld ${nl(c.metrics.schuldrente)}%, nieuwe leningen ${nl(nieuweRente(c))}%`);
  console.log(`  = ${"Saldo".padEnd(32)} ${kleur(b.saldo, mld(b.saldo).padStart(10))}  (${nl(-b.tekortPct)}% van het bbp per jaar)`);
  console.log(grijs(`  Inning: ${nl(b.inningsgraad * 100, 0)}% van de verschuldigde belasting komt binnen (hangt af van stabiliteit en inflatie).`));
}

function toonFacties() {
  const c = land();
  console.log(vet("\nFacties") + grijs("  (invloed · tevredenheid · waar ze naartoe bewegen en waarom)"));
  for (const f of FACTIONS) {
    const fx = c.facties[f];
    const doel = factieDoel(c, f);
    const totaal = c.basis.tevredenheid[f] + doel.reduce((s, x) => s + x.waarde, 0);
    const pijl = totaal > fx.tevredenheid + 0.5 ? groen("↑") : totaal < fx.tevredenheid - 0.5 ? rood("↓") : "→";
    const gevaar = fx.tevredenheid < ONRUST_DREMPEL + 7 && fx.invloed >= 12 ? rood(`  ⚠ onrust onder ${ONRUST_DREMPEL}`) : "";
    const redenen = doel.sort((a, b) => Math.abs(b.waarde) - Math.abs(a.waarde)).slice(0, 2).map((x) => `${x.naam} ${teken(x.waarde)}`).join(", ");
    console.log(`  ${FACTION_LABEL[f].padEnd(14)} invloed ${nl(fx.invloed, 0).padStart(3)} · ${nl(fx.tevredenheid, 0).padStart(3)} ${pijl} ${nl(Math.max(0, Math.min(100, totaal)), 0)}${gevaar}${redenen ? grijs(`  (${redenen})`) : ""}`);
  }
  const actief = state.modifiers.filter((m) => m.land === speler);
  if (actief.length) console.log(rood("\n  Lopende onrust: ") + actief.map((m) => `${m.naam} (${m.oorzaak})`).join("; "));
}

function toonBeleid() {
  const c = land();
  console.log(vet("\nBeleid") + grijs("  (nu · bij de start)"));
  for (const t of TAXES) console.log(`  belasting ${t.padEnd(13)} ${pct(c.belasting[t]).padStart(6)} · ${pct(c.basis.belasting[t])}`);
  for (const s of SPENDING) console.log(`  uitgave   ${s.padEnd(13)} ${pct(c.uitgave[s]).padStart(6)} · ${pct(c.basis.uitgave[s])}`);
  for (const w of Object.keys(LAWS) as LawKind[]) console.log(`  wet       ${w.padEnd(13)} ${c.wetten[w].replace(/_/g, " ")} · ${c.basis.wetten[w].replace(/_/g, " ")}   ${grijs("opties: " + LAWS[w].join(", "))}`);
}

function toonKrediet() {
  const c = land();
  const { score, factoren } = ruweKredietscore(c, berekenBegroting(c).tekortPct);
  console.log(vet(`\nKrediet: ${rating(c)} (score ${nl(c.metrics.kredietscore, 0)}, beleggers vinden nu ${nl(score, 0)})`));
  for (const f of factoren) console.log(`  ${teken(f.waarde).padStart(6)}  ${f.naam}`);
  console.log(grijs("  De score beweegt elke maand 15% richting het oordeel van de beleggers. AAA≥88, AA≥78, A≥68, BBB≥58, BB≥48, B≥38, CCC≥22."));
}

const STAT_ALIAS: Record<string, { label: string; match: (k: StatKey) => boolean; eenheid: string }> = {
  kas: { label: "kas", match: (k) => k === "kas", eenheid: "mld" },
  schuld: { label: "schuld", match: (k) => k === "schuld", eenheid: "mld" },
  inflatie: { label: "inflatie", match: (k) => k === "inflatie", eenheid: "%-punt" },
  stabiliteit: { label: "stabiliteit", match: (k) => k === "stabiliteit", eenheid: "punt" },
  legitimiteit: { label: "legitimiteit", match: (k) => k === "legitimiteit", eenheid: "punt" },
  pk: { label: "politiek kapitaal", match: (k) => k === "politiekKapitaal", eenheid: "punt" },
  bbp: { label: "bbp", match: (k) => k.startsWith("bbp."), eenheid: "mld (jaarbedrag)" },
  krediet: { label: "kredietscore", match: (k) => k === "kredietscore", eenheid: "punt" },
  rente: { label: "gemiddelde schuldrente", match: (k) => k === "schuldrente", eenheid: "%-punt" },
};
for (const f of FACTIONS) STAT_ALIAS[f] = { label: FACTION_LABEL[f].toLowerCase(), match: (k) => k === `factie.${f}`, eenheid: "punt" };

function toonWaarom(arg: string) {
  if (arg === "rating") return toonKrediet();
  const a = STAT_ALIAS[arg];
  if (!a) return console.log(`Waarom wat? Kies uit: ${Object.keys(STAT_ALIAS).join(", ")}, rating.`);
  if (!vorigeLedger.length) return console.log("Nog geen beurt gespeeld: na 'volgende' kan ik elke wijziging verklaren.");
  const o = waarom(vorigeLedger, speler, a.match).filter((x) => Math.abs(x.verschil) >= 0.005);
  const tot = o.reduce((s, x) => s + x.verschil, 0);
  console.log(vet(`\nWaarom veranderde ${a.label} vorige maand ${teken(tot, 2)} ${a.eenheid}?`));
  for (const x of o.slice(0, 12)) console.log(`  ${kleur(x.verschil, teken(x.verschil, 2).padStart(9))}  ${x.oorzaak}`);
  if (o.length > 12) console.log(grijs(`  ... en ${o.length - 12} kleinere posten`));
}

function toonQuote(o: Order) {
  const q = quote(state, speler, o, pending);
  console.log(vet(`\nBevel: ${q.check.omschrijving}`));
  if (!q.check.ok) {
    console.log(rood("  Kan niet: ") + q.check.redenen.join(" "));
    if (q.check.alternatief) console.log(`  Wel mogelijk: ${q.check.alternatief}`);
    return false;
  }
  console.log(`  Kost: ${nl(q.check.kostPK)} politiek kapitaal (je hebt ${nl(land().metrics.politiekKapitaal)}) · effect ${q.check.vertraging === 0 ? "deze maand" : `na ${q.check.vertraging} maanden`}`);
  if (o.type === "aanval") toonGevecht(o.van, o.naar, o.divisies);
  if (o.type === "voorstel") toonDeal(o.aan, o.clausules);
  const p = q.projectie!;
  const rij = (label: string, k: keyof Snapshot, goedIsHoog: boolean, fmt: (x: number) => string) => {
    const cellen = HORIZON.map((_, i) => {
      const x = (p.met[i]![k] as number) - (p.zonder[i]![k] as number);
      return kleur(x, fmt(x).padStart(10), goedIsHoog);
    });
    console.log(`  ${label.padEnd(18)}${cellen.join("")}   ${grijs(`(over een jaar ${fmt(p.met[2]![k] as number).trim()})`)}`);
  };
  console.log(grijs(`\n  Verschil met niets doen:   na 1 mnd   na 3 mnd  na 12 mnd`));
  rij("Schuld", "schuld", false, (x) => mld(x));
  rij("Kas", "kas", true, (x) => mld(x));
  rij("Bbp", "bbp", true, (x) => mld(x));
  rij("Inflatie", "inflatie", false, (x) => teken(x, 2));
  rij("Stabiliteit", "stabiliteit", true, (x) => teken(x, 2));
  rij("Legitimiteit", "legitimiteit", true, (x) => teken(x, 2));
  if (p.met[2]!.rating !== p.zonder[2]!.rating) console.log(`  Rating over een jaar: ${p.met[2]!.rating} i.p.v. ${p.zonder[2]!.rating}`);

  const groepen: [string, (k: StatKey) => boolean][] = [
    ["kas/schuld", (k) => k === "kas"],
    ["bbp", (k) => k.startsWith("bbp.")],
    ["stabiliteit", (k) => k === "stabiliteit"],
  ];
  console.log(grijs("\n  Waar het verschil vandaan komt (12 maanden, uit het grootboek):"));
  for (const [naam, m] of groepen) {
    const top = oorzaakVerschil(p, m, 3);
    if (top.length) console.log(`  ${naam.padEnd(12)} ${top.map((x) => `${x.oorzaak} ${teken(x.verschil)}`).join(" · ")}`);
  }
  if (q.factiereacties.length) {
    console.log(grijs("\n  Facties na een jaar:"));
    for (const r of q.factiereacties) console.log(`  ${FACTION_LABEL[r.factie as FactionId].padEnd(14)} ${kleur(r.verschil12, teken(r.verschil12).padStart(6))}  ${grijs(r.reden ?? "")}`);
  }
  for (const w of q.waarschuwingen) console.log(rood("  ⚠ ") + w);
  const raad = adviesraad(land(), q);
  if (raad.length) {
    console.log(grijs("\n  Adviesraad:"));
    for (const a of raad) console.log(`  ${(a.toon === "voor" ? groen("+") : a.toon === "tegen" ? rood("−") : " ")} ${vet(a.minister)}: ${a.tekst}`);
  }
  console.log(grijs("  De vooruitblik rekent met jouw land en de regels van de andere landen; wat zij echt doen kan afwijken."));
  return true;
}

function parseOrder(cmd: string, args: string[]): Order | string {
  const getal = (s: string | undefined) => Number((s ?? "").replace("%", "").replace(",", "."));
  switch (cmd) {
    case "belasting": {
      const soort = args[0] as TaxKind;
      if (!TAXES.includes(soort)) return `Welke belasting? ${TAXES.join(", ")}`;
      const v = getal(args[1]);
      return Number.isFinite(v) ? { type: "belasting", soort, tarief: v / 100 } : "Tarief in procent, bv. belasting btw 23";
    }
    case "uitgave": {
      const post = args[0] as SpendKind;
      if (!SPENDING.includes(post)) return `Welke post? ${SPENDING.join(", ")}`;
      const v = getal(args[1]);
      return Number.isFinite(v) ? { type: "uitgave", post, pctBbp: v / 100 } : "Uitgave in procent van het bbp, bv. uitgave defensie 3,5";
    }
    case "lenen":
      return { type: "obligaties", bedrag: getal(args[0]) };
    case "bijdrukken":
      return { type: "bijdrukken", bedrag: getal(args[0]) };
    case "wet": {
      const wet = args[0] as LawKind;
      if (!(wet in LAWS)) return `Welke wet? ${Object.keys(LAWS).join(", ")}`;
      return { type: "wet", wet, niveau: args[1] ?? "" };
    }
    case "bouw": {
      const regio = (args[0] ?? "").toUpperCase();
      const soort = args[1] as "civiel" | "militair" | "infra";
      if (!(soort in BOUW)) return "bv. bouw NL-OOST civiel (civiel, militair of infra)";
      return { type: "bouw", regio, soort };
    }
    case "rekruteer": return { type: "rekruteer", aantal: Math.round(getal(args[0])) };
    case "demobiliseer": return { type: "demobiliseer", aantal: Math.round(getal(args[0])) };
    case "oorlog": return { type: "oorlog", doel: (args[0] ?? "").toUpperCase() };
    case "aanval": return { type: "aanval", van: (args[0] ?? "").toUpperCase(), naar: (args[1] ?? "").toUpperCase(), divisies: Math.round(getal(args[2])) };
    case "stopaanval": return { type: "stop_aanval", naar: (args[0] ?? "").toUpperCase() };
    case "embargo": return { type: "embargo", doel: (args[0] ?? "").toUpperCase(), aan: args[1] !== "uit" };
    case "verbreek": return { type: "verbreek", met: (args[0] ?? "").toUpperCase(), verdrag: (args[1] ?? "") as never };
    case "besluit": return { type: "besluit", id: args[0] ?? "" };
    case "inlichtingen": return { type: "inlichtingen", doel: (args[0] ?? "").toUpperCase(), bedrag: getal(args[1]) };
    case "kies": {
      const eigen = state.situaties.filter((x) => x.land === speler);
      const sit = eigen[Number(args[0]) - 1];
      if (!sit) return "Welke situatie? Zie 'situaties'.";
      return { type: "kies", situatie: sit.id, optie: args[1] ?? "" };
    }
    case "voorstel": {
      // voorstel DE handelsverdrag geld:5 vrede:PL-WEST,PL-OOST:herstel=10
      const aan = (args[0] ?? "").toUpperCase();
      const clausules: Clausule[] = [];
      for (const a of args.slice(1)) {
        const [k, v, extra] = a.split(":");
        if (k === "geld") clausules.push({ soort: "geld", bedrag: getal(v) });
        else if (k === "vrede") clausules.push({ soort: "vrede", regios: v ? v.toUpperCase().split(",").filter(Boolean) : [], herstel: extra?.startsWith("herstel=") ? getal(extra.slice(8)) : 0 });
        else if (["handelsverdrag", "nonagressie", "alliantie", "garantie_van_mij", "garantie_voor_mij", "embargo_opheffen"].includes(k ?? "")) clausules.push({ soort: k } as Clausule);
        else return `Onbekende clausule ${k}. Kies uit: handelsverdrag, nonagressie, alliantie, garantie_van_mij, garantie_voor_mij, geld:<mld>, embargo_opheffen, vrede[:REGIO,...][:herstel=<mld>]`;
      }
      return { type: "voorstel", aan, clausules };
    }
  }
  return "?";
}

let aiAan = false;
const gesprekken: Record<string, Gesprekbeurt[]> = {};

function client(): Anthropic {
  vertaalClient ??= new Anthropic();
  return vertaalClient;
}

async function volgende() {
  for (const o of pending) {
    const chk = validate(state, speler, o);
    if (!chk.ok) console.log(rood(`Vervalt: ${chk.omschrijving}: ${chk.redenen.join(" ")}`));
  }
  vorigeSnap = snapshot(land());
  vorigeBegroting = berekenBegroting(land());
  const oud = state;
  let c: Anthropic | null = null;
  if (aiAan) {
    try { c = client(); } catch (e) { console.log(rood(`  AI-leiders uit: ${(e as Error).message}`)); aiAan = false; }
    if (c) console.log(grijs("  De leiders van de grootmachten beraden zich..."));
  }
  const r = await speelBeurt(state, pending, c);
  if (aiAan && r.leiders.length === 0 && r.aiFouten.length > 0) {
    console.log(rood(`  Geen enkele AI-leider bereikbaar (${r.aiFouten[0]!.split("(").slice(1).join("(").replace(/\)$/, "")}). AI-leiders staan nu uit; alle landen volgen regels.`));
    aiAan = false;
  } else for (const f of r.aiFouten) console.log(grijs(`  (AI) ${f}`));
  state = r.state;
  laatsteKrant = kranten(oud, state, speler, r.events, r.ledger);
  pending = [];
  vorigeLedger = r.ledger;
  console.log(vet(`\n═══ ${datum()} ═══`));
  for (const e of r.events.filter((e) => e.land === speler)) console.log(`  • ${e.tekst}`);
  for (const e of r.events.filter((e) => e.land !== speler && /staking|vlucht|onrust|verzet|Opstand|protesten/i.test(e.tekst))) {
    console.log(grijs(`  • Buitenland, ${state.landen[e.land]!.naam}: ${e.tekst}`));
  }
  for (const [k, label] of [["stabiliteit", "Stabiliteit"], ["inflatie", "Inflatie"]] as const) {
    const o = waarom(r.ledger, speler, (x) => x === k);
    const tot = o.reduce((s, x) => s + x.verschil, 0);
    if (Math.abs(tot) >= 0.3) console.log(`  ${label} ${teken(tot, 2)}: vooral ${o.slice(0, 2).map((x) => `${x.oorzaak.toLowerCase()} (${teken(x.verschil, 2)})`).join(" en ")}`);
  }
  const k = laatsteKrant[0];
  if (k?.koppen.length) console.log(grijs(`  ${k.naam}: `) + k.koppen.slice(0, 3).join(" · ") + grijs("  (meer: krant)"));
  topbalk();
  const nieuw = state.berichten.filter((b) => b.aan === speler && b.beurt === state.beurt - 1);
  for (const b of nieuw) console.log(`  ✉ ${vet(state.landen[b.van]!.naam)} (${b.soort}): ${b.tekst}`);
  if (state.situaties.some((x) => x.land === speler)) toonSituaties();
}

const band = (x: { laag: number; hoog: number }, d = 0) => (x.hoog - x.laag < 1e-9 ? nl(x.laag, d) : `${nl(x.laag, d)}–${nl(x.hoog, d)}`);

function wereld() {
  console.log(vet("\nWereld") + grijs("  (schattingen volgens je inlichtingen; rating is openbaar)"));
  for (const c of Object.values(state.landen).sort((a, b) => bbpTotaal(b) - bbpTotaal(a))) {
    const d = dossier(state, speler, c.id);
    const r = land().relaties[c.id];
    const rel = c.id === speler ? "" : grijs(`  vertrouwen ${nl(r?.vertrouwen ?? 50, 0)} angst ${nl(r?.angst ?? 0, 0)}`);
    console.log(`  ${c.id.padEnd(3)} ${c.naam.padEnd(20)} bbp ${band(d.bbp).padStart(15)}  divisies ${band(d.divisies).padStart(8)}  stab ${band(d.stabiliteit).padStart(6)}  ${d.rating.padEnd(4)} ${grijs(`inl. ${nl(d.niveau, 0)}`)}${rel}`);
  }
  const oorlogen = state.oorlogen.map((w) => `${w.aanvallers.join("+")} tegen ${w.verdedigers.join("+")}`);
  if (oorlogen.length) console.log(rood(`  Oorlogen: ${oorlogen.join("; ")}`));
}

function toonLand(id: string) {
  const c = state.landen[id];
  if (!c) return console.log("Welk land? bv. land RU");
  const d = dossier(state, speler, id);
  const r = land().relaties[id];
  console.log(vet(`\n${c.naam} (${c.regering})`) + grijs(`  inlichtingen ${nl(d.niveau, 0)}/100 · foutmarge ±${nl(d.bbp.marge * 100, 0)}%`));
  console.log(`  bbp ${band(d.bbp)} mld · inflatie ${band(d.inflatie, 1)}% · rating ${d.rating}`);
  console.log(`  leger ${band(d.divisies)} divisies · uitrusting ${band({ laag: d.uitrusting.laag * 100, hoog: d.uitrusting.hoog * 100 })}% · oorlogssteun ${band(d.oorlogssteun)}`);
  console.log(`  stabiliteit ${band(d.stabiliteit)} · reputatie ${nl(c.metrics.reputatie, 0)} (openbaar)`);
  if (r) console.log(`  Jij ziet hen: vertrouwen ${nl(r.vertrouwen, 0)}, angst ${nl(r.angst, 0)} · zij zien jou: vertrouwen ${nl(c.relaties[speler]?.vertrouwen ?? 50, 0)}, angst ${nl(c.relaties[speler]?.angst ?? 0, 0)}`);
  const verdragen = state.verdragen.filter((t) => (t.a === speler && t.b === id) || (t.a === id && t.b === speler)).map((t) => t.type);
  const emb = state.embargos.filter((e) => (e.van === speler && e.tegen === id) || (e.van === id && e.tegen === speler)).map((e) => `embargo ${e.van}→${e.tegen}`);
  console.log(`  ${[...verdragen, ...emb].join(", ") || "Geen verdragen of embargo's met jou."}`);
}

function toonLeger() {
  const c = land();
  const a = c.leger;
  const b = legerbudget(state, c);
  const f = fabrieken(state, speler);
  console.log(vet("\nLeger"));
  console.log(`  ${nl(a.divisies)} divisies · uitrusting ${nl(a.uitrusting, 0)} (${nl(vulling(c) * 100, 0)}% gevuld) · organisatie ${nl(a.organisatie, 0)} · ervaring ${nl(a.ervaring * 100, 0)}%`);
  console.log(`  reserve ${nl(a.mankracht, 0)}k mensen (maximum met ${c.wetten.dienstplicht} dienstplicht: ${nl(mankrachtMax(state, speler), 0)}k) · oorlogssteun ${nl(c.metrics.oorlogssteun, 0)}`);
  console.log(`  landmachtbudget ${mld(b.landmacht)}/maand · soldij ${mld(b.onderhoud)} (${nl(b.dekking * 100, 0)}% gedekt) · productie ${nl(b.productie, 0)} van max ${nl(b.capaciteit, 0)} eenheden/maand`);
  console.log(`  fabrieken: ${nl(f.civiel, 0)} civiel, ${nl(f.militair, 0)} militair · tekorten: ${Object.entries(c.tekorten).map(([k, v]) => `${k} ${nl(v * 100, 0)}%`).join(", ")}`);
  const fronten = state.frontorders.filter((o) => o.land === speler);
  for (const o of fronten) {
    const g = berekenGevecht(state, o);
    if (g) console.log(`  Aanval ${state.regios[o.van]!.naam} → ${state.regios[o.naar]!.naam}: ${o.divisies} div, verhouding ${nl(g.verhouding, 2)}, voortgang ${nl(state.regios[o.naar]!.voortgang[speler] ?? 0, 0)}/100`);
  }
  if (inOorlog(state, speler)) console.log(grijs("  Aanvallen: aanval <eigen regio> <vijandelijke regio> <divisies> · zie 'kaart' voor het front"));
}

function toonKaart() {
  console.log(vet("\nJouw regio's"));
  for (const r of Object.values(state.regios).filter((x) => x.land === speler)) {
    const bezet = r.kern !== speler ? rood(` (bezet, verzet ${nl(r.verzet, 0)})`) : "";
    const projecten = state.projecten.filter((p) => p.regio === r.id).map((p) => `${BOUW[p.soort].label} over ${p.klaar - state.beurt} mnd`);
    console.log(`  ${r.id.padEnd(12)} ${r.naam.padEnd(34)} infra ${r.infra} · ${r.terrein} · fabrieken ${r.civiel}c/${r.militair}m van ${r.bouwslots} slots${r.fort ? ` · fort ${r.fort}` : ""}${bezet}${projecten.length ? grijs(" · " + projecten.join(", ")) : ""}`);
    const buren = r.buren.filter((b) => state.regios[b]!.land !== speler).map((b) => {
      const br = state.regios[b]!;
      const vijand = inOorlog(state, speler) && state.oorlogen.some((w) => (w.aanvallers.includes(speler) && w.verdedigers.includes(br.land)) || (w.verdedigers.includes(speler) && w.aanvallers.includes(br.land)));
      return vijand ? rood(`${b} (${br.land})`) : `${b} (${br.land})`;
    });
    if (buren.length) console.log(grijs(`               grenst aan `) + buren.join(", "));
  }
  if (frontRegios(state, speler).length) console.log(rood(`  Frontregio's: ${frontRegios(state, speler).map((r) => r.id).join(", ")}`));
}

function toonGevecht(van: string, naar: string, divisies: number) {
  const o = { land: speler, van, naar, divisies };
  const g = berekenGevecht(state, o, [...state.frontorders.filter((f) => !(f.land === speler && f.naar === naar)), o]);
  if (!g) return;
  console.log(grijs("\n  Gevecht (zonder toeval: kracht = product van alle factoren):"));
  console.log(`  Aanval     ${g.delenAanval.map((d) => `${d.naam} ${nl(d.waarde, 2)}`).join(" × ")} = ${vet(nl(g.aanvalKracht, 1))}`);
  console.log(`  Verdediging ${g.delenVerdediging.map((d) => `${d.naam} ${nl(d.waarde, 2)}`).join(" × ")} = ${vet(nl(g.verdedigKracht, 1))}`);
  const maanden = g.voortgangPerMaand > 0 ? Math.ceil((100 - (state.regios[naar]!.voortgang[speler] ?? 0)) / g.voortgangPerMaand) : null;
  console.log(`  Verhouding ${kleur(g.verhouding - 1, nl(g.verhouding, 2))}: ${maanden ? `regio valt over ongeveer ${maanden} maanden als niets verandert` : "het front komt niet vooruit; je verliest meer dan zij"}`);
}

function toonDeal(aan: string, clausules: Clausule[]) {
  if (!state.landen[aan]) return;
  const d = dealwaarde(state, speler, aan, clausules);
  console.log(grijs(`\n  Wat ${state.landen[aan]!.naam} van dit voorstel vindt:`));
  for (const x of d.delen) console.log(`  ${kleur(x.waarde, teken(x.waarde).padStart(7))}  ${x.naam}`);
  console.log(`  Totaal ${vet(teken(d.waarde))} tegen drempel ${d.drempel}: ${d.akkoord ? groen("ze gaan akkoord") : rood("ze weigeren")}`);
}

function toonSituaties() {
  const eigen = state.situaties.filter((x) => x.land === speler);
  if (!eigen.length) return console.log("Geen open situaties.");
  eigen.forEach((x, i) => {
    console.log(vet(`\n  ${i + 1}. ${x.titel}`) + grijs(`  (beslis binnen ${x.deadline - state.beurt} maanden, anders: ${x.standaard})`));
    console.log(`     ${x.tekst}`);
    for (const o of x.opties) console.log(`     ${o.id.padEnd(16)} ${o.label}  ${grijs(o.uitleg)}`);
  });
  console.log(grijs("  Kiezen: kies <nr> <optie>"));
}

function toonBesluiten() {
  console.log(vet("\nBesluiten"));
  for (const b of BESLUITEN) {
    const reden = besluitStatus(state, speler, b);
    console.log(`  ${(reden ? grijs : (x: string) => x)(`${b.id.padEnd(18)} ${b.naam}`)}  ${grijs(`${b.uitleg} · ${b.kostPK} PK`)}${reden ? rood(`  ${reden}`) : groen("  beschikbaar")}`);
  }
}

function toonPeiling() {
  const c = land();
  if (c.verkiezing === null) return console.log("Geen verkiezingen in dit land.");
  const p = peiling(c);
  console.log(vet(`\nPeiling: ${nl(p.stand)} (winnen vanaf ${WINGRENS}) · verkiezingen over ${c.verkiezing - state.beurt} maanden`));
  for (const d of p.delen) console.log(`  ${teken(d.waarde).padStart(6)}  ${d.naam}`);
}

function toonKrant() {
  if (!laatsteKrant.length) return console.log("Speel eerst een maand.");
  for (const k of laatsteKrant) {
    console.log(vet(`\n${k.naam}`) + grijs(` (${k.kleur})`));
    for (const kop of k.koppen) console.log(`  • ${kop}`);
    if (!k.koppen.length) console.log(grijs("  Niets over jouw land deze maand."));
  }
}

function toonRelaties() {
  console.log(vet("\nVerdragen en embargo's"));
  const mijn = state.verdragen.filter((t) => t.a === speler || t.b === speler);
  for (const t of mijn) console.log(`  ${t.type.padEnd(15)} ${state.landen[t.a === speler ? t.b : t.a]!.naam}${t.type === "garantie" ? (t.a === speler ? " (jij beschermt hen)" : " (zij beschermen jou)") : ""}`);
  for (const e of state.embargos.filter((x) => x.van === speler || x.tegen === speler)) console.log(`  embargo         ${state.landen[e.van]!.naam} → ${state.landen[e.tegen]!.naam}`);
  if (!mijn.length) console.log("  Geen verdragen.");
  console.log(grijs(`  Reputatie ${nl(land().metrics.reputatie, 0)}/100. Voorstel doen: voorstel <LAND> <clausules> (bv. voorstel TR nonagressie geld:5)`));
}

function toonInbox() {
  const mijn = state.berichten.filter((b) => b.aan === speler).slice(-15);
  if (!mijn.length) return console.log("Geen berichten. Met 'ai aan' gaan de leiders van de grootmachten zelf handelen en schrijven.");
  for (const b of mijn) console.log(`  ${grijs(`maand ${b.beurt + 1}`)} ${vet(state.landen[b.van]!.naam)} (${b.soort}): ${b.tekst}`);
}

async function gesprek(met: string, tekst: string) {
  const L = state.landen[met];
  if (!L || met === speler) return console.log("Met wie? bv. praat RU we willen praten over een staakt-het-vuren");
  if (!L.persona) return console.log(`${L.naam} heeft geen AI-leider (alleen de grootmachten). Je kunt wel een formeel voorstel doen.`);
  const voorstel = pending.find((o) => o.type === "voorstel" && o.aan === met);
  try {
    const hist = (gesprekken[met] ??= []);
    const a = await praat(client(), state, met, speler, tekst, hist, voorstel?.type === "voorstel" ? voorstel.clausules : undefined);
    hist.push({ rol: "speler", tekst }, { rol: "leider", tekst: a.antwoord });
    console.log(`\n  ${vet(L.persona.leider)}: ${a.antwoord}`);
    console.log(grijs(`  Indruk: ${a.overtuiging > 0.2 ? "overtuigend" : a.overtuiging < -0.2 ? "slecht gevallen" : "neutraal"} (${teken(a.overtuiging * 3)} punt op een voorstel deze maand; meer kan een gesprek niet doen).`));
    pending = pending.filter((o) => !(o.type === "gesprek" && o.met === met));
    // Het gesprek moet vóór het voorstel in de lijst staan, anders telt de indruk niet mee.
    pending.unshift({ type: "gesprek", met, overtuiging: a.overtuiging, samenvatting: a.samenvatting });
  } catch (e) {
    console.log(rood(`  Gesprek lukt niet: ${(e as Error).message}`));
  }
}

const SAVES = "saves";
function opslaan(naam: string) {
  if (!existsSync(SAVES)) mkdirSync(SAVES);
  const pad = `${SAVES}/${naam || `${speler}-${state.jaar}-${String(state.maand).padStart(2, "0")}`}.json`;
  writeFileSync(pad, naarSave(state, new Date().toISOString()));
  console.log(`Opgeslagen: ${pad}`);
}
function laad(naam: string) {
  if (!naam) {
    const lijst = existsSync(SAVES) ? readdirSync(SAVES).filter((f) => f.endsWith(".json")) : [];
    return console.log(lijst.length ? `Saves: ${lijst.map((f) => f.replace(".json", "")).join(", ")}` : "Nog geen saves.");
  }
  state = uitSave(readFileSync(`${SAVES}/${naam.replace(/\.json$/, "")}.json`, "utf8"));
  speler = state.speler ?? speler;
  pending = [];
  vorigeLedger = [];
  vorigeSnap = null;
  console.log(`Geladen: ${naam}`);
  topbalk();
}

let vertaalClient: Anthropic | null = null;
async function vrijeTekst(tekst: string) {
  try {
    console.log(grijs("  Vertaler denkt na..."));
    const v = await vertaal(client(), state, speler, tekst);
    for (const f of v.fouten) console.log(rood(`  ${f}`));
    for (const x of v.onbegrepen) console.log(rood("  Niet in de catalogus: ") + x);
    if (v.vraag) console.log(`  Vraag van de vertaler: ${v.vraag}`);
    for (const o of v.bevelen) {
      if (toonQuote(o)) {
        const ja = (await vraag("\nBevestigen? (j/n) ")).trim().toLowerCase();
        if (ja === "j" || ja === "ja") { pending.push(o); console.log("Toegevoegd."); }
      }
    }
  } catch (e) {
    console.log(rood(`  De vertaler werkt niet: ${(e as Error).message}`));
    console.log(grijs("  Zet ANTHROPIC_API_KEY of log in met 'ant auth login'. Zonder vertaler werken alle commando's uit 'hulp'."));
  }
}

function wachtrij() {
  const eigen = state.wachtrij.filter((q) => q.land === speler).sort((a, b) => a.beurt - b.beurt);
  console.log(vet("\nWat er nog aankomt"));
  if (!eigen.length) console.log("  Niets in de wachtrij.");
  for (const q of eigen) {
    const over = q.beurt - state.beurt;
    console.log(`  over ${over} ${over === 1 ? "maand" : "maanden"}: ${q.soort === "wet" ? `${q.wet} → ${q.niveau}` : q.soort === "divisies" ? `${q.aantal} divisies klaar` : `${q.key} ${teken(q.delta, 2)}`}  ${grijs(q.oorzaak)}`);
  }
}

const HULP = `
Commando's
  status (s) · begroting (b) · facties (f) · beleid · krediet · wereld · wachtrij
  waarom <kas|schuld|inflatie|stabiliteit|legitimiteit|pk|bbp|rating|rente|factie>
  belasting <inkomen|vennootschap|btw|invoer> <procent>      bv. belasting btw 23
  uitgave <defensie|sociaal|ambtenaren|onderwijs|infrastructuur|subsidies> <procent bbp>
  lenen <mld> · bijdrukken <mld> · wet <economie|pers|dienstplicht|handel> <niveau>
  bevelen · schrap <nr> · volgende (v) · stop
Land en wereld
  wereld · land <LAND> · kaart · leger · relaties · peiling · krant · situaties · besluiten
  bouw <REGIO> <civiel|militair|infra> · rekruteer <n> · demobiliseer <n>
  oorlog <LAND> · aanval <VAN> <NAAR> <divisies> · stopaanval <NAAR>
  embargo <LAND> [uit] · voorstel <LAND> <clausules> · verbreek <LAND> <verdrag>
  besluit <id> · kies <nr> <optie> · inlichtingen <LAND> <mld>
  ai aan|uit · praat <LAND> <tekst> · inbox · opslaan [naam] · laad [naam]
Of typ gewoon wat je wilt ("verhoog de btw met 2 punt en bouw een fabriek in het oosten"):
de AI-vertaler zet het om in bevelen, de engine rekent ze door.
Elk bevel wordt eerst doorgerekend: je ziet de kost, of het kan, en wat het na 1, 3 en 12
maanden doet tegenover niets doen. Pas na 'j' gaat het in de lijst voor deze maand.`;

async function main() {
  if (!state.landen[speler]) {
    console.log(vet("HoI4 x Pax · januari 2026\n"));
    for (const c of Object.values(state.landen)) console.log(`  ${c.id.padEnd(3)} ${c.naam}`);
    speler = (await vraag("\nMet welk land speel je? ")).trim().toUpperCase();
    if (!state.landen[speler]) speler = "NL";
  }
  state.speler = speler;
  console.log(HULP);
  topbalk();
  for (;;) {
    const lijn = (await vraag("\n> ")).trim();
    if (!lijn) continue;
    const [cmd = "", ...args] = lijn.toLowerCase().split(/\s+/);
    try {
      switch (cmd) {
        case "s": case "status": topbalk(); break;
        case "b": case "begroting": toonBegroting(); break;
        case "f": case "facties": toonFacties(); break;
        case "beleid": toonBeleid(); break;
        case "krediet": case "rating": toonKrediet(); break;
        case "wereld": wereld(); break;
        case "wachtrij": wachtrij(); break;
        case "waarom": toonWaarom(args[0] ?? ""); break;
        case "hulp": case "help": case "?": console.log(HULP); break;
        case "bevelen":
          if (!pending.length) console.log("Geen bevelen voor deze maand.");
          pending.forEach((o, i) => console.log(`  ${i + 1}. ${validate(state, speler, o).omschrijving}`));
          break;
        case "schrap": {
          const i = Number(args[0]) - 1;
          if (pending[i]) pending.splice(i, 1);
          break;
        }
        case "v": case "volgende": await volgende(); break;
        case "inbox": toonInbox(); break;
        case "praat": await gesprek((args[0] ?? "").toUpperCase(), lijn.split(/\s+/).slice(2).join(" ")); break;
        case "ai":
          aiAan = args[0] !== "uit";
          console.log(aiAan ? "AI-leiders aan: de grootmachten handelen elke 3 maanden zelf (of meteen bij dreiging). Dat kost API-tokens." : "AI-leiders uit: alle computerlanden volgen regels.");
          break;
        case "opslaan": opslaan(args[0] ?? ""); break;
        case "laad": laad(args[0] ?? ""); break;
        case "stop": case "exit": rl.close(); return;
        case "land": toonLand((args[0] ?? "").toUpperCase()); break;
        case "kaart": toonKaart(); break;
        case "leger": toonLeger(); break;
        case "relaties": toonRelaties(); break;
        case "peiling": toonPeiling(); break;
        case "krant": toonKrant(); break;
        case "situaties": toonSituaties(); break;
        case "besluiten": toonBesluiten(); break;
        case "belasting": case "uitgave": case "lenen": case "bijdrukken": case "wet":
        case "bouw": case "rekruteer": case "demobiliseer": case "oorlog": case "aanval": case "stopaanval":
        case "embargo": case "verbreek": case "besluit": case "inlichtingen": case "kies": case "voorstel": {
          const o = parseOrder(cmd, args);
          if (typeof o === "string") { console.log(o); break; }
          if (toonQuote(o)) {
            const ja = (await vraag("\nBevestigen? (j/n) ")).trim().toLowerCase();
            if (ja === "j" || ja === "ja") { pending.push(o); console.log("Toegevoegd. Het gaat in bij 'volgende'."); }
          }
          break;
        }
        default:
          if (lijn.split(/\s+/).length >= 3) await vrijeTekst(lijn);
          else console.log("Onbekend commando. Typ 'hulp', of beschrijf in een zin wat je wilt doen.");
      }
    } catch (e) {
      console.log(rood(`Fout: ${(e as Error).message}`));
    }
  }
}

main();
