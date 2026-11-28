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
  }
  return "?";
}

function volgende() {
  for (const o of pending) {
    const chk = validate(state, speler, o);
    if (!chk.ok) console.log(rood(`Vervalt: ${chk.omschrijving}: ${chk.redenen.join(" ")}`));
  }
  vorigeSnap = snapshot(land());
  vorigeBegroting = berekenBegroting(land());
  const r = resolveTurn(state, { ...computerOrders(state, speler), [speler]: pending });
  state = r.state;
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
  topbalk();
}

function wereld() {
  console.log(vet("\nWereld") + grijs("  (voorlopig zie je de echte cijfers; inlichtingen en foutmarges komen in fase 5)"));
  for (const c of Object.values(state.landen).sort((a, b) => bbpTotaal(b) - bbpTotaal(a))) {
    const y = bbpTotaal(c);
    console.log(`  ${c.id.padEnd(3)} ${c.naam.padEnd(20)} bbp ${mld(y).padStart(11)}  schuld ${nl((c.metrics.schuld / y) * 100, 0).padStart(4)}%  inflatie ${nl(c.metrics.inflatie).padStart(5)}%  stab ${nl(c.metrics.stabiliteit, 0).padStart(3)}  ${rating(c)}`);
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
Elk bevel wordt eerst doorgerekend: je ziet de kost, of het kan, en wat het na 1, 3 en 12
maanden doet tegenover niets doen. Pas na 'j' gaat het in de lijst voor deze maand.`;

async function main() {
  if (!state.landen[speler]) {
    console.log(vet("HoI4 x Pax · fase 1 · januari 2026\n"));
    for (const c of Object.values(state.landen)) console.log(`  ${c.id.padEnd(3)} ${c.naam}`);
    speler = (await vraag("\nMet welk land speel je? ")).trim().toUpperCase();
    if (!state.landen[speler]) speler = "NL";
  }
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
        case "v": case "volgende": volgende(); break;
        case "stop": case "exit": rl.close(); return;
        case "belasting": case "uitgave": case "lenen": case "bijdrukken": case "wet": {
          const o = parseOrder(cmd, args);
          if (typeof o === "string") { console.log(o); break; }
          if (toonQuote(o)) {
            const ja = (await vraag("\nBevestigen? (j/n) ")).trim().toLowerCase();
            if (ja === "j" || ja === "ja") { pending.push(o); console.log("Toegevoegd. Het gaat in bij 'volgende'."); }
          }
          break;
        }
        default: console.log("Onbekend commando. Typ 'hulp'.");
      }
    } catch (e) {
      console.log(rood(`Fout: ${(e as Error).message}`));
    }
  }
}

main();
