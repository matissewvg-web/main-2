import type { Country, CountryId, GameEvent, LedgerEntry, StatKey, WorldState } from "./types.js";

const RANGES: Partial<Record<string, [number, number]>> = {
  stabiliteit: [0, 100],
  oorlogssteun: [0, 100],
  legitimiteit: [0, 100],
  kredietscore: [0, 100],
  politiekKapitaal: [-50, 50], // onder nul: politieke schuld, met gevolgen (zie politiekfase)
  schuld: [0, Infinity],
  schuldrente: [0, 100],
  inflatie: [-10, 100000],
};

function range(key: StatKey): [number, number] {
  const [head, sub] = key.split(".") as [string, string | undefined];
  if (head === "factie" || head === "invloed") return [0, 100];
  if (head === "belasting" || head === "uitgave") return [0, 1];
  if (head === "bbp") return [0, Infinity];
  if (head === "vertrouwen" || head === "angst") return [0, 100];
  if (head === "leger") {
    if (sub === "organisatie") return [0, 100];
    if (sub === "ervaring") return [0, 0.5];
    if (sub === "efficientie") return [0.3, 1];
    return [0, Infinity];
  }
  if (key === "reputatie") return [0, 100];
  if (key === "vloot") return [0, Infinity];
  if (key === "werkloosheid") return [0.5, 60];
  if (key === "beleidsrente") return [-1, 200];
  if (key === "wisselkoers") return [1, 1000];
  if (key === "vergrijzing") return [0, 30];
  return RANGES[key] ?? [-Infinity, Infinity];
}

export function getStat(c: Country, key: StatKey): number {
  const [head, sub] = key.split(".") as [string, string | undefined];
  switch (head) {
    case "bbp": return c.bbp[sub as keyof Country["bbp"]];
    case "trend": return c.trend[sub as keyof Country["trend"]];
    case "factie": return c.facties[sub as keyof Country["facties"]].tevredenheid;
    case "invloed": return c.facties[sub as keyof Country["facties"]].invloed;
    case "belasting": return c.belasting[sub as keyof Country["belasting"]];
    case "uitgave": return c.uitgave[sub as keyof Country["uitgave"]];
    case "leger": return c.leger[sub as keyof Country["leger"]];
    case "vertrouwen": return relatie(c, sub!).vertrouwen;
    case "angst": return relatie(c, sub!).angst;
    default: return c.metrics[head as keyof Country["metrics"]];
  }
}

function writeStat(c: Country, key: StatKey, v: number): void {
  const [head, sub] = key.split(".") as [string, string | undefined];
  switch (head) {
    case "bbp": c.bbp[sub as keyof Country["bbp"]] = v; return;
    case "trend": c.trend[sub as keyof Country["trend"]] = v; return;
    case "factie": c.facties[sub as keyof Country["facties"]].tevredenheid = v; return;
    case "invloed": c.facties[sub as keyof Country["facties"]].invloed = v; return;
    case "belasting": c.belasting[sub as keyof Country["belasting"]] = v; return;
    case "uitgave": c.uitgave[sub as keyof Country["uitgave"]] = v; return;
    case "leger": c.leger[sub as keyof Country["leger"]] = v; return;
    case "vertrouwen": relatie(c, sub!).vertrouwen = v; return;
    case "angst": relatie(c, sub!).angst = v; return;
    default: c.metrics[head as keyof Country["metrics"]] = v;
  }
}

export function relatie(c: Country, ander: CountryId): { vertrouwen: number; angst: number } {
  let r = c.relaties[ander];
  if (!r) {
    r = { vertrouwen: 50, angst: 10 };
    c.relaties[ander] = r;
  }
  return r;
}

export function bbpTotaal(c: Country): number {
  return c.bbp.landbouw + c.bbp.industrie + c.bbp.diensten + c.bbp.grondstoffen;
}

/**
 * De enige plek waar getallen in de wereldstaat veranderen. Elke wijziging komt in het
 * grootboek met haar oorzaak; zo kan de speler bij elk getal vragen "waarom?".
 */
export class Tx {
  readonly entries: LedgerEntry[] = [];
  readonly events: GameEvent[] = [];

  constructor(readonly state: WorldState) {}

  land(id: CountryId): Country {
    const c = this.state.landen[id];
    if (!c) throw new Error(`Onbekend land: ${id}`);
    return c;
  }

  get(id: CountryId, key: StatKey): number {
    return getStat(this.land(id), key);
  }

  /** Telt delta op (begrensd op het geldige bereik) en geeft de echte wijziging terug. */
  add(id: CountryId, key: StatKey, delta: number, oorzaak: string, categorie: string): number {
    if (!Number.isFinite(delta)) throw new Error(`Ongeldige wijziging ${key} (${oorzaak}): ${delta}`);
    if (delta === 0) return 0;
    const c = this.land(id);
    const voor = getStat(c, key);
    const [lo, hi] = range(key);
    const na = Math.min(hi, Math.max(lo, voor + delta));
    const echt = na - voor;
    if (echt === 0) return 0;
    writeStat(c, key, na);
    this.entries.push({ beurt: this.state.beurt, land: id, key, delta: echt, na, oorzaak, categorie });
    return echt;
  }

  set(id: CountryId, key: StatKey, waarde: number, oorzaak: string, categorie: string): number {
    return this.add(id, key, waarde - this.get(id, key), oorzaak, categorie);
  }

  nieuwId(prefix: string): string {
    this.state.teller += 1;
    return `${prefix}${this.state.teller}`;
  }

  event(id: CountryId, tekst: string): void {
    this.events.push({ beurt: this.state.beurt, land: id, tekst });
  }
}
