// 本版采用的生涯参考值，按本人编号匹配，不随时期卡或对手席位变化。
const career = {
  p127: 0.908, p106: 0.904, p008: 0.893, p045: 0.892, // 库里、纳什、巴里、墨菲
  p048: 0.886, p103: 0.879, p138: 0.868, p132: 0.860, // 伯德、诺维茨基、亚历山大、哈登
  p074: 0.835, p100: 0.837, p118: 0.832, p137: 0.825, // 乔丹、科比、姚明、恩比德
  p099: 0.736, p130: 0.703, p062: 0.584, p112: 0.567, // 詹姆斯、字母哥、罗德曼、霍华德
  p075: 0.527, p002: 0.511, p114: 0.414, // 奥尼尔、张伯伦、本·华莱士
};
const base = { PG: 0.80, SG: 0.79, SF: 0.76, PF: 0.72, C: 0.68 };

export function ftRateOf(player) {
  const rate = career[player.personId || player.sourceId || player.id];
  if (typeof rate === 'number') return rate;
  const { off = 80, clutch = 80 } = player.r || {};
  const estimate = (base[player.pos] ?? base.SF) + (off - 80) * 0.002 + (clutch - 80) * 0.001;
  return Math.max(0.45, Math.min(0.92, estimate));
}
