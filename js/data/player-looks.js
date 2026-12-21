// 球员外观：身高/体型/肤色/发型/配件/招牌动作。
// 没有真实身高数据，按位置 + 稳定哈希生成；明星用人工外观覆盖，保证一眼能认。
import { faceIndex, virtualFace } from './virtual-face.js';
import { SKIN_BY_ID } from './player-skin.js';
import { POOL_BY_ID } from './players.js';
import { ALL_BY_ID } from './player-editions.js';
import { hashStr } from '../ui/hash.js';

const STARS = {
  'Michael Jordan': { h: 1.98, build: 0.95, skin: 3, hair: 'bald', accessory: 'none', signature: 'fadeaway' },
  'Kobe Bryant': { h: 1.98, build: 0.92, skin: 3, hair: 'short', accessory: 'none', signature: 'fadeaway' },
  'LeBron James': { h: 2.06, build: 1.08, skin: 3, hair: 'short', accessory: 'headband', signature: 'power' },
  'Stephen Curry': { h: 1.88, build: 0.84, skin: 2, hair: 'short', accessory: 'sleeve', signature: 'quick' },
  'Kevin Durant': { h: 2.08, build: 0.74, skin: 3, hair: 'short', accessory: 'none', signature: 'highRelease' },
  'Victor Wembanyama': { h: 2.24, build: 0.62, skin: 1, hair: 'short', accessory: 'none', signature: 'highRelease' },
  'Shaquille O\'Neal': { h: 2.16, build: 1.28, skin: 5, hair: 'bald', accessory: 'none', signature: 'power' },
  'Kareem Abdul-Jabbar': { h: 2.18, build: 0.86, skin: 4, hair: 'bald', accessory: 'goggles', signature: 'skyhook' },
  'Magic Johnson': { h: 2.06, build: 1.02, skin: 4, hair: 'short', accessory: 'none', signature: 'normal' },
  'Larry Bird': { h: 2.06, build: 0.92, skin: 1, hair: 'short', accessory: 'none', signature: 'highRelease' },
  'Allen Iverson': { h: 1.83, build: 0.72, skin: 3, hair: 'braids', accessory: 'headband', signature: 'quick' },
  'Tim Duncan': { h: 2.11, build: 0.96, skin: 3, hair: 'short', accessory: 'none', signature: 'normal' },
  'Hakeem Olajuwon': { h: 2.13, build: 0.95, skin: 4, hair: 'short', accessory: 'none', signature: 'fadeaway' },
  'Dirk Nowitzki': { h: 2.13, build: 0.9, skin: 1, hair: 'short', accessory: 'none', signature: 'highRelease' },
  'Steve Nash': { h: 1.91, build: 0.75, skin: 0, hair: 'long', accessory: 'none', signature: 'quick' },
  'Dennis Rodman': { h: 2.01, build: 0.9, skin: 3, hair: 'dyed', accessory: 'none', signature: 'normal' },
  'Reggie Miller': { h: 2.01, build: 0.76, skin: 3, hair: 'short', accessory: 'none', signature: 'quick' },
  'Yao Ming': { h: 2.29, build: 1.12, skin: 2, hair: 'short', accessory: 'none', signature: 'highRelease' },
  'Dwyane Wade': { h: 1.93, build: 0.9, skin: 3, hair: 'short', accessory: 'none', signature: 'quick' },
  'Chris Paul': { h: 1.83, build: 0.78, skin: 3, hair: 'short', accessory: 'none', signature: 'quick' },
  'James Harden': { h: 1.96, build: 0.95, skin: 3, hair: 'short', accessory: 'headband', signature: 'quick' },
  'Russell Westbrook': { h: 1.91, build: 0.95, skin: 3, hair: 'short', accessory: 'none', signature: 'power' },
  'Giannis Antetokounmpo': { h: 2.11, build: 1.06, skin: 4, hair: 'short', accessory: 'none', signature: 'power' },
  'Nikola Jokic': { h: 2.11, build: 1.12, skin: 1, hair: 'short', accessory: 'none', signature: 'normal' },
  'Luka Doncic': { h: 2.01, build: 1.0, skin: 1, hair: 'short', accessory: 'none', signature: 'fadeaway' },
  'Kawhi Leonard': { h: 2.01, build: 1.0, skin: 3, hair: 'braids', accessory: 'none', signature: 'fadeaway' },
};

const POS_H = { PG: 1.88, SG: 1.95, SF: 2.01, PF: 2.06, C: 2.11 };

// 外观细节：发型变体 / 发色 / 胡须 / 鞋袜 / 护具。明星手写，其余按稳定哈希分配，
// 目的是让同一个球员在球场小人和最后一球近景里都能一眼认出来。
const SHORT_VARIANT = ['crop', 'fade', 'flat', 'buzz', 'curly'];
const HAIR_COLOR = ['#17110d', '#1f140d', '#2b1a10', '#3a2415', '#17110d', '#4a2f1b'];
const BEARD = ['none', 'none', 'stubble', 'goatee', 'full', 'mustache', 'none'];
const SHOE = ['#f2f0ea', '#16161a', '#d8433a', '#2f6fd0', '#f2f0ea', '#1f1f24'];
const SOCK = ['#f4f4f0', '#f4f4f0', '#17171b'];
const STAR_STYLE = {
  'Michael Jordan': { hair: 'bald', beard: 'mustache', shoe: '#16161a', sock: '#17171b' },
  'Kobe Bryant': { hair: 'crop', beard: 'goatee', shoe: '#16161a' },
  'LeBron James': { hair: 'crop', beard: 'full', brow: 1 },
  'Stephen Curry': { hair: 'fade', beard: 'goatee', wrist: 1 },
  'Kevin Durant': { hair: 'crop', beard: 'stubble', shoe: '#2f6fd0' },
  'Victor Wembanyama': { hair: 'crop', beard: 'none', shoe: '#f2f0ea' },
  'Shaquille O\'Neal': { hair: 'bald', beard: 'goatee', shoe: '#16161a', knee: 1 },
  'Kareem Abdul-Jabbar': { hair: 'bald', beard: 'none', shoe: '#f2f0ea' },
  'Magic Johnson': { hair: 'crop', beard: 'none', brow: 1 },
  'Larry Bird': { hair: 'flat', beard: 'stubble', hairColor: '#b98d4a' },
  'Allen Iverson': { hair: 'braids', beard: 'goatee', wrist: 1 },
  'Tim Duncan': { hair: 'crop', beard: 'goatee' },
  'Hakeem Olajuwon': { hair: 'crop', beard: 'stubble' },
  'Dirk Nowitzki': { hair: 'flat', beard: 'stubble', hairColor: '#a87c3e' },
  'Steve Nash': { hair: 'long', beard: 'none', hairColor: '#3a2415' },
  'Dennis Rodman': { hair: 'dyed', hairColor: '#d45d8e', beard: 'none' },
  'Reggie Miller': { hair: 'fade', beard: 'none' },
  'Yao Ming': { hair: 'crop', beard: 'none', shoe: '#f2f0ea' },
  'Dwyane Wade': { hair: 'crop', beard: 'stubble' },
  'Chris Paul': { hair: 'crop', beard: 'goatee' },
  'James Harden': { hair: 'crop', beard: 'full', brow: 1 },
  'Russell Westbrook': { hair: 'fade', beard: 'goatee', wrist: 1 },
  'Giannis Antetokounmpo': { hair: 'crop', beard: 'goatee', brow: 1 },
  'Nikola Jokic': { hair: 'crop', beard: 'stubble', hairColor: '#3a2415' },
  'Luka Doncic': { hair: 'fade', beard: 'stubble', hairColor: '#3a2415' },
  'Kawhi Leonard': { hair: 'braids', beard: 'full' },
};


// 挑战快照、旧存档只有席位号与中文名。重名或虚构新秀不能套用别人的资料。
const byName = new Map();
for (const p of Object.values(POOL_BY_ID)) byName.set(p.cn, byName.has(p.cn) ? null : p.id);

export function appearanceId(p) {
  const index = faceIndex(p);
  if (index != null) return 'virtual-' + index;
  // 对手/比赛席位的 sourceId 可能是时期版本 id，照样回到本人的基础头像。
  if (p.sourceId) return ALL_BY_ID[p.sourceId]?.personId || p.sourceId;
  if (/^[oc]\d+$/.test(p.id)) {
    // 老挑战只留下名字，找不到历史球员时给同名虚拟球员固定分配一张脸。
    return byName.get(p.cn) || 'virtual-' + (hashStr(p.cn || p.id) % 64);
  }
  // 时期版本卡用同一名球员的头像与外观；旧卡没有 personId 时就是自己。
  return p.personId || p.id;
}

function shotStyle(pos, r = {}, h, build) {
  if (r.phys >= 93 && build >= 1.02) return 'power';
  if ((pos === 'PG' || pos === 'SG') && r.off >= 88) return 'quick';
  if (h >= 2.08 && r.off >= 88) return 'highRelease';
  if (r.clutch >= 96) return 'fadeaway';
  return 'normal';
}

export function lookOf(p) {
  // 场上名单里的球员只带 id 和中文名，英文名 / 年代要回原始资料里查。
  // 不查的话，明星的手写长相（乔丹的光头、罗德曼的彩发、贾巴尔的护目镜）一个都用不上，
  // 而且同一个球员在场上和在穹顶里算出来的哈希不一样，长相会对不上。
  const id = appearanceId(p);
  const src = POOL_BY_ID[id] || null;
  const en = p.en || (src && src.en) || '';
  const star = STARS[en] || null;
  const face = virtualFace(p);
  const n = face?.seed ?? hashStr(id + en);
  const h = star ? star.h : POS_H[p.pos] + ((n % 9) - 4) * 0.012;
  // 注意用无符号右移：n 有可能超过 2^31，带符号右移会得到负数，取模后变成负下标，
  // 发型 / 发色 / 鞋袜就全丢了（一半球员因此长得一模一样）。
  const build = star ? star.build : 0.8 + ((n >>> 4) % 33) / 100;
  const era = Number(String(p.era || (src && src.era) || '1990s').slice(0, 4));
  const hair = star ? star.hair : (
    era <= 1970 ? (n % 3 === 0 ? 'afro' : 'short') :
    era <= 1980 ? (n % 4 === 0 ? 'afro' : 'short') :
    era >= 2010 ? (n % 9 === 0 ? 'braids' : 'short') :
    (n % 7 === 0 ? 'bald' : 'short')
  );
  const accessory = star ? star.accessory : (
    n % 13 === 0 ? 'headband' :
    n % 19 === 0 ? 'sleeve' :
    n % 29 === 0 ? 'goggles' : 'none'
  );
  const ss = star ? (STAR_STYLE[en] || {}) : null;
  const style = {
    jaw: build >= 1.04 ? 'square' : build <= 0.88 ? 'slim' : 'round',
    hair: (ss && ss.hair) || (hair === 'short' ? SHORT_VARIANT[(n >>> 7) % SHORT_VARIANT.length] : hair),
    hairColor: (ss && ss.hairColor) || (hair === 'dyed' ? '#d45d8e' : HAIR_COLOR[(n >>> 11) % HAIR_COLOR.length]),
    beard: ss && ss.beard != null ? ss.beard : BEARD[(n >>> 14) % BEARD.length],
    brow: ss && ss.brow != null ? ss.brow : ((n >>> 17) % 3 === 0 ? 1 : 0),
    shoe: (ss && ss.shoe) || SHOE[(n >>> 19) % SHOE.length],
    sock: (ss && ss.sock) || SOCK[(n >>> 21) % SOCK.length],
    wrist: ss && ss.wrist != null ? ss.wrist : ((n >>> 23) % 4 === 0),
    knee: ss && ss.knee != null ? ss.knee : ((n >>> 25) % 5 === 0),
    sleeveArm: (n >>> 27) % 2,
  };
  if (face) {
    style.hair = face.hair;
    style.hairColor = face.hairColor;
    style.beard = face.beard;
  }
  return {
    h,
    build,
    skin: face?.skin ?? (star ? star.skin : (SKIN_BY_ID[id] ?? n % 6)),
    hair: face?.hair || hair,
    accessory,
    // 对手席位会按球队强度修正攻防，基础姿态仍按同一人的原始资料选取。
    signature: star?.signature ?? shotStyle(p.pos, src?.r || p.r, h, build),
    heightScale: Math.max(0.86, Math.min(1.18, 0.9 + (h - 1.85) * 0.55)),
    widthScale: Math.max(0.85, Math.min(1.18, 0.88 + build * 0.22)),
    style,
  };
}
