// 球员招牌特化：数据画像由 stats 驱动（见 engine.js profileOf），
// 这里只登记传奇的招牌技：触发条件在引擎里按 key 判断，数值与解说在此表。
// 原则：改变一个回合，不碾压；每场每人最多 2 次，关键球类 1 次。

export const SIGNATURES = {
  p025: { key: 'skyhook', name: '天勾', line: '天勾出手，弧线高得没人够得着' },
  p062: { key: 'save', name: '平行救球', line: '罗德曼整个人平行飞出去，把球捞了回来' },
  p103: { key: 'oneleg', name: '金鸡独立', line: '金鸡独立后仰，贴得越紧越准' },
  p049: { key: 'dreamshake', name: '梦幻脚步', line: '梦幻脚步晃起防守人，轻松放篮' },
  p127: { key: 'deepthree', name: '超远三分', line: '过半场就扔，库里式超远三分' },
  p105: { key: 'crossover', name: 'Crossover', line: 'Crossover 晃开防守，急停跳投' },
  p074: { key: 'fadeaway', name: '后仰绝杀', line: '乔丹后仰，关键球就是为他准备的' },
  p100: { key: 'fadeaway', name: '后仰绝杀', line: '科比后仰，迎着防守把球投进' },
  p075: { key: 'powerdunk', name: '霸王步', line: '奥尼尔霸王步隔扣，还要加罚' },
  p101: { key: 'bankshot', name: '打板中投', line: '邓肯打板，稳定得像教科书' },
  p082: { key: 'fingerwag', name: '摇手指', line: '穆托姆博摇起手指：别想在我头上得分' },
  p079: { key: 'glove', name: '手套', line: '佩顿的手套黏住了球，直接抢断' },
  p080: { key: 'millertime', name: '米勒时刻', line: '米勒时刻！最后时刻的三分雨' },
};

export const signatureOf = (p) => (p && SIGNATURES[p.personId || p.id]) || null;
