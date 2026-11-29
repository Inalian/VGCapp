const toID = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const regions = {Alola:'阿罗拉',Galar:'伽勒尔',Hisui:'洗翠',Paldea:'帕底亚'};
const namedForms = {
  raichumegax:'超级雷丘Ｘ', raichumegay:'超级雷丘Ｙ',
  lycanroc:'鬃岩狼人（白昼的样子）', lycanrocmidnight:'鬃岩狼人（黑夜的样子）', lycanrocdusk:'鬃岩狼人（黄昏的样子）',
  eeveestarter:'搭档伊布', pichuspikyeared:'皮丘（刺刺耳）', greninjabond:'甲贺忍蛙（牵绊变身）',
  rockruffdusk:'岩狗狗（我行我素）', miniormeteor:'小陨星（流星的样子）',
  necrozmaduskmane:'奈克洛兹玛（黄昏之鬃）', necrozmadawnwings:'奈克洛兹玛（拂晓之翼）', necrozmaultra:'究极奈克洛兹玛',
  maushold:'一家鼠（三只家庭）', mausholdfour:'一家鼠（四只家庭）',
  ogerpon:'厄诡椪（碧草面具）', ogerponwellspring:'厄诡椪（水井面具）', ogerponhearthflame:'厄诡椪（火灶面具）', ogerponcornerstone:'厄诡椪（础石面具）',
  squawkabilly:'怒鹦哥（绿羽毛）', squawkabillyblue:'怒鹦哥（蓝羽毛）', squawkabillyyellow:'怒鹦哥（黄羽毛）', squawkabillywhite:'怒鹦哥（白羽毛）',
};
const typeLabels = {Normal:'一般',Fire:'火',Water:'水',Electric:'电',Grass:'草',Ice:'冰',Fighting:'格斗',Poison:'毒',Ground:'地面',Flying:'飞行',Psychic:'超能力',Bug:'虫',Rock:'岩石',Ghost:'幽灵',Dragon:'龙',Dark:'恶',Steel:'钢',Fairy:'妖精'};

const officialMegaNames = {
  // 《宝可梦传说 Z-A 超次元爆涌》简体中文官网的形态名称。
  lucariomegaz:'超级路卡利欧Ｚ',
  garchompmegaz:'超级烈咬陆鲨Z',
};

export function normalizeSpeciesName(id, entry, label) {
  if (!entry.mega) return label;
  const published=officialMegaNames[id];
  const wrapped=label?.match(/^[^()（）]+(?:（(超级[^()（）]+)）|\((超级[^()（）]+)\))$/u);
  const value=published || wrapped?.[1] || wrapped?.[2] || label;
  return value?.startsWith('超级') ? value.replace(/[ＸＹＺ]$/u,letter=>letter.normalize('NFKC')) : value;
}

export function formName(id, entry, text, speciesNames, pokeForms, ordinal) {
  const base = text[entry.base]?.name || speciesNames[entry.num] || `图鉴编号 ${entry.num}`;
  const row = text[id];
  if (namedForms[id]) return namedForms[id];
  if (row?.name && (id === entry.base || row.name !== base)) return row.name;
  if (id === entry.base) return base;
  if (pokeForms[id]?.name && pokeForms[id].name !== base) return pokeForms[id].name;
  const form = row?.forme || pokeForms[id]?.forme;
  if (form && /\p{Script=Han}/u.test(form)) return `${base}（${form}）`;
  if (entry.mega) return `超级${base}${({ 'Mega-X':'Ｘ', 'Mega-Y':'Ｙ', 'Mega-Z':'Ｚ' })[entry.forme] || ''}`;
  if (regions[entry.forme]) return `${base}（${regions[entry.forme]}的样子）`;
  if (entry.base === 'arceus' && typeLabels[entry.forme]) return `${base}（${typeLabels[entry.forme]}属性）`;
  if (entry.forme === 'F') return `${base}（雌性）`;
  if (entry.forme === 'M') return `${base}（雄性）`;
  if (entry.forme === 'Totem') return `${base}（霸主）`;
  return `${base}（形态 ${ordinal}）`;
}

// Read quoted cells, including escaped quotes and embedded newlines.
export function csvRows(csv) {
  return [...csvRecords(csv)];
}

function* csvRecords(csv) {
  let cells = [], cell = '', quoted = false;
  let header = true;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (quoted && char === '"' && csv[i+1] === '"') {cell += '"';i++;}
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === ',') {cells.push(cell);cell='';}
    else if (!quoted && char === '\n') {
      cells.push(cell.replace(/\r$/,''));
      if (!header) yield cells;
      header=false;cells=[];cell='';
    }
    else cell += char;
  }
  if (!header && (cell || cells.length)) yield [...cells,cell];
}

export function translatedNames(csv) {
  const rows = csvRows(csv);
  const chinese = new Map(rows.filter(([,lang]) => lang==='12').map(([key,,name]) => [key,name]));
  return Object.fromEntries(rows.filter(([key,lang]) => lang==='9' && chinese.get(key)).map(([key,,name]) => [toID(name),chinese.get(key)]));
}

export function translatedForms(csv, forms) {
  const formsById = new Map(csvRows(forms).map(([id,identifier]) => [id,toID(identifier)]));
  return Object.fromEntries(csvRows(csv).filter(([id,lang]) => lang==='12' && formsById.has(id)).map(([id,,forme,name]) => [formsById.get(id),{forme,name}]));
}

export function gameDescriptions(namesCsv, descriptionsCsv, versions) {
  const identifiers = new Map(csvRows(namesCsv).filter(([,language])=>language==='9').map(([number,,name])=>[number,toID(name)]));
  const entries = Object.create(null);
  for (const [number,group,language,text] of csvRecords(descriptionsCsv)) {
    const key=identifiers.get(number);
    const version=versions[group];
    const locale=language==='12'?'zh':language==='9'?'en':null;
    if (!key || !version || !locale || !text?.trim()) continue;
    const row=entries[key] ||= {};
    const edition=row[version] ||= {};
    edition[locale]=text.replace(/\s+/g,' ').trim();
  }
  return entries;
}

export function effectTranslation(key, localized, english, champions, changed, fallback) {
  const version = champions ? localized?.champions : localized?.gen9;
  const description = version?.shortDesc || version?.desc;
  const generic = !champions || (!changed && !english?.champions?.shortDesc && !english?.champions?.desc);
  return {zh:localized?.name || fallback?.[key], zhDesc: description || (generic ? localized?.shortDesc || localized?.desc : '') || ''};
}
