// 球员外观：身高/体型/肤色/发型/配件/招牌动作。
// 没有真实身高数据，按位置 + 稳定哈希生成；明星用人工外观覆盖，保证一眼能认。
import { SKIN_BY_ID } from './player-skin.js';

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

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) {
    h ^= String(s).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function lookOf(p) {
  const star = STARS[p.en] || null;
  const n = hashStr(p.id + p.en);
  const h = star ? star.h : POS_H[p.pos] + ((n % 9) - 4) * 0.012;
  const build = star ? star.build : 0.8 + ((n >> 4) % 33) / 100;
  const era = Number(String(p.era || '1990s').slice(0, 4));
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
  return {
    h,
    build,
    skin: star ? star.skin : (SKIN_BY_ID[p.id] ?? n % 6),
    hair,
    accessory,
    signature: star ? star.signature : 'normal',
    heightScale: Math.max(0.86, Math.min(1.18, 0.9 + (h - 1.85) * 0.55)),
    widthScale: Math.max(0.85, Math.min(1.18, 0.88 + build * 0.22)),
  };
}
