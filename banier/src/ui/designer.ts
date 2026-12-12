/**
 * Legersamensteller: kies per soort hoeveel man, geef het leger een naam en bewaar het
 * als sjabloon. Daarna zet je het met één klik op eigen land neer.
 */
import { U, UNITS, UNIT_COUNT, UnitId } from '../config/balance';
import { tr } from '../i18n';
import { ArmyTemplate, templateCost, templateMen, templateStep } from '../sim/encircle';
import { SIMPLE_UNITS } from '../sim/waves';
import { unitImg } from './uiIcons';

const esc = (t: string): string => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Houdt het formulier bij terwijl het open staat. */
export interface DesignerDraft {
  /** Index van het sjabloon dat bewerkt wordt, -1 = nieuw. */
  index: number;
  name: string;
  comp: number[];
}

export function designerHtml(d: DesignerDraft, have: number): string {
  const men = templateMen(d.comp);
  const cost = templateCost(d.comp);
  const rows = SIMPLE_UNITS.map((u: UnitId) => {
    const def = UNITS[u];
    const n = d.comp[U[u]];
    const step = templateStep(u);
    return `<div class="dz-row">
      <span class="dz-ic">${unitImg(U[u])}</span>
      <span class="dz-name"><b>${def.name}</b><small>${esc(def.role)}</small></span>
      <button data-action="tpl-sub:${u}" ${n <= 0 ? 'disabled' : ''}>−</button>
      <span class="dz-n">${n}</span>
      <button data-action="tpl-add:${u}">+</button>
      <small class="dz-step">${tr(`per ${step}`, `per ${step}`)}</small>
    </div>`;
  }).join('');
  // Verhoudingsbalk: hoe het leger is opgebouwd.
  const bar = men
    ? SIMPLE_UNITS.filter((u) => d.comp[U[u]] > 0)
        .map((u) => `<span style="flex:${d.comp[U[u]]}" title="${UNITS[u].name}">${UNITS[u].short}</span>`)
        .join('')
    : `<span style="flex:1;opacity:.6">${tr('leeg', 'empty')}</span>`;
  return `<div class="box dz">
    <h2>${d.index < 0 ? tr('Nieuw leger samenstellen', 'Design a new army') : tr('Leger aanpassen', 'Edit army')}</h2>
    <label>${tr('Naam', 'Name')} <input id="dz-name" maxlength="20" value="${esc(d.name)}"></label>
    <div class="dz-rows">${rows}</div>
    <div class="dz-bar">${bar}</div>
    <p class="dz-sum"><b>${men}</b> ${tr('man', 'men')} · ${tr('kost', 'costs')} <b class="${cost > have ? 'dz-poor' : ''}">${cost}</b> ${tr('troepen', 'troops')} (${tr('je hebt', 'you have')} ${Math.floor(have)})</p>
    <div class="dz-btns">
      ${d.index >= 0 ? `<button data-action="tpl-del" class="dz-del">${tr('Verwijderen', 'Delete')}</button>` : ''}
      <span style="flex:1"></span>
      <button data-action="tpl-close">${tr('Annuleren', 'Cancel')}</button>
      <button data-action="tpl-save" class="dz-ok" ${men ? '' : 'disabled'}>${tr('Opslaan en plaatsen', 'Save and place')}</button>
    </div>
  </div>`;
}

export function blankDraft(index: number, t?: ArmyTemplate): DesignerDraft {
  return { index, name: t?.name ?? tr('Leger', 'Army'), comp: t ? t.comp.slice() : new Array(UNIT_COUNT).fill(0) };
}
