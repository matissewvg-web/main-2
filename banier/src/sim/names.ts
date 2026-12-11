import { Rng } from '../core/rng';

const PRE = [
  'Aal', 'Bever', 'Brug', 'Dender', 'Eke', 'Gaver', 'Hel', 'Kort', 'Lier', 'Meer', 'Oost', 'Ronse', 'Tiel', 'Velt', 'Wolve',
  'Zand', 'Asse', 'Berg', 'Dorne', 'Elve', 'Grim', 'Halle', 'Ise', 'Kalm', 'Lede', 'Moer', 'Nieuw', 'Opp', 'Peer', 'Rame',
  'Schel', 'Stein', 'Ter', 'Vorst', 'Wars', 'Haas', 'Merk', 'Boch', 'Lok', 'Swal', 'Huls', 'Wijn', 'Erps', 'Gooi', 'Riem',
];
const SUF = [
  'gem', 'hove', 'dorp', 'beke', 'donk', 'rode', 'loo', 'kerke', 'dam', 'burg', 'meer', 'wijk', 'zele', 'tergem', 'hout',
  'voorde', 'stede', 'veld', 'bergen', 'brecht', 'lare', 'akker', 'sel', 'hem', 'hoven', 'kapelle', 'mont', 'ingen',
];

export class NameGen {
  private used = new Set<string>();
  constructor(private rng: Rng) {}
  next(): string {
    for (let k = 0; k < 50; k++) {
      const n = this.rng.pick(PRE) + this.rng.pick(SUF);
      if (!this.used.has(n)) {
        this.used.add(n);
        return n;
      }
    }
    const n = this.rng.pick(PRE) + this.rng.pick(SUF) + ' ' + (this.used.size + 1);
    this.used.add(n);
    return n;
  }
}
