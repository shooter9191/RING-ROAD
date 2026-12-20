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

// 第二批（凑满 30 个招牌技）
Object.assign(SIGNATURES, {
  p128: { key: 'kd_pullup', name: '无解干拔', line: '杜兰特无解干拔，包夹也罩不住' },
  p132: { key: 'stepback', name: '后撤步', line: '哈登后撤步三分，防守人只能目送' },
  p145: { key: 'kyrie_layup', name: '滞空拉杆', line: '欧文滞空拉杆，空中换手上篮' },
  p104: { key: 'wade_step', name: '迷踪步', line: '韦德迷踪步突破，杀进内线造杀伤' },
  p115: { key: 'eurostep', name: '蛇形突破', line: '吉诺比利蛇形突破，欧洲步过人' },
  p107: { key: 'tmac_streak', name: '干拔连珠', line: '麦迪干拔连珠，手热得发烫' },
  p119: { key: 'carter_dunk', name: '死亡之扣', line: '卡特死亡之扣，全场沸腾' },
  p118: { key: 'yao_spin', name: '上海舞步', line: '姚明上海舞步，低位转身勾手' },
  p139: { key: 'logo_shot', name: 'Logo Shot', line: '利拉德 Logo Shot，超远距离出手' },
  p109: { key: 'ray_three', name: '君子剑', line: '雷·阿伦君子剑，接球三分出手' },
  p131: { key: 'kawhi_lock', name: '死亡缠绕', line: '伦纳德死亡缠绕，核心被锁死了' },
  p099: { key: 'chase_block', name: '追身大帽', line: '詹姆斯追身大帽，把球钉在篮板上' },
  p001: { key: 'russell_wall', name: '指环王', line: '拉塞尔坐镇禁区，第四节谁也别想进来' },
  p114: { key: 'bigben', name: '大本钟', line: '大本钟敲响，禁区是禁飞区' },
  p102: { key: 'kg_roar', name: '狼王怒吼', line: '加内特狼王怒吼，全队气势拉满' },
  p143: { key: 'draymond_cmd', name: '追梦指挥', line: '追梦指挥防守轮转，球被断了' },
  p047: { key: 'magic_pass', name: '不看人传球', line: '魔术师不看人传球，队友轻松得分' },
  p129: { key: 'jokic_hub', name: '约老师', line: '约老师高位策应，传球像手术刀' },
});
