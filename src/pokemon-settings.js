import {statPointsToEVs} from './investment.js';

export const moveSlotCount = 4;

export function highestUsage(rates, allowed) {
  return Object.entries(rates || {}).filter(([id,rate])=>Number.isFinite(rate) && rate>0 && allowed(id))
    .sort(([,left],[,right])=>right-left)[0]?.[0];
}

export function rankMoveChoices(moves, types, rates, reportedOrder=[]) {
  const order=new Map(reportedOrder.map((id,index)=>[id,index]));
  const power=move=>Number(move.basePower) || 0;
  const group=move=>power(move)>0?(types.includes(move.type)?0:1):2;
  const rate=id=>Number.isFinite(rates?.[id]) && rates[id]>0?rates[id]:0;
  return [...moves].sort(([left,a],[right,b])=>{
    const usage=rate(right)-rate(left);
    if (usage) return usage;
    if (!rates) {
      const orderDiff=(order.get(left) ?? Infinity)-(order.get(right) ?? Infinity);
      if (orderDiff) return orderDiff;
    }
    return group(a)-group(b) || (group(a)===0?0:String(a.type).localeCompare(String(b.type))) ||
      power(b)-power(a) || left.localeCompare(right);
  }).map(([id])=>id);
}

export function fillMoveSlots(selected, ranked, preserveUnavailable=false, fillEmpty=true) {
  const available=new Set(ranked), used=new Set();
  const moves=Array.from({length:moveSlotCount},(_,index)=>{
    const id=selected[index];
    if (!id || used.has(id) || !preserveUnavailable && !available.has(id)) return '';
    used.add(id);
    return id;
  });
  if (!fillEmpty) return moves;
  return moves.map(id=>{
    if (id) return id;
    const fill=ranked.find(move=>!used.has(move));
    if (fill) used.add(fill);
    return fill || '';
  });
}

export function championConfiguration(snapshot, side, learnsetId = side.id) {
  const entry = snapshot.species[side.id];
  const source = snapshot.species[learnsetId];
  const dex = snapshot.champions;
  return Boolean(entry?.champions && source?.champions &&
    (!side.item || dex.items[side.item]?.available) &&
    (!entry.requiredItems.length || entry.requiredItems.includes(side.item)) &&
    (!side.ability || entry.abilities.includes(side.ability) && dex.abilities[side.ability]?.available) &&
    side.moves.every(id => !id || dex.moves[id]?.available && source.pool.includes(id)));
}

export function pokemonSettingsOptions({rule = 'champions', isTeamEditor = false, showMax = false, hasBoostStages = true} = {}) {
  const modern = rule === 'gen9';
  return {
    pointLabel: modern ? '努力' : '能力点数',
    sectionLabel: modern ? '努力值' : '能力点数',
    showBaseStats: true,
    showIVs: modern,
    showStages: !isTeamEditor && Boolean(hasBoostStages),
    showCondition: !isTeamEditor,
    showHP: !isTeamEditor,
    showTera: modern,
    showMax: Boolean(showMax && !isTeamEditor),
  };
}

export function renderStatControls({
  slot, axes, labels, baseStats, points, ivs, ivBounds = [0, 31], maxPoint, pointLabel,
  showBaseStats = true, showIVs = false, showStages = true, statModifier = () => '', stageLabel = () => '0',
}) {
  const [minIV, maxIV] = ivBounds;
  const headings = [
    '能力',
    ...(showBaseStats ? ['种族'] : []),
    ...(showIVs ? ['个体'] : []),
    pointLabel,
    '实数',
    ...(showStages ? ['等级'] : []),
  ];
  const shortcuts = (axis, kind, min, limit, label) => [[min, min === 0 ? '置零' : '置最低'], [limit, '置满']].map(([value, text]) =>
    `<button class="max-point" data-side="${slot}" data-set-${kind}="${axis}" data-point-value="${value}" aria-label="${label}${text}">${text}</button>`).join('');
  const rows = axes.map((axis, j) => {
    const label = labels[j];
    const baseCell = showBaseStats ? `<span class="stat-base">${baseStats?.[axis] ?? '—'}</span>` : '';
    const ivCell = showIVs
      ? `<div class="point-editor"><input id="iv-${slot}-${axis}" aria-label="${label}个体值" type="number" inputmode="numeric" min="${minIV}" max="${maxIV}" data-side="${slot}" data-iv="${axis}" value="${ivs(axis)}">${shortcuts(axis, 'iv', minIV, maxIV, `${label}个体值`)}</div>`
      : '';
    const pointCell = `<div class="point-editor"><input id="point-${slot}-${axis}" aria-label="${label}${pointLabel}" data-side="${slot}" data-point="${axis}" type="number" inputmode="numeric" min="0" max="${maxPoint}" value="${points[axis] || 0}">${shortcuts(axis, 'point', 0, maxPoint, label)}</div>`;
    const stage = stageLabel(axis);
    const stageCell = showStages
      ? (j ? `<button class="stage-button" aria-label="${label}能力等级 ${stage}" aria-haspopup="dialog" data-side="${slot}" data-boost-picker="${axis}">${stage}</button>` : '<span></span>')
      : '';
    return `<div class="stat-control"><label class="${statModifier(axis)}" for="point-${slot}-${axis}">${label}</label>${baseCell}${ivCell}${pointCell}<b id="stat-${slot}-${axis}">—</b>${stageCell}</div>`;
  });
  const classes = ['stat-controls', 'with-max', showBaseStats ? 'has-base' : '', showIVs ? 'has-ivs' : '', showStages ? 'has-stages' : ''].filter(Boolean).join(' ');
  return `<div class="${classes}"><div class="stat-control stat-heading" aria-hidden="true">${headings.map(heading => `<span>${heading}</span>`).join('')}</div>${rows.join('')}</div>`;
}

export function renderPokemonSettings({slot, name, nameHtml, gender, scope, types, weight, source, warning,
  level, effects, hp, recommendations, investment, moves}) {
  const open = Boolean(recommendations?.open && !recommendations?.disabled);
  return `<section class="panel side pokemon-settings side-${slot}" aria-label="宝可梦配置">
    <div class="side-identity">
      <div class="side-head"><div class="pokemon-identity"><button type="button" class="species-picker-button" data-picker="${slot}" aria-haspopup="dialog" title="${name}">${nameHtml || name}</button>${gender}</div>${scope || ''}</div>
      <div class="tokens side-tokens">${types}<small class="species-weight" aria-label="体重 ${weight}">${weight}</small><span class="side-source" data-config-source="${slot}">${source}</span>${warning}
        <label class="side-level">等级<input type="number" inputmode="numeric" min="${level.min}" max="${level.max}" data-side="${slot}" data-level value="${level.value}"></label>
      </div>
    </div>
    <div class="form-grid effect-controls">${effects}</div>
    ${hp}
    ${recommendations?`<div class="side-section pokemon-recommendations">
      <div class="recommendation-header">
        <button type="button" class="recommendation-toggle" data-toggle-preset="${slot}" aria-expanded="${open}" aria-controls="recommended-${slot}" ${recommendations.disabled?'disabled':''}>推荐配置</button>
        ${recommendations.source}
      </div>
      <div class="presets" id="recommended-${slot}" ${open?'':'hidden'}>${recommendations.content}</div>
    </div>`:''}
    ${investment}
    <div class="side-section"><h3 class="source-heading">招式 ${moves.source}</h3><div class="move-controls">${moves.slots.map(button=>
      `<div class="move-editor-row">${button}</div>`).join('')}</div></div>
  </section>`;
}

export function createCalculatorPokemon(api, generation, name, options) {
  const subject = new api.Pokemon(generation, name, options);
  if (generation.num !== 0 || subject.level === options.level) return subject;
  return setChampionsLevel(subject, api, options.level, options.curHP);
}

function setChampionsLevel(subject, api, level, hp) {
  // Showdown's Champions Level Clause uses the Gen 9 formula with converted stat points.
  const gen9 = api.Generations.get(9);
  subject.level = level;
  for (const [stat, base] of Object.entries(subject.species.baseStats)) {
    const evs = statPointsToEVs(subject.evs[stat]);
    subject.rawStats[stat] = subject.stats[stat] = api.Stats.calcStat(gen9, stat, base, 31, evs, level, subject.nature);
  }
  subject.originalCurHP = Math.min(hp ?? subject.rawStats.hp, subject.rawStats.hp);
  const clone = subject.clone.bind(subject);
  subject.clone = () => setChampionsLevel(clone(), api, level, subject.originalCurHP);
  return subject;
}
