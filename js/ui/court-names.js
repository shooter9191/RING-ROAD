// 名牌只显示球员姓名；回放的 cn 可能是旧档已经拼好的「姓名（时期）」。
// 只剥离游戏自己生成的时期后缀，不按图片、球队或号码反推姓名。
import { ALL_PLAYERS, playerName } from '../data/player-editions.js';

const editionSuffixes = new Set(ALL_PLAYERS.map(p => playerName(p).slice(p.cn.length)).filter(Boolean));
export function courtNameParts(raw) {
  let name = String(raw || '').trim();
  const split = name.lastIndexOf('（');
  if (split > 0 && editionSuffixes.has(name.slice(split))) name = name.slice(0, split).trimEnd();
  // 英文只取姓氏；“角色球员 3”不是英文名，保留角色身份而非只剩数字。
  const unnamed = /^(角色|挑战)球员\s*(\d+)$/u.exec(name);
  if (unnamed) return { name, full:name, short:unnamed[1] + '球员' + unnamed[2] };
  const english = /\s/.test(name) && !/[·\u3400-\u9fff]/u.test(name);
  const surname = (english ? name.split(/\s+/).at(-1) : name.split('·').at(-1).split('-').at(-1)).trim();
  const cut = (text, n) => text.length <= n ? text : text.slice(0,n-1) + '…';
  return { name, full:english ? cut(surname,10) : name.length<=8 ? name : cut(surname,6),
    short:english ? cut(surname,9) : name.length<=4 ? name : cut(surname,5) };
}
