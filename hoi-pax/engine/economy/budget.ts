import { bbpTotaal, type Tx } from "../core/ledger.js";
import { SPENDING, TAXES, type Country, type CountryId, type SpendKind, type TaxKind } from "../core/types.js";
import { TAX_BASE } from "../policy.js";
import { ministerEffect } from "../politics/kabinet.js";
import { extraUitkeringen, vergrijzingskosten } from "./arbeid.js";

export interface Begroting {
  inkomsten: Partial<Record<TaxKind | "steun", number>>;
  uitgaven: Partial<Record<SpendKind | "rente" | "uitkeringen" | "vergrijzing", number>>;
  saldo: number; // per maand, mld (negatief = tekort)
  tekortPct: number; // geannualiseerd, % bbp (positief = tekort)
  inningsgraad: number; // 0-1
}

export const TAX_LABEL: Record<TaxKind, string> = {
  inkomen: "Inkomstenbelasting en premies",
  vennootschap: "Vennootschapsbelasting",
  btw: "Btw en accijnzen",
  invoer: "Invoertarieven",
};

export const SPEND_LABEL: Record<SpendKind, string> = {
  defensie: "Defensie",
  sociaal: "Sociale zekerheid en zorg",
  ambtenaren: "Ambtenaren en bestuur",
  onderwijs: "Onderwijs",
  infrastructuur: "Infrastructuur",
  subsidies: "Subsidies",
};

/** Hoeveel van de verschuldigde belasting echt binnenkomt. */
export function inningsgraad(c: Country): number {
  let g = (0.7 + 0.3 * (c.metrics.stabiliteit / 100)) * (1 + 0.02 * ministerEffect(c, "financien"));
  if (c.metrics.inflatie > 50) g *= 50 / c.metrics.inflatie; // geld is waardeloos tegen de tijd dat het binnenkomt
  return g;
}

export function berekenBegroting(c: Country): Begroting {
  const y = bbpTotaal(c) / 12;
  const graad = inningsgraad(c);
  const inkomsten: Begroting["inkomsten"] = {};
  const uitgaven: Begroting["uitgaven"] = {};
  let saldo = 0;
  for (const t of TAXES) {
    const v = y * TAX_BASE[t] * c.belasting[t] * graad * c.vast.belastingbasis;
    inkomsten[t] = v;
    saldo += v;
  }
  if (c.vast.steunPerMaand > 0) {
    inkomsten.steun = c.vast.steunPerMaand;
    saldo += c.vast.steunPerMaand;
  }
  for (const s of SPENDING) {
    const v = y * c.uitgave[s];
    uitgaven[s] = v;
    saldo -= v;
  }
  const rente = (c.metrics.schuld * c.metrics.schuldrente) / 100 / 12;
  uitgaven.rente = rente;
  saldo -= rente;
  const uitk = extraUitkeringen(c, y);
  if (Math.abs(uitk) > 1e-9) {
    uitgaven.uitkeringen = uitk;
    saldo -= uitk;
  }
  const verg = vergrijzingskosten(c, y);
  if (verg > 0) {
    uitgaven.vergrijzing = verg;
    saldo -= verg;
  }
  // Begrensd: een economie die tot bijna niets is ingestort, mag de rekensom niet laten ontsporen.
  const tekortPct = Math.max(-100, Math.min(100, ((-saldo * 12) / Math.max(1, bbpTotaal(c))) * 100));
  return { inkomsten, uitgaven, saldo, tekortPct, inningsgraad: graad };
}

/** Boekt de begroting van deze maand en dekt een kastekort met nieuwe obligaties. */
export function begrotingsfase(tx: Tx, id: CountryId, nieuweRente: number): Begroting {
  const c = tx.land(id);
  const b = berekenBegroting(c);
  for (const t of TAXES) tx.add(id, "kas", b.inkomsten[t] ?? 0, TAX_LABEL[t], "begroting");
  if (b.inkomsten.steun) tx.add(id, "kas", b.inkomsten.steun, "Buitenlandse steun", "begroting");
  for (const s of SPENDING) tx.add(id, "kas", -(b.uitgaven[s] ?? 0), SPEND_LABEL[s], "begroting");
  tx.add(id, "kas", -(b.uitgaven.rente ?? 0), "Rente op de staatsschuld", "begroting");
  if (b.uitgaven.uitkeringen) tx.add(id, "kas", -b.uitgaven.uitkeringen, b.uitgaven.uitkeringen > 0 ? "Extra werkloosheidsuitkeringen" : "Minder werkloosheidsuitkeringen", "begroting");
  if (b.uitgaven.vergrijzing) tx.add(id, "kas", -b.uitgaven.vergrijzing, "Vergrijzing (pensioen en zorg)", "begroting");

  // Inflatie holt kas en schuld uit (alles staat in vaste dollars).
  const erosie = c.metrics.inflatie / 100 / 12;
  if (c.metrics.kas > 0) tx.add(id, "kas", -c.metrics.kas * erosie, "Inflatie holt de kas uit", "inflatie");
  tx.add(id, "schuld", -c.metrics.schuld * erosie, "Inflatie holt de schuld uit", "inflatie");

  // Een overschot lost schuld af; geld dat je zelf leende blijft op de kas.
  if (b.saldo > 0 && c.metrics.schuld > 0 && c.metrics.kas > 0) {
    const aflossing = Math.min(b.saldo, c.metrics.schuld, c.metrics.kas);
    tx.add(id, "kas", -aflossing, "Begrotingsoverschot lost schuld af", "financiering");
    tx.add(id, "schuld", -aflossing, "Begrotingsoverschot lost schuld af", "financiering");
  }

  if (c.metrics.kas < 0) {
    const tekort = -c.metrics.kas;
    if (c.wanbetaling || c.metrics.kredietscore < 15) {
      // Niemand leent nog: de rekening valt bij de bevolking.
      tx.add(id, "stabiliteit", -2, "Lonen en uitkeringen niet uitbetaald (niemand leent nog)", "crisis");
      tx.add(id, "factie.werknemers", -3, "Lonen en uitkeringen niet uitbetaald", "crisis");
      tx.add(id, "factie.leger", -2, "Soldij niet uitbetaald", "crisis");
    } else {
      leen(tx, id, tekort, nieuweRente, "Automatische obligatie-uitgifte om het kastekort te dekken");
    }
  }
  return b;
}

export function leen(tx: Tx, id: CountryId, bedrag: number, rente: number, oorzaak: string): void {
  const c = tx.land(id);
  const oud = c.metrics.schuld;
  const nieuweGem = oud + bedrag > 0 ? (oud * c.metrics.schuldrente + bedrag * rente) / (oud + bedrag) : rente;
  tx.add(id, "kas", bedrag, oorzaak, "financiering");
  tx.add(id, "schuld", bedrag, oorzaak, "financiering");
  tx.set(id, "schuldrente", nieuweGem, `Nieuwe leningen tegen ${rente.toFixed(1).replace(".", ",")}%`, "financiering");
}
