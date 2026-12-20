import { SPECIAL_KITS } from './kit-collection.js';

// 存档只记定制项，未设置的部分随球队配色及皮肤变化。客场默认跟随主场。
const white = '#fffaf0', black = '#151924', gold = '#ffbd28', purple = '#552583';
const blue = '#164797', red = '#ce1538', green = '#007a43';
export const CUTS = [
  ['show', '复古短裤'], ['bay', '圆形桥纹'], ['west', '宽松长裤'],
  ['wind', '菱形裤边'], ['east', '双线滚边'], ['fire', '弧形拼色'],
];
const dimensions = {
  show: [.48, .90], bay: [.81, .96], west: [1.02, 1.08],
  wind: [.88, 1.04], east: [.47, .87], fire: [.96, 1.01],
};

// 以队史标志性元素为参考，字样和装饰按像素画面简化。
// 每项为版型、胸字、主场底色、客场底色、装饰色和可选图案。
function history(code, year) {
  switch (code) {
    case 'LAL':
      if (year < 2000) return ['show','LAKERS',gold,purple,white];
      if (year < 2018) return ['west','LAKERS',gold,purple,white];
      return ['show','LAKERS',gold,purple,white,'modern'];
    case 'GSW': return year < 1990 ? ['show','GOLDEN',white,blue,gold,'band']
      : ['bay','BAY',year === 2017 ? '#ffcb31' : white,blue,gold];
    case 'BOS': return ['east','BOSTON',white,green,white];
    case 'CHI': return ['wind','CHICAGO',white,red,black];
    case 'MIA': return ['fire','MIAMI',white,'#242431','#cf1536'];
    case 'SAS': return ['west','SPURS',white,'#171923','#c4ced4','rail'];
    case 'DET': return ['west','PISTONS',white,blue,red,'rail'];
    case 'HOU': return ['show','ROCKETS',white,red,gold,'slant'];
    case 'PHI': return ['east','SIXERS',white,blue,red,'stars'];
    case 'NYK': return ['east','NEW YORK',white,'#11438e','#ff8120','rail'];
    case 'MIL': return year < 1990 ? ['east','BUCKS',white,'#076d42',red,'band']
      : ['east','BUCKS','#f5ecd9','#004731','#e8dab6','rail'];
    case 'POR': return ['east','PORTLAND',white,black,red,'sash'];
    case 'WAS': return ['show','BULLETS',white,red,'#134493','band'];
    case 'SEA': return ['east','SEATTLE',white,'#00653a',gold,'band'];
    case 'DAL': return ['west','DALLAS',white,'#07508c','#b6c7db','rail'];
    case 'CLE': return ['show','CAVS',white,'#860038',gold,'slant'];
    case 'TOR': return ['fire','RAPTORS',white,'#d6193e',black,'chevron'];
    case 'DEN': return ['show','DENVER',white,'#10223d','#f9bd20','peak'];
    case 'OKC': return ['fire','THUNDER',white,'#007ac1','#f64d24','rail'];
    case 'PHX': return ['fire','SUNS',white,'#43277a','#f78124','slant'];
    default: return null;
  }
}

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
function light(hex) {
  const [r,g,b] = rgb(hex);
  return .299*r + .587*g + .114*b;
}
function ink(hex) { return light(hex) > 152 ? black : white; }
function valid(s, fallback) { return /^#[0-9a-f]{6}$/i.test(s) ? s : fallback; }
// 同一件衣服上的边条允许比两队底色更接近，保留热火黑红等队色搭配。
function trimFor(base, trim) {
  const a = rgb(base), b = rgb(trim);
  return Math.hypot(...a.map((v,i) => v-b[i])) < 72 ? ink(base) : trim;
}

export function distinct(a, b) {
  const x = rgb(a), y = rgb(b);
  const gap = Math.abs(light(a) - light(b));
  // 同为深色时需要更大的色差，否则远景里容易混成一团。
  return gap >= 92 || (gap >= 47 && Math.hypot(...x.map((v,i) => v-y[i])) >= 145);
}

function shape(id, word, base, trim, edge, num, outline, pattern = '') {
  const [length,width] = dimensions[id];
  return { id, word, base, trim, edge, num, outline, pattern, length, width };
}

export function playerUniform(team = {}, palette = {}, home = true) {
  const away = !home && team.awayKit;
  const custom = away || team.homeKit || {};
  const special = SPECIAL_KITS.find(k => k.id === custom.special);
  const design = special || custom;
  const cut = special || away ? design.cut : team.uniform;
  const id = CUTS.find(([key]) => key === cut)?.[0] || 'wind';
  const base = valid(design.base, valid(palette.primary, '#6f2da8'));
  const trim = trimFor(base,valid(design.trim, valid(palette.secondary, gold)));
  const word = String(team.abbr || 'MAM').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5) || 'MAM';
  const num = valid(design.num, ink(base));
  const outline = distinct(num,trim) && distinct(base,num) ? trim : ink(num);
  const u = shape(id, word, base, trim, ink(trim), num, outline);
  if (special) {
    u.special = special.id;
    u.outline = special.id === 'stripe' ? black : '#663d16';
    u.edge = special.id === 'perfect' ? '#173349' : white;
  }
  if (['round','v','split'].includes(design.neck)) u.neck = design.neck;
  if (['solid','border','shadow'].includes(design.print)) u.print = design.print;
  if (design.pants === 'short') u.length = .48;
  if (design.pants === 'regular') u.length = .77;
  if (design.pants === 'long') u.length = 1.02;
  if (Math.abs(light(base)-light(num)) < 65) {
    u.print = 'border';
    u.outline = ink(base);
    u.lowContrast = true;
  }
  return u;
}

export function historicalUniform(team, home = true) {
  team = team || {};
  const suffix = /^(?:[a-z]{3})(\d{2})$/i.exec(team.id || '');
  const year = team.year || (suffix ? (+suffix[1] > 50 ? 1900 : 2000) + +suffix[1] : 2020);
  const code = team.abbr;
  const record = history(code, year);
  if (!record) {
    const primary = valid(team.color,blue);
    const alt = valid(team.color2,ink(primary));
    return playerUniform(team,{primary:home ? primary : alt, secondary:home ? alt : primary});
  }
  const [id, word, homeColor, awayColor, accent, pattern] = record;
  const base = home ? homeColor : awayColor;
  let trim = home ? awayColor : accent;
  let edge = home ? accent : homeColor;
  let num = home ? awayColor : white, outline = accent;
  if (code === 'LAL') {
    trim = home ? purple : gold;
    edge = white;
    num = ((year < 2000 && !home) || year >= 2018) ? trim : white;
    outline = num === white ? trim : white;
  } else if (id === 'bay') {
    trim = home ? blue : gold;
    edge = white;
    num = trim;
  } else if (code === 'CHI') {
    trim = home ? red : black;
    num = trim;
    outline = edge;
  } else if (code === 'MIA') {
    trim = accent; edge = '#ffb445'; outline = trim;
  } else if (code === 'BOS') {
    edge = base;
  }
  trim = trimFor(base,trim);
  if (!distinct(base,num) && !distinct(base,outline)) num = ink(base);
  const u = shape(id, word, base, trim, edge, num, outline, pattern);
  if (year < 1980) u.length = .43;
  else if (year >= 1990 && year < 2000 && id !== 'wind') u.length = .73;
  else if (year >= 2000 && year <= 2014 && id === 'east') u.length = .95;
  else if (year >= 2015) u.length = .8;
  return u;
}

export function matchUniforms(run, palette, team, home) {
  const us = playerUniform(run?.team, palette, !!home);
  let them = historicalUniform(team, !home);
  if (!distinct(us.base,them.base)) them = historicalUniform(team, !!home);
  if (!distinct(us.base,them.base)) {
    const base = ink(us.base);
    const trim = distinct(base,them.base) ? them.base : ink(base);
    them = { ...them, base, trim, edge: base, num: ink(base), outline: trim };
  }
  return { us, them };
}
