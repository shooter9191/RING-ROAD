// 球员外观：身高/体型/肤色/发型/配件/招牌动作。
// 没有真实身高数据，按位置 + 稳定哈希生成；明星用人工外观覆盖，保证一眼能认。
import { faceIndex, virtualFace } from './virtual-face.js';
import { SKIN_BY_ID } from './player-skin.js';
import { POOL_BY_ID } from './players.js';
import { ALL_BY_ID, editionStatLine } from './player-editions.js';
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

// 仅供球场造型。按本人而非时期卡或阵容槽位取值，保留动作系统原有的 build 和 heightScale。
const POS_BULK = { PG: -.55, SG: -.32, SF: -.04, PF: .26, C: .44 };
// 额外臂长，单位与球场骨架一致。只调外观，不参与封盖判定。
const EXTRA_REACH = {
  p002: 1.3, p025: 1, p049: .9, p075: 1, p076: 1, p077: 1.5, p102: 1.2,
  p112: 1.2, p128: 1.7, p130: 1.4, p131: 2, p136: 1.6, p146: 1.8, p184: 2.2, p188: 1.4,
};
// 体格（-1 纤细到 1 厚重）、肩背肌肉、可选的画面身高倍率。均为美术取值。
const COURT_FRAMES = {
  p002: [.62, .85, 1.09], // 张伯伦
  p012: [.86, .36, .97], // 昂塞尔德
  p025: [-.34, .24], // 贾巴尔
  p027: [.60, .50, 1.03], // 摩西·马龙
  p047: [.04, .36], // 魔术师
  p049: [.18, .62], // 奥拉朱旺
  p051: [.68, .92, 1.02], // 卡尔·马龙
  p052: [.84, .52, .96], // 巴克利
  p062: [-.02, .68], // 罗德曼
  p070: [.70, .30, 1.13], // 伊顿
  p074: [-.10, .64], // 乔丹
  p075: [1, .70], // 奥尼尔
  p076: [.27, 1, 1.08], // 大卫·罗宾逊
  p080: [-.84, .14], // 米勒
  p086: [.35, .74, 1.03], // 坎普
  p099: [.56, .94], // 詹姆斯
  p100: [-.22, .46], // 科比
  p102: [-.22, .55, 1.06], // 加内特
  p104: [.06, .68], // 韦德
  p105: [-.92, .18], // 艾弗森
  p107: [-.30, .42, 1], // 麦克格雷迪
  p112: [.44, 1, 1.04], // 霍华德
  p114: [.48, 1, .99], // 本·华莱士
  p118: [.56, .22], // 姚明
  p127: [-.64, .18], // 库里
  p128: [-.78, .26], // 杜兰特
  p129: [.80, .12], // 约基奇
  p130: [.24, 1], // 字母哥
  p131: [.19, .88], // 伦纳德
  p132: [.28, .42], // 哈登
  p133: [-.34, .34], // 保罗
  p134: [-.08, .78], // 威斯布鲁克
  p135: [.31, .16], // 东契奇
  p137: [.78, .60, 1.07], // 恩比德
  p146: [-.18, .38, 1.08], // 戈贝尔
  p156: [.96, .82, .98], // 锡安
  p177: [-.40, .22, 1.10], // 波尔津吉斯
  p184: [-.96, .22], // 文班亚马
  p188: [-.91, .15, 1.08], // 霍姆格伦
};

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


// 美术取值。先取本人的穿戴习惯，再叠加时期差异。肩臂倍率只改变轮廓，不移动关节。
const COURT_WEAR = {
  p002: { sockHeight:16, wrist:'both', shoulder:1.16 },
  p025: { sockHeight:16, wrist:'L', knee:false, shoeCut:'high' },
  p027: { sockHeight:15, knee:'R', wrist:'L', shoeCut:'high', sock:'#fff9ed' },
  p047: { sockHeight:15, knee:'both', shoeCut:'high' },
  p051: { shoulder:1.22, elbow:'L', shoeCut:'high' },
  p062: { knee:'both', wrist:'R', sockHeight:8 },
  p074: { elbow:'R', knee:'L', wrist:false, shoeCut:'high', sockHeight:13, sock:'#fff9ed' },
  p075: { shoeCut:'high', shoulder:1.17, knee:'R', sockHeight:11, sock:'#fff9ed', wrist:false },
  p076: { shoulder:1.21, sockHeight:13, shoeCut:'high' },
  p099: { sockHeight:12, wrist:'L', knee:false, shoeCut:'high', shoe:'#f4f2e9' },
  p100: { sockHeight:9, shoeCut:'mid', wrist:'R', knee:false },
  p105: { sleeveArm:'L', sleeve:'#f6f5fa', wrist:'R', knee:false, sockHeight:7, shoeCut:'mid' },
  p107: { sleeveArm:'R', sleeve:'#232432', sockHeight:9 },
  p112: { shoulder:1.24, wrist:'both', shoeCut:'high' },
  p114: { shoulder:1.19, wrist:'both', knee:'both' },
  p118: { sockHeight:10, shoeCut:'high', knee:false },
  p127: { sleeveArm:'R', wrist:'L', sockHeight:12, shoeCut:'mid' },
  p128: { shoulder:.9, shoeCut:'low', sockHeight:9, knee:'L' },
  p130: { shoulder:1.13, knee:'both', shoeCut:'low' },
  p132: { sleeveArm:'L', sleeve:'#db2438', tights:true, wrist:false, shoeCut:'low', sockHeight:7 },
  p184: { shoulder:.9, sockHeight:11, shoeCut:'low', knee:'R' },
};
const EDITION_WEAR = {
  'p074-bulls96': { sock:'#17171b', sockHeight:11, shoeCut:'mid', shoulder:1.1 },
  'p074-veteran': { knee:'both', sockHeight:9, shoe:'#eeeae2', shoulder:1.06 },
  'p075-magic95': { shoulder:.91, knee:false, shoe:'#f2f0ea', sockHeight:13 },
  'p075-veteran': { knee:'both', sock:'#17171b', wrist:'L', shoeCut:'mid' },
  'p099-heat13': { shoulder:1.16, sleeveArm:'L', sleeve:'#17171b', sock:'#17171b', sockHeight:11 },
  'p099-lakers20': { sleeveArm:'L', sleeve:'#f6f5fa', tights:true, sockHeight:8, shoeCut:'mid' },
  'p100-rookie': { shoeCut:'high', sockHeight:12, sock:'#fff9ed', wrist:false },
  'p100-lakers09': { shoeCut:'low', sockHeight:10, elbow:'R', shoe:'#f4bd38' },
  'p105-rookie': { sleeve:null, wrist:'both', shoeCut:'high', sockHeight:11 },
  'p105-veteran': { sleeve:'#232432', wrist:false, sockHeight:10 },
  'p114-veteran': { sockHeight:12, wrist:'R', shoe:'#17171b' },
  'p127-rookie': { sockHeight:8, shoeCut:'low', wrist:false },
  'p127-warriors22': { sockHeight:13, shoeCut:'low', knee:'R' },
  'p128-warriors17': { tights:true, shoe:'#f4f4ef', sockHeight:7 },
  'p132-rookie': { tights:false, sleeve:null, sockHeight:10, shoeCut:'mid' },
  'p132-veteran': { sleeve:'#232432', sockHeight:11, shoe:'#f6f5fa' },
};

// 挑战快照、旧存档只有席位号与中文名。重名或虚构新秀不能套用别人的资料。
const byName = new Map();
for (const p of Object.values(POOL_BY_ID)) byName.set(p.cn, byName.has(p.cn) ? null : p.id);

export function appearanceId(p) {
  const index = faceIndex(p);
  if (index != null) return 'virtual-' + index;
  // 对手/比赛席位的 sourceId 可能是时期版本 id，照样回到本人的基础头像。
  if (p.sourceId) return ALL_BY_ID[p.sourceId]?.personId || p.sourceId;
  if (POOL_BY_ID[p.personId]) return p.personId;
  if (/^[oc]\d+$/.test(p.id)) {
    // 老挑战只留下名字，找不到历史球员时给同名虚拟球员固定分配一张脸。
    return byName.get(p.cn) || 'virtual-' + (hashStr(p.cn || p.id) % 64);
  }
  // 精简名单可能只保留时期卡编号。
  return ALL_BY_ID[p.id]?.personId || p.personId || p.id;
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
  const pos = src?.pos || p.pos;
  const h = star ? star.h : (POS_H[p.pos] ?? POS_H[pos] ?? POS_H.SF) + ((n % 9) - 4) * 0.012;
  // 注意用无符号右移：n 有可能超过 2^31，带符号右移会得到负数，取模后变成负下标，
  // 发型 / 发色 / 鞋袜就全丢了（一半球员因此长得一模一样）。
  const build = star ? star.build : 0.8 + ((n >>> 4) % 33) / 100;
  const [bulk, muscle, height] = COURT_FRAMES[id] ?? [
    (POS_BULK[pos] ?? 0) + (build - .96) * 1.8, ((n >>> 12) % 6) / 10,
  ];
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
  const card = src && (ALL_BY_ID[p.sourceId || p.id] || ALL_BY_ID[id]);
  const season = card && (card.edition.season || editionStatLine(card).season || src.peak);
  const year = season ? Number(season.slice(0,4)) : src ? era : 2020;
  const classic = year < 1990;
  const phase = card?.edition.kind;
  const side = (n >>> 27) % 2 ? 'R' : 'L';
  const style = {
    jaw: build >= 1.04 ? 'square' : build <= 0.88 ? 'slim' : 'round',
    hair: (ss && ss.hair) || (hair === 'short' ? SHORT_VARIANT[(n >>> 7) % SHORT_VARIANT.length] : hair),
    hairColor: (ss && ss.hairColor) || (hair === 'dyed' ? '#d45d8e' : HAIR_COLOR[(n >>> 11) % HAIR_COLOR.length]),
    beard: ss && ss.beard != null ? ss.beard : BEARD[(n >>> 14) % BEARD.length],
    brow: ss && ss.brow != null ? ss.brow : ((n >>> 17) % 3 === 0 ? 1 : 0),
    shoe: (ss && ss.shoe) || SHOE[(n >>> 19) % SHOE.length],
    sock: ss?.sock || (classic ? SOCK[0] : SOCK[(n >>> 21) % SOCK.length]),
    sockHeight: (classic ? 14 : year < 2008 ? 8 : 10) + (n >>> 16) % 3,
    classic,
    shoeCut: classic || (year < 2000 && pos !== 'PG') ? 'high' : year >= 2008 && pos !== 'C' ? 'low' : 'mid',
    wrist: (ss?.wrist ?? ((n >>> 23) % 4 === 0)) ? side : false,
    knee: (ss?.knee ?? ((n >>> 25) % 5 === 0)) ? side : false,
    sleeveArm: side,
    shoulder: 1,
    ...COURT_WEAR[id],
    ...EDITION_WEAR[card?.id],
  };
  if (phase === 'rookie') style.shoulder *= .9;
  if (phase === 'veteran' && !EDITION_WEAR[card.id]) style.sockHeight = Math.max(7,style.sockHeight-2);
  if (face) {
    style.hair = face.hair;
    style.hairColor = face.hairColor;
    style.beard = face.beard;
  }
  return {
    h,
    build,
    frame: { bulk, muscle, height, reach: EXTRA_REACH[id] ?? 0 },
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
