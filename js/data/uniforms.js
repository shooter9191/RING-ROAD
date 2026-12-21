import { SPECIAL_KITS } from './kit-collection.js';
import { paletteOf } from './chain-rewards.js';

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
      if (year < 2019) return ['west','LAKERS',gold,purple,white];
      return ['show','LAKERS',gold,purple,white,'modern'];
    case 'GSW': return year < 1990 ? ['show','GOLDEN',white,blue,gold,'band']
      : ['bay','BAY',white,year >= 2020 ? '#1d428a' : '#006bb6','#ffc72c'];
    case 'BOS': return ['east','CELTICS',white,green,white,year < 1969 ? 'serif' : 'clover'];
    case 'CHI': return ['wind','BULLS',white,red,black];
    case 'MIA': return ['fire','HEAT',white,'#16151a','#cf1536'];
    case 'SAS': return ['west','SPURS',white,'#171923','#bbc4cb','silver'];
    case 'DET': return ['west','PISTONS',white,year < 2000 ? '#164da0' : '#063c8b',red,year < 2000 ? 'motor' : 'piston'];
    case 'HOU': return ['show','ROCKetS',white,'#ce163b','#ffc52e','slant'];
    case 'PHI': return ['east',year < 1970 ? 'PHILA' : 'SIXERS',white,red,blue,year < 1970 ? 'phila' : 'starRing'];
    case 'NYK': return ['east','NEW YORK',white,'#11438e','#ff8120','knicks'];
    case 'MIL': return year < 1990 ? ['east','Bucks',white,'#076d42',red,'buckScript']
      : ['east','BUCKS',white,'#004731','#e8dab6','rainbow'];
    case 'POR': return ['east','blazers',white,'#cf2034',black,'vertical'];
    case 'WAS': return ['east','bullets',white,'#ce253d','#134493','stars'];
    case 'SEA': return ['east','SONICS',white,'#00653a',gold,'arch'];
    case 'DAL': return ['west','DALLAS',white,'#0668af','#b6c7db','sweep'];
    case 'CLE': return ['east','CAVALIERS',white,'#860038',gold,'wine'];
    case 'TOR': return ['east','RAPTORS',white,'#ce123e',black,'arrows'];
    case 'DEN': return ['east','NUGGETS',white,'#10223d','#f9bd20','summit'];
    case 'OKC': return ['east','OKLAHOMA CITY',white,'#007ac1','#f64d24','thunder'];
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

export function chestText(value) {
  return typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9\u3400-\u9fff -]/g,'').trim().slice(0,10) : '';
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
  const chest = chestText(design.chest);
  if (chest) u.word = u.chest = chest;
  if (['college','slim'].includes(design.font)) u.font = design.font;
  for (const key of ['shorts','band','sleeve','shoe','sock']) {
    if (typeof design[key] === 'string' && valid(design[key])) u[key] = design[key];
  }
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

export function homeUniform(run) {
  return playerUniform(run?.team,paletteOf(run));
}

// 暗牌只能依赖本队和公开的球探项目，不读取候选人的号码、球队或时期。
export function scoutUniform(home, color) {
  const trim = trimFor(color,home.trim);
  return { ...home, base:color, trim, edge:ink(trim), num:white, outline:black, print:'border', lowContrast:false };
}

// 把皮肤带来的颜色也固定下来。读档时仍走定制球衣的颜色、版型和收藏款校验。
export function retireKit(run) {
  const { word, id, base, trim, num, special, neck, print, chest, font, shorts, band, sleeve, shoe, sock } = homeUniform(run);
  const pants = run.team?.homeKit?.pants;
  return { abbr:word, uniform:id, homeKit:{ base, trim, num, special, neck, print, pants, chest, font, shorts, band, sleeve, shoe, sock } };
}

export function retiredUniform(jersey, run) {
  return jersey.kit ? playerUniform(jersey.kit) : homeUniform(run);
}

function uniformYear(team) {
  const suffix = /^[a-z]{3}(\d{2})$/i.exec(team.id || '');
  return team.year || (suffix ? (+suffix[1] > 50 ? 1900 : 2000) + +suffix[1] : 2020);
}

export function historicalUniform(team, home = true) {
  team = team || {};
  const year = uniformYear(team);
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
    num = ((year >= 1979 && year < 2000) || year >= 2019) ? trim : white;
    outline = num === white ? trim : white;
  } else if (id === 'bay') {
    trim = home ? awayColor : accent;
    edge = home ? accent : white;
    num = trim;
  } else if (code === 'CHI') {
    trim = home ? red : black;
    num = trim;
    outline = home ? black : white;
  } else if (code === 'MIA') {
    trim = accent; edge = '#ffb445'; outline = trim;
    num = home ? '#16151a' : white;
  } else if (code === 'BOS') {
    edge = base;
  } else if (code === 'SAS') {
    trim = home ? awayColor : white;
    edge = outline = accent;
  } else if (code === 'DET') {
    trim = home ? awayColor : white;
    edge = num = red;
    outline = home ? awayColor : white;
  } else if (code === 'HOU') {
    trim = num = home ? awayColor : white;
    edge = accent;
  } else if (code === 'PHI') {
    trim = home ? awayColor : white;
    edge = accent;
    num = home || year < 1970 ? blue : white;
    outline = home ? red : year < 1970 ? white : blue;
  }
  trim = trimFor(base,trim);
  if (!distinct(base,num) && !distinct(base,outline)) num = ink(base);
  const u = shape(id, word, base, trim, edge, num, outline, pattern);
  if (year < 1980) u.length = .43;
  else if (year >= 1990 && year < 2000 && id !== 'wind') u.length = .73;
  else if (year >= 2000 && year <= 2014 && id === 'east') u.length = .95;
  else if (year >= 2015) u.length = .8;
  if (code === 'LAL') {
    u.pattern = year < 2000 ? 'forum' : year < 2019 ? 'millennium' : 'modern';
    u.print = u.pattern === 'millennium' ? 'border' : 'shadow';
    if (year < 1979) u.length = .41;
    if (year >= 2019 && !home) u.panel = black;
  } else if (id === 'bay') {
    u.pattern = year >= 2020 ? 'span' : 'bridge';
    u.neck = year >= 2018 ? 'round' : 'v';
    if (year < 2018) u.length = .94;
  } else if (code === 'CHI') {
    u.pattern = 'diamond';
    u.length = year < 1995 ? .66 : .84;
  } else if (code === 'MIA') {
    u.pattern = 'flame';
    if (year >= 2013 && !home) u.word = 'MIAMI';
    u.length = year <= 2010 ? 1.02 : .91;
  } else if (code === 'BOS') {
    if (!home && (year <= 1965 || year >= 2015)) u.word = 'BOSTON';
    u.length = year < 1969 ? .40 : year < 1980 ? .44 : year < 1990 ? .49 : year < 2015 ? .97 : .76;
    u.shamrock = year >= 2018;
  } else if (code === 'SAS') {
    u.neck = year < 2003 ? 'round' : 'v';
    u.length = year < 2003 ? .78 : year <= 2010 ? 1.02 : .91;
    u.print = 'border';
  } else if (code === 'DET') {
    u.neck = year < 2000 ? 'round' : 'v';
    u.length = year < 2000 ? .52 : 1.02;
    u.width = year < 2000 ? .93 : 1.06;
    if (!home && year >= 2000) u.word = 'DETROIT';
  } else if (code === 'HOU') {
    if (!home) u.word = 'HOUStOn';
    u.print = 'solid';
  } else if (code === 'PHI') {
    u.print = 'border';
    u.length = year < 1970 ? .43 : .52;
  } else if (code === 'NYK') {
    Object.assign(u,{ num:accent, outline:home ? awayColor : white, print:'border', arc:2.45 });
  } else if (code === 'MIL') {
    u.trim = home ? awayColor : white;
    u.edge = accent;
    if (year < 1990) Object.assign(u,{ arc:1.25, print:'border' });
    else if (!home) u.word = 'MILWAUKEE';
  } else if (code === 'POR') {
    u.num = home ? black : white;
    u.letter = home ? awayColor : white;
  } else if (code === 'WAS') {
    Object.assign(u,{ trim:accent, edge:home ? awayColor : white, num:accent, letter:accent });
  } else if (code === 'SEA') {
    Object.assign(u,{ trim:home ? awayColor : white, edge:accent, letter:base, arc:2.3 });
  } else if (code === 'DAL') {
    Object.assign(u,{ neck:'v', trim:'#082743', edge:accent, letter:'#082743',
      outline:home ? accent : white, num:home ? awayColor : accent, arc:1.7, print:'solid' });
  } else if (code === 'CLE') {
    Object.assign(u,{ word:home ? word : 'CLEVELAND', trim:gold, edge:home ? awayColor : white,
      num:home ? awayColor : gold, arc:1.65 });
  } else if (code === 'TOR') {
    Object.assign(u,{ trim:black, edge:home ? awayColor : white, num:home ? black : white, arc:1.55 });
  } else if (code === 'DEN') {
    Object.assign(u,{ word:home ? word : 'DENVER', trim:'#922338', edge:accent, arc:1.1,
      outline:home ? gold : '#922338', print:'border' });
  } else if (code === 'OKC') {
    Object.assign(u,{ word:home ? word : 'THUNDER', trim:home ? awayColor : white, edge:accent,
      arc:1.65, num:home ? '#172c50' : white });
  }
  return u;
}

// 年份按总决赛年计算。常规主客款沿用时，只给有对应球衣的赛季加备用款。
export function alternateUniform(team) {
  if (!team) return null;
  const year = uniformYear(team);
  const road = historicalUniform(team,false);
  if (team.abbr === 'CLE' && year === 2016) {
    return { ...road, label:'骑士金', word:'CAVS', base:gold, trim:road.base, num:road.base };
  }
  if (team.abbr === 'TOR' && year === 2019) {
    return { ...road, label:'北境红', word:'NORTH', pattern:'north', letter:black, arc:3 };
  }
  if (team.abbr === 'DEN' && year === 2023) {
    return { ...road, label:'高原蓝', word:'MILE HIGH CITY', base:'#2455a4', pattern:'mile', num:gold };
  }
  if (team.abbr === 'OKC' && year === 2025) {
    return { ...road, label:'雷霆橙', word:'OKC', base:'#f45121', edge:'#172c50', pattern:'stagger' };
  }
  if (team.abbr === 'BOS' && year === 2008) {
    return { ...road, label:'绿底黑字', word:'BOSTON', trim:'#10191b', edge:green, num:'#10191b', pattern:'blackTrim' };
  }
  if (team.abbr === 'BOS' && year === 2024) {
    return { ...road, label:'编织侧纹', base:'#ece3cb', trim:'#134636', num:'#134636', edge:'#a27a48',
      outline:'#c69758', pattern:'weave', shamrock:false };
  }
  if (team.abbr === 'SAS' && year === 2014) {
    return { ...road, label:'银灰侧号', word:'', base:'#b7bfc6', trim:'#171923', edge:white, num:'#171923',
      outline:white, pattern:'offset', print:'solid' };
  }
  if (team.abbr === 'LAL' && year >= 2003) {
    return { ...historicalUniform(team), label:'周日白', base:white, trim:purple, edge:gold, num:purple, outline:gold };
  }
  if (team.abbr === 'CHI' && year >= 1996 && year <= 1998) {
    const striped = year <= 1997;
    return { ...road, label:striped ? '黑红细条纹' : '纯黑客场', base:black, trim:red, edge:white,
      num:red, outline:white, pattern:striped ? 'pinstripe' : 'bullBlack' };
  }
  if (team.abbr === 'MIA' && year >= 2006) {
    return { ...road, label:'深红迈阿密', word:'MIAMI', base:'#a20930', trim:black, num:white, outline:black };
  }
  if (team.abbr === 'GSW') {
    if (year === 2015 || year === 2017) {
      return { ...road, label:'岩灰湾桥', base:'#384451', trim:'#ffcc40', edge:'#bac6cf', num:'#ffcc40' };
    }
    if (year === 2018) {
      return { ...road, label:'奥克兰橡树', pattern:'oak', base:'#343639', trim:white, edge:'#95989c', num:white };
    }
    if (year === 2022) {
      return { ...road, label:'黑金闪电', id:'west', pattern:'bolt', word:'WARRIORS', base:'#11171f',
        trim:'#ffc72c', edge:'#d46f25', num:'#ffc72c', outline:'#924321' };
    }
  }
  return null;
}

export function reserveUniform(team, palette) {
  return playerUniform({ ...team, awayKit:team.reserveKit }, palette, false);
}

export function matchUniforms(run, palette, team, home) {
  const reserve = run?.team?.wearReserve && run.team.reserveKit;
  const us = reserve ? reserveUniform(run.team, palette) : playerUniform(run?.team, palette, !!home);
  let them = historicalUniform(team, !home);
  let change = '';
  if (!distinct(us.base,them.base)) {
    const alt = alternateUniform(team);
    them = alt && distinct(us.base,alt.base) ? alt : historicalUniform(team, !!home);
    change = them.label || (home ? '主场款' : '客场款');
  }
  if (!distinct(us.base,them.base)) {
    const base = ink(us.base);
    const trim = distinct(base,them.base) ? them.base : ink(base);
    them = { ...them, base, trim, edge: base, num: ink(base), outline: trim };
    change = '高对比配色';
  }
  return { us, them, change };
}
