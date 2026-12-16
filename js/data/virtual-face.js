import { hashStr } from '../ui/hash.js';

// 每张 4×4 原画的发型、胡须与肤色。索引写入存档后不重排。
const rows = [
  ['buzz',   '4545', 'gfng'],
  ['braids', '4454', 'ggfn'],
  ['afro',   '4445', 'fgnf'],
  ['flat',   '4544', 'gfgs'],
  ['curly',  '0001', 'ngns'],
  ['curly',  '1111', 'sfgf'],
  ['buzz',   '1011', 'gnfg'],
  ['curly',  '0101', 'ngsf'],
  ['crop',   '1212', 'nnnn'],
  ['curly',  '2222', 'gfgg'],
  ['curly',  '3031', 'gsff'],
  ['bald',   '5445', 'ffgf'],
  ['braids', '4435', 'gggf'],
  ['fade',   '4545', 'ffff'],
  ['bald',   '5444', 'fgfg'],
  ['afro',   '4534', 'gfgs'],
];
const count = rows.length * 4;

// 与人像索引一一对应。每格 40×40，左上留 2 像素，格式同 FACE_ATLAS。
const widths = [
  31,32,31,30,36,30,36,34,36,36,36,36,29,30,31,32,
  33,35,34,31,36,34,34,34,30,30,30,30,36,35,36,35,
  36,32,36,32,33,33,36,33,36,36,36,36,35,33,32,34,
  36,36,36,36,31,31,32,31,31,31,32,30,34,36,36,36,
];
const tones = ['#edaa7c','#da926a','#cf8055','#b4653f','#b06039','#94482d'];
export const VIRTUAL_ATLAS = Object.fromEntries(widths.map((w, i) => {
  const skin = tones[rows[i >> 2][1][i % 4]];
  const top = Math.round(18 * 36 / w * 0.51 * 10) / 10;
  return ['virtual-' + i, ['virtual-64', i % 8 * 40 + 2, (i >> 3) * 40 + 2, w, 36, skin, top]];
}));
const haircuts = { 16:'fade', 19:'fade', 24:'fade', 32:'curly', 33:'buzz', 34:'long', 37:'crop', 39:'braids', 40:'afro', 57:'buzz', 59:'buzz', 61:'braids', 62:'curly' };
const beards = { g:'goatee', f:'full', n:'none', s:'stubble' };

export function faceIndex(p) {
  if (Number.isInteger(p?.faceId) && p.faceId >= 0 && p.faceId < count) return p.faceId;
  // 旧档没有外观字段，用比赛名单里也有的字段兜底。
  const id = p?.sourceId || p?.id;
  return /^(rk|fa|wo)\d+-\d+$/.test(id) ? hashStr(id + p.cn) % count : null;
}

export function virtualFace(p) {
  const i = faceIndex(p);
  if (i == null) return null;
  const [hair, skins, facial] = rows[i >> 2];
  const seed = hashStr(p.cn + ':' + i);
  return {
    src: 'assets/virtual/' + i + '.webp', seed,
    skin: Number(skins[i % 4]), hair: haircuts[i] || hair, beard: beards[facial[i % 4]],
    hairColor: [16,17,18,41,46,62].includes(i) ? '#c69454' : i >= 16 && i < 32 ? '#452b1b' : '#15121a',
  };
}

// 不取比赛或选秀的随机数。优先避开队友和同届候选人，其次避开退役球衣。
export function assignFaces(run, players, extra = []) {
  const taken = new Set([...(run?.roster || []), ...extra].map(faceIndex));
  const retired = new Set((run?.retiredJerseys || []).map(faceIndex));
  for (const p of players) {
    const n = hashStr(run?.seed + ':' + p.id + ':' + p.cn);
    const stride = ((n >>> 8) % count) | 1;
    let fallback;
    for (let k = 0; k < count; k++) {
      const i = (n + k * stride) % count;
      if (taken.has(i)) continue;
      fallback ??= i;
      if (!retired.has(i)) { fallback = i; break; }
    }
    p.faceId = fallback ?? n % count;
    taken.add(p.faceId);
  }
}
