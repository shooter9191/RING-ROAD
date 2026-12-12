// 冠军阵容：1960–2025 年每一年的总冠军。每个赛季从这里随机抽 15 支当对手。
// 球员池只有 1960 年代以后的人，所以对手也从这个年代开始——再往前没人可派。
//
// 实力口径：向传奇队的平均值看齐（84.5 上下浮动 2 分），强队年份（96 公牛、17 勇士）略高一点。

import { POOL } from './players.js';
import { LEGEND_TEAMS } from './league.js';
import { overallOf } from '../sim/ratings.js';
import { rng, clamp } from '../ui/dom.js';

// 这些年份有手工做过的传奇阵容，直接用，保证「96 公牛就是乔丹那五个人」
const LEGEND_BY_YEAR = {
  1983: 'phi83', 1986: 'bos86', 1987: 'lal87', 1994: 'hou94', 1996: 'chi96',
  2001: 'lal01', 2004: 'det04', 2008: 'bos08', 2013: 'mia13', 2014: 'sas14',
  2017: 'gsw17', 2019: 'tor19', 2021: 'mil21',
};

const CITY = {
  BOS: ['波士顿', '凯尔特人', '#007a33', '#ffffff'],
  LAL: ['洛杉矶', '湖人', '#552583', '#fdb927'],
  GSW: ['金州', '勇士', '#1d428a', '#ffc72c'],
  CHI: ['芝加哥', '公牛', '#ce1141', '#0b0b0b'],
  MIA: ['迈阿密', '热火', '#98002e', '#f9a01b'],
  SAS: ['圣安东尼奥', '马刺', '#c4ced4', '#0b0b0b'],
  DET: ['底特律', '活塞', '#c8102e', '#1d42ba'],
  HOU: ['休斯顿', '火箭', '#ce1141', '#c4ced4'],
  PHI: ['费城', '76人', '#006bb6', '#ed174c'],
  NYK: ['纽约', '尼克斯', '#f58426', '#006bb6'],
  MIL: ['密尔沃基', '雄鹿', '#00471b', '#eee1c6'],
  POR: ['波特兰', '开拓者', '#e03a3e', '#0b0b0b'],
  WAS: ['华盛顿', '子弹', '#002b5c', '#e31837'],
  SEA: ['西雅图', '超音速', '#00653a', '#ffc200'],
  DAL: ['达拉斯', '独行侠', '#00538c', '#b8c4ca'],
  CLE: ['克利夫兰', '骑士', '#860038', '#fdbb30'],
  TOR: ['多伦多', '猛龙', '#ce1141', '#0b0b0b'],
  DEN: ['丹佛', '掘金', '#0e2240', '#fec524'],
  OKC: ['俄克拉荷马', '雷霆', '#007ac1', '#ef3b24'],
};

// 年份 → 队徽缩写（1960–2025，每年一个总冠军）
const CHAMP_YEARS = [
  [1960, 'BOS'], [1961, 'BOS'], [1962, 'BOS'], [1963, 'BOS'], [1964, 'BOS'], [1965, 'BOS'], [1966, 'BOS'],
  [1967, 'PHI'], [1968, 'BOS'], [1969, 'BOS'],
  [1970, 'NYK'], [1971, 'MIL'], [1972, 'LAL'], [1973, 'NYK'], [1974, 'BOS'], [1975, 'GSW'], [1976, 'BOS'],
  [1977, 'POR'], [1978, 'WAS'], [1979, 'SEA'],
  [1980, 'LAL'], [1981, 'BOS'], [1982, 'LAL'], [1983, 'PHI'], [1984, 'BOS'], [1985, 'LAL'], [1986, 'BOS'],
  [1987, 'LAL'], [1988, 'LAL'], [1989, 'DET'],
  [1990, 'DET'], [1991, 'CHI'], [1992, 'CHI'], [1993, 'CHI'], [1994, 'HOU'], [1995, 'HOU'], [1996, 'CHI'],
  [1997, 'CHI'], [1998, 'CHI'], [1999, 'SAS'],
  [2000, 'LAL'], [2001, 'LAL'], [2002, 'LAL'], [2003, 'SAS'], [2004, 'DET'], [2005, 'SAS'], [2006, 'MIA'],
  [2007, 'SAS'], [2008, 'BOS'], [2009, 'LAL'],
  [2010, 'LAL'], [2011, 'DAL'], [2012, 'MIA'], [2013, 'MIA'], [2014, 'SAS'], [2015, 'GSW'], [2016, 'CLE'],
  [2017, 'GSW'], [2018, 'GSW'], [2019, 'TOR'],
  [2020, 'LAL'], [2021, 'MIL'], [2022, 'GSW'], [2023, 'DEN'], [2024, 'BOS'], [2025, 'OKC'],
];

// 王朝级冠军给一点额外强度，别的年份按平均来
const DYNASTY = { 1966: 2, 1986: 2, 1996: 3, 2001: 2, 2017: 3, 2016: 2, 1972: 2, 2013: 1.5, 2014: 1.5 };

const eraOf = (year) => `${Math.floor(year / 10) * 10}s`;

/** 从球员池里给这支冠军凑一套阵容（同队徽 + 同时代优先） */
function rosterFor(abbr, year) {
  const decade = eraOf(year);
  const same = POOL.filter((p) => (p.teams || []).includes(abbr));
  const era = same.filter((p) => p.era === decade).sort((a, b) => overallOf(b.r) - overallOf(a.r));
  const rest = same.filter((p) => p.era !== decade).sort((a, b) => overallOf(b.r) - overallOf(a.r));
  const list = era.concat(rest);
  return {
    five: list.slice(0, 5).map((p) => p.en),
    assets: list.slice(5, 8).map((p) => p.en),
    star: list[0] ? list[0].en : null,
    players: list.slice(0, 8),
  };
}

function styleOf(players) {
  if (players.length < 3) return '磨';
  const avg = (k) => players.slice(0, 5).reduce((s, p) => s + p.r[k], 0) / Math.min(5, players.length);
  const shooters = players.slice(0, 5).filter((p) => (p.traits || []).some((t) => /三分|射手/.test(t))).length;
  if (shooters >= 2) return '投';
  if (avg('play') >= 82) return '传';
  if (avg('def') >= 84) return '磨';
  if (avg('off') >= 86) return '单';
  return '快';
}

/** 建 66 支冠军对手 */
function build() {
  const out = [];
  for (const [year, abbr] of CHAMP_YEARS) {
    const meta = CITY[abbr] || ['', abbr, '#666666', '#999999'];
    const r = rng((year * 2654435761) >>> 0);
    // 强度基准：200 季长跑标定出来的（进季后赛 63%、夺冠 14% 跟以前基本持平）
    const base = 85.8;
    const bump = DYNASTY[year] || 0;
    const off = clamp(Math.round((base + bump + (r() - 0.5) * 4) * 10) / 10, 78, 92);
    const def = clamp(Math.round((base + bump + (r() - 0.5) * 4) * 10) / 10, 78, 92);
    const roster = rosterFor(abbr, year);
    const lg = LEGEND_BY_YEAR[year] ? LEGEND_TEAMS.find((t) => t.id === LEGEND_BY_YEAR[year]) : null;
    const pace = clamp(Math.round(99 + (year >= 2010 ? 5 : year >= 2000 ? 2 : year >= 1990 ? -1 : 1) + (r() - 0.5) * 4), 92, 108);
    out.push({
      id: `ch${year}`,
      year,
      name: `${String(year).slice(2)} ${meta[1]}`,
      fullName: `${year} ${meta[0]}${meta[1]}`,
      abbr,
      color: lg ? lg.color : meta[2],
      color2: lg ? lg.color2 : meta[3],
      off,
      def,
      pace,
      style: lg ? lg.style : styleOf(roster.players),
      star: lg ? lg.star : roster.star,
      five: lg ? lg.five : roster.five,
      assets: lg ? lg.assets : roster.assets,
      blurb: lg ? lg.blurb : `${year} 年的总冠军。`,
    });
  }
  return out;
}

export const CHAMPION_TEAMS = build();
