// 把 data/raw/batch-*.json 合并成 js/data/players.js。
// 做四件事：去重、规范化年代、补球衣号、按能力算身价。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const OUT = join(ROOT, 'js', 'data', 'players.js');
const ALT_POS = JSON.parse(readFileSync(join(ROOT, 'data', 'alt-positions.json'), 'utf8'));

// 常见球星的真实号码；不在表里的按名字哈希取一个稳定的号
const NUMBERS = {
  'Michael Jordan': 23, 'Kobe Bryant': 24, 'LeBron James': 23, "Shaquille O'Neal": 34,
  'Tim Duncan': 21, 'Stephen Curry': 30, 'Kevin Durant': 35, 'Magic Johnson': 32,
  'Larry Bird': 33, 'Kareem Abdul-Jabbar': 33, 'Wilt Chamberlain': 13, 'Bill Russell': 6,
  'Hakeem Olajuwon': 34, 'Dennis Rodman': 91, 'Scottie Pippen': 33, 'Oscar Robertson': 14,
  'Jerry West': 44, 'Julius Erving': 6, 'Moses Malone': 2, 'Isiah Thomas': 11,
  'Karl Malone': 32, 'John Stockton': 12, 'Charles Barkley': 34, 'Patrick Ewing': 33,
  'David Robinson': 50, 'Gary Payton': 20, 'Shawn Kemp': 40, 'Reggie Miller': 31,
  'Ray Allen': 34, 'Paul Pierce': 34, 'Kevin Garnett': 21, 'Dirk Nowitzki': 41,
  'Steve Nash': 13, 'Allen Iverson': 3, 'Tracy McGrady': 1, 'Vince Carter': 15,
  'Dwyane Wade': 3, 'Kawhi Leonard': 2, 'Giannis Antetokounmpo': 34, 'Nikola Jokic': 15,
  'Joel Embiid': 21, 'Anthony Davis': 3, 'Damian Lillard': 0, 'James Harden': 13,
  'Russell Westbrook': 0, 'Chris Paul': 3, 'Kyrie Irving': 11, 'Klay Thompson': 11,
  'Draymond Green': 23, 'Luka Doncic': 77, 'Jimmy Butler': 22, 'Jason Kidd': 5,
  'Steve Francis': 3, 'Yao Ming': 11, 'Manu Ginobili': 20, 'Tony Parker': 9,
  'Kyle Lowry': 7, 'Pau Gasol': 16, 'Marc Gasol': 33, 'Ben Wallace': 3,
  'Rasheed Wallace': 30, 'Chauncey Billups': 1, 'Grant Hill': 33, 'Penny Hardaway': 1,
  'Alonzo Mourning': 33, 'Dikembe Mutombo': 55, 'Chris Webber': 4, 'Kevin McHale': 32,
  'Robert Parish': 0, 'James Worthy': 42, 'Dominique Wilkins': 21, 'Clyde Drexler': 22,
  'George Gervin': 44, 'Pete Maravich': 44, 'Bob McAdoo': 11, 'Bill Walton': 32,
  'Wes Unseld': 41, 'Willis Reed': 19, 'Walt Frazier': 10, 'Elgin Baylor': 22,
  'Bob Pettit': 9, 'Elvin Hayes': 11, 'Nate Archibald': 1, 'John Havlicek': 17,
  'Rick Barry': 24, 'Dave Cowens': 18, 'Dave Bing': 21, 'Sam Jones': 24,
  'Kareem Abdul-Jabbar ': 33,
};

function hashNum(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return [0, 1, 2, 3, 5, 7, 10, 11, 12, 13, 15, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 40, 42, 44, 45, 50, 55, 77, 91][h % 30];
}

function eraFromPeak(peak, fallback) {
  const m = /^(\d{4})/.exec(String(peak || ''));
  if (!m) return fallback || '1990s';
  const y = Number(m[1]);
  if (y >= 2020) return '2020s';
  if (y >= 2010) return '2010s';
  if (y >= 2000) return '2000s';
  if (y >= 1990) return '1990s';
  if (y >= 1980) return '1980s';
  if (y >= 1970) return '1970s';
  return '1960s';
}

const ERA_CN = {
  '1960s': '60 年代', '1970s': '70 年代', '1980s': '80 年代', '1990s': '90 年代',
  '2000s': '00 年代', '2010s': '10 年代', '2020s': '20 年代',
};

// 常见球员名的中文音译前缀：用来把「凯文杜兰特」断成「凯文·杜兰特」
const FIRST_NAMES = [
  '迈克尔', '勒布朗', '科比', '沙奎尔', '沙克', '蒂姆', '斯蒂芬', '拉里', '魔术师', '卡里姆',
  '威尔特', '比尔', '哈基姆', '丹尼斯', '斯科蒂', '奥斯卡', '杰里', '朱利叶斯', '摩西', '伊赛亚',
  '卡尔', '约翰', '查尔斯', '帕特里克', '大卫', '加里', '肖恩', '雷吉', '雷', '保罗',
  '凯文', '德克', '史蒂夫', '阿伦', '特雷西', '文斯', '德维恩', '科怀', '扬尼斯', '尼古拉',
  '乔尔', '安东尼', '达米安', '詹姆斯', '拉塞尔', '克里斯', '凯里', '克莱', '德雷蒙德', '卢卡',
  '吉米', '杰森', '沃尔特', '埃尔文', '埃尔金', '鲍勃', '威利斯', '戴夫', '内特', '皮特',
  '乔治', '康尼', '萨姆', '乔', '哈尔', '莫里斯', '特里', '马克', '阿尔文', '罗兰多',
  '布拉德利', '鲁迪', '多诺万', '德文', '特雷', '锡安', '谢伊', '杰伦', '巴姆', '多曼塔斯',
  '安德烈', '拉沙德', '拉希德', '格兰特', '安芬尼', '米奇', '格伦', '拉特里尔', '弗拉德', '阿维达斯',
  '德里克', '丹', '马努', '托尼', '理查德', '吉尔伯特', '昌西', '杰梅因', '埃尔顿', '阿玛雷',
  '卡梅隆', '德怀特', '姚', '阿隆佐', '迪肯贝', '米奇', '佩尼', '安托万', '斯蒂芬', '拉斐特',
  '鲍比', '汤姆', '杰夫', '里基', '柯克', '卢克', '马特', '唐', '唐尼', '约翰',
].sort((a, b) => b.length - a.length);

function splitCnName(cn) {
  if (!cn || cn.includes('·') || cn.length < 4) return cn;
  for (const f of FIRST_NAMES) {
    if (cn.startsWith(f) && cn.length - f.length >= 2 && cn.length - f.length <= 5) {
      return f + '·' + cn.slice(f.length);
    }
  }
  return cn;
}


const files = readdirSync(RAW).filter((f) => /^batch-\d+\.json$/.test(f)).sort();
if (!files.length) { console.error('data/raw 里没有 batch-*.json'); process.exit(1); }

let all = [];
const problems = [];
for (const f of files) {
  let arr;
  try {
    arr = JSON.parse(readFileSync(join(RAW, f), 'utf8'));
  } catch (e) {
    problems.push(`${f} 解析失败: ${e.message}`);
    continue;
  }
  if (!Array.isArray(arr)) { problems.push(`${f} 顶层不是数组`); continue; }
  all.push(...arr.map((p) => ({ ...p, _file: f })));
}

// 去重（英文名优先，其次中文名）
const seen = new Map();
const deduped = [];
for (const p of all) {
  const key = String(p.name_en || p.name_cn || '').trim().toLowerCase();
  if (!key) { problems.push(`无名记录: ${JSON.stringify(p).slice(0, 60)}`); continue; }
  if (seen.has(key)) continue;
  seen.set(key, true);
  deduped.push(p);
}

const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

const players = deduped.map((p, i) => {
  const pos = POS.includes(p.pos) ? p.pos : 'SF';
  const altPos = ALT_POS[p.name_en];
  if (!altPos || !POS.includes(altPos) || altPos === pos) {
    throw new Error(`缺少或非法的第二位置：${p.name_en || p.name_cn}（${pos}）`);
  }
  const peak = p.peak || '2000-01';
  const era = eraFromPeak(peak, p.era);
  const r = {
    off: clamp(Math.round(n(p.ratings?.off, 70)), 40, 99),
    def: clamp(Math.round(n(p.ratings?.def, 70)), 40, 99),
    play: clamp(Math.round(n(p.ratings?.play, 70)), 40, 99),
    reb: clamp(Math.round(n(p.ratings?.reb, 60)), 40, 99),
    phys: clamp(Math.round(n(p.ratings?.phys, 70)), 40, 99),
    clutch: clamp(Math.round(n(p.ratings?.clutch, 70)), 40, 99),
  };
  const stats = {
    ppg: Math.round(n(p.stats?.ppg, 15) * 10) / 10,
    rpg: Math.round(n(p.stats?.rpg, 5) * 10) / 10,
    apg: Math.round(n(p.stats?.apg, 3) * 10) / 10,
    spg: Math.round(n(p.stats?.spg, 1) * 10) / 10,
    bpg: Math.round(n(p.stats?.bpg, 0.5) * 10) / 10,
  };
  return {
    id: 'p' + String(i + 1).padStart(3, '0'),
    cn: splitCnName(p.name_cn || p.name_en),
    en: p.name_en || p.name_cn,
    pos,
    altPos,
    era,
    era_cn: ERA_CN[era],
    teams: Array.isArray(p.teams) ? p.teams.slice(0, 4) : [],
    num: NUMBERS[p.name_en] ?? hashNum(p.name_en || p.name_cn || String(i)),
    peak,
    stats,
    r,
    traits: Array.isArray(p.traits) ? p.traits.slice(0, 2) : [],
    rings: Math.max(0, Math.round(n(p.rings, 0))),
    mvps: Math.max(0, Math.round(n(p.mvps, 0))),
    allstars: Math.max(0, Math.round(n(p.allstars, 0))),
    blurb: String(p.blurb || '').slice(0, 120),
  };
});

// 身价与能力直接复用运行时的算法，避免两处漂移
import { salaryOf, overallOf } from '../js/sim/ratings.js';
for (const p of players) {
  p.salary = salaryOf(p);
  p.overall = Math.round(overallOf(p.r) * 10) / 10;
}

// 位置分布检查
const byPos = {};
for (const p of players) byPos[p.pos] = (byPos[p.pos] || 0) + 1;
const byPair = {};
for (const p of players) {
  const pair = `${p.pos}/${p.altPos}`;
  byPair[pair] = (byPair[pair] || 0) + 1;
}
const byEra = {};
for (const p of players) byEra[p.era] = (byEra[p.era] || 0) + 1;

const lines = players.map((p) => '  ' + JSON.stringify(p) + ',');
const source = `// 由 tools/build-data.mjs 从 data/raw/batch-*.json 生成，不要手改。
// ${players.length} 位历史球员；身价由能力与荣誉算出，与 sim/ratings.js 一致。

export const POOL = [
${lines.join('\n')}
];

export const POOL_BY_ID = Object.fromEntries(POOL.map((p) => [p.id, p]));
`;

writeFileSync(OUT, source, 'utf8');

console.log(`合并 ${files.length} 个批次，原始 ${all.length} 条，去重后 ${players.length} 位`);
console.log('位置分布', byPos);
console.log('双位置组合', byPair);
console.log('年代分布', byEra);
const sals = players.map((p) => p.salary).sort((a, b) => b - a);
console.log('身价 Top10:', players.slice().sort((a, b) => b.salary - a.salary).slice(0, 10).map((p) => `${p.cn} ${p.salary}`).join(' / '));
console.log(`身价 范围 ${sals[sals.length - 1]} - ${sals[0]}，中位 ${sals[Math.floor(sals.length / 2)]}`);
console.log(`四个位置都有人? ${POS.every((x) => byPos[x] > 4) ? '是' : '否'}`);
if (problems.length) console.log('\n问题：\n' + problems.slice(0, 20).join('\n'));
