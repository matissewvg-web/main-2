import { describe, expect, it } from 'vitest';
import { BUILDINGS, FACTION_STYLES, MAP_TYPES, RES_NAMES, SETTLEMENT_TIERS, UNITS } from '../src/config/balance';
import { ordinal, setLang, tr } from '../src/i18n';

describe('taal', () => {
  it('schakelt naar Engels en terug', () => {
    const nlFarm = BUILDINGS.farm.name;
    setLang('en');
    expect(BUILDINGS.farm.name).toBe('Farm');
    expect(UNITS.spear.name).not.toBe('');
    expect(RES_NAMES.food).toBe('Food');
    expect(SETTLEMENT_TIERS[0].name).toBe('Hamlet');
    expect(FACTION_STYLES[0].name.startsWith('House ')).toBe(true);
    expect(MAP_TYPES.continent.name).toBe('Mainland');
    expect(tr('ja', 'yes')).toBe('yes');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(11)).toBe('11th');
    setLang('nl');
    expect(BUILDINGS.farm.name).toBe(nlFarm);
    expect(FACTION_STYLES[0].name.startsWith('Huis ')).toBe(true);
    expect(tr('ja', 'yes')).toBe('ja');
    expect(ordinal(2)).toBe('2e');
  });

  it('elk gebouw en elke eenheid heeft een Engelse naam', () => {
    setLang('en');
    for (const b of Object.values(BUILDINGS)) expect(b.name).toMatch(/^[A-Za-z ']+$/);
    for (const u of Object.values(UNITS)) expect(u.short).toMatch(/^[A-Z]{3}$/);
    setLang('nl');
  });
});
