import { editionStatLine } from './player-editions.js';
import { alternateUniform, historicalUniform, playerUniform } from './uniforms.js';
import { CHAMPION_TEAMS } from './champions.js';

const TEAM_COLORS = {
  BOS: '#007a33', LAL: '#552583', GSW: '#1d428a', CHI: '#ce1141', MIA: '#98002e',
  SAS: '#191c24', NYK: '#f58426', PHI: '#006bb6', DET: '#c8102e', CLE: '#860038',
  HOU: '#ce1141', MIL: '#00471b', PHO: '#e56020', POR: '#e03a3e', OKC: '#007ac1',
  UTA: '#002b5c', DAL: '#00538c', DEN: '#0e2240', IND: '#002d62', ATL: '#e03a3e',
  WAS: '#002b5c', ORL: '#0077c0', CHA: '#1d1160', MEM: '#5d76a9', MIN: '#0c2340',
  NOP: '#0c2340', SAC: '#5a2d81', TOR: '#ce1141', BKN: '#1d1d1d', LAC: '#c8102e',
  SEA: '#00653a', NJN: '#002b5c', STL: '#e03a3e', CIN: '#fdb927', KCK: '#5a2d81',
  BUF: '#ff6900', NYN: '#002b5c', NOH: '#0c2340', SDC: '#1d428a', WSB: '#002b5c',
  BAL: '#002b5c', PHW: '#165698', MNL: '#3478a8', SYR: '#e03a3e', TRI: '#00653a',
  KEN: '#16488a', PTP:'#254b85', VIR:'#ce2038',
};

const aliases = {
  PHX:'PHO', BRK:'BKN', CHO:'CHA', CHH:'CHA', SFW:'GSW', SDR:'HOU', NOJ:'UTA',
  KCO:'KCK', INA:'IND', NYA:'NJN', NOK:'NOH', MLH:'STL', DNR:'DEN', DNA:'DEN',
  UTS:'UTA', SSL:'STL',
};
const trims = {
  ORL:'#a9c0ce', PHO:'#422778', UTA:'#f9c231', IND:'#ffbf25', MEM:'#77a1d2',
  MIN:'#78be20', SAC:'#a9aabc', CHA:'#512d83', NOP:'#c59952', ATL:'#ffca39',
  LAC:'#154388', WAS:'#d52143', BKN:'#fafafa', NJN:'#df2941', NOH:'#f6bb35',
  PHW:'#fbd359', SFW:'#ffc72c', KCK:'#dc2135', SEA:'#ffbd28', CIN:'#184796',
};
const cuts = { ORL:'west', IND:'west', PHO:'fire', MIN:'fire', UTA:'show', CHA:'west', SAC:'west', MEM:'fire', LAC:'west' };
const champions = new Map(CHAMPION_TEAMS.map(t => [t.year,t.abbr]));
const historic = new Set(champions.values());

// 有实录时跟随该季数据。缺少对应年代款的球队用队色版，避免给奇才穿上子弹队球衣。
export function editionKits(p) {
  const stats = editionStatLine(p);
  const team = stats.teams?.[0] || p.edition?.team || p.teams?.[0] || 'NBA';
  const key = aliases[team] || team;
  const season = stats.season || p.edition?.season || p.peak || '';
  const year = season ? Number(season.slice(0,4)) + 1 : 0;
  const number = stats.number ?? (p.id === 'p100-rookie' ? 8 : p.num ?? 0);
  const abbr = ['WSB','BAL'].includes(team) ? 'WAS' : team;
  const club = { abbr,year };
  const champion = champions.get(year) === abbr;
  const primary = TEAM_COLORS[key] || TEAM_COLORS[team] || '#244476';
  const secondary = trims[team] || trims[key] || '#f3c454';
  const useHistory = historic.has(abbr) && !(team === 'WAS' && year >= 1998)
    && !(abbr === 'POR' && year > 1977) && !(abbr === 'DEN' && year < 2019)
    && !(abbr === 'DAL' && year < 2002) && !(abbr === 'TOR' && year < 2016);
  function get(home) {
    if (useHistory) return historicalUniform(club,home);
    const uniform = cuts[key] || (year && year < 1990 ? 'east' : 'wind');
    const kit = playerUniform({ abbr:team, uniform, homeKit:{
      base:home ? '#fffaf0' : primary, trim:home ? primary : secondary,
      num:home ? primary : '#fffaf0', print:'solid',
    } });
    if (home) kit.edge = secondary;
    if (year && year < 1990) kit.length = .46;
    return kit;
  }
  const options = [{ label:'主场', kit:get(true) },{ label:'客场', kit:get(false) }];
  const alt = champion && alternateUniform(club);
  if (alt) options.push({ label:'备用', kit:alt });
  return { team, number, season, options, champion, primary,
    initial:abbr === 'LAL' ? 0 : 1, galleryTeam:historic.has(abbr) ? abbr : '' };
}
