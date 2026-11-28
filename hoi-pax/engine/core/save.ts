// Savegames: de volledige wereldstaat als JSON. Geen retcon: een save is een momentopname,
// terugdraaien kan alleen door een oudere save te laden.

import type { WorldState } from "./types.js";

export const SAVE_VERSIE = 2;

export interface Save {
  versie: number;
  gemaakt: string; // door de aanroeper ingevuld (de engine kent geen klok)
  speler: string | null;
  state: WorldState;
}

export function naarSave(state: WorldState, gemaakt: string): string {
  const save: Save = { versie: SAVE_VERSIE, gemaakt, speler: state.speler, state };
  return JSON.stringify(save);
}

export function uitSave(json: string): WorldState {
  const save = JSON.parse(json) as Save;
  if (save.versie !== SAVE_VERSIE) throw new Error(`Deze save is van versie ${save.versie}; dit spel leest versie ${SAVE_VERSIE}.`);
  if (!save.state?.landen || !save.state.regios) throw new Error("Dit is geen geldige save.");
  return save.state;
}
