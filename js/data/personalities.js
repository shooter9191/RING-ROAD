// 球员性格：按球员身份稳定生成，不存档也能复现。
// 只做两件事：给球员档案一句人味，给球队默契加一点「合不合拍」。
import { hashStr } from '../ui/hash.js';

export const PERSONALITIES = [
  { id: 'leader', name: '铁血领袖', glyph: '♛', desc: '话不多，但更衣室里都听他的。' },
  { id: 'killer', name: '冷血杀手', glyph: '♠', desc: '最后五秒，他眼里只有篮筐。' },
  { id: 'calm', name: '定海神针', glyph: '◆', desc: '比分再紧，呼吸也不会乱。' },
  { id: 'joker', name: '开心果', glyph: '☺', desc: '训练馆里先笑的那个人。' },
  { id: 'hothead', name: '火药桶', glyph: '✹', desc: '一点就着，也可能一节烧穿对面。' },
  { id: 'loner', name: '独行侠', glyph: '☾', desc: '自己的节奏，自己的世界。' },
  { id: 'professor', name: '学院派', glyph: '▣', desc: '每个回合都像提前写好了答案。' },
  { id: 'enforcer', name: '硬汉', glyph: '⚔', desc: '禁区里的事，用身体说话。' },
];

export const PERSONALITY_BY_ID = Object.fromEntries(PERSONALITIES.map((p) => [p.id, p]));

/** 同一名球员永远得到同一种性格；新秀/自由球员只要有 id/名字也能有。 */
export function personalityOf(p) {
  if (!p) return PERSONALITIES[0];
  const role = p.pos || '';
  // 同一名球员的不同时期版本共用基础卡 id 与人物年代，性格不会跟着换队/换年代变。
  const n = hashStr(`${p.personId || p.id || p.cn || ''}|${p.en || p.name || ''}|${p.personEra || p.era || ''}|${role}`);
  return PERSONALITIES[n % PERSONALITIES.length];
}

/** 两个性格合不合拍：返回 -0.45 ~ +0.4 的默契修正与一句解释。 */
export function personalityPair(a, b) {
  if (!a || !b) return { v: 0 };
  if (a.id === b.id) {
    if (a.id === 'leader') return { v: -0.25, text: '两个铁血领袖都要说了算' };
    if (a.id === 'hothead') return { v: -0.45, text: '两个火药桶放一起，替补席都坐不住' };
    if (a.id === 'joker') return { v: 0.25, text: '两个开心果把更衣室气氛拉满' };
    if (a.id === 'loner') return { v: -0.35, text: '两个独行侠各打各的' };
    return { v: 0 };
  }
  const pair = new Set([a.id, b.id]);
  if (pair.has('leader') && pair.has('hothead')) return { v: 0.35, text: '铁血领袖压得住火药桶' };
  if (pair.has('leader') && pair.has('calm')) return { v: 0.3, text: '领袖与定海神针，一个喊一个稳' };
  if (pair.has('killer') && pair.has('calm')) return { v: 0.3, text: '冷血杀手配定海神针，大心脏组合' };
  if (pair.has('joker') && pair.has('loner')) return { v: -0.25, text: '开心果的热闹，独行侠不太接得住' };
  if (pair.has('joker') && pair.has('hothead')) return { v: -0.25, text: '火药桶听不得玩笑' };
  if (pair.has('killer') && pair.has('professor')) return { v: 0.2, text: '学院派把球送到杀手最舒服的位置' };
  if (pair.has('enforcer') && pair.has('killer')) return { v: 0.2, text: '硬汉负责开路，杀手负责收尾' };
  return { v: 0 };
}
