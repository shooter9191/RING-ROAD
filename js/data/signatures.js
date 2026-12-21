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

// 第三批（补最强一批：张伯伦/伯德/奥斯卡/欧文/韦斯特/马龙等 18 人；
// 像素演出待 GPT 接手，本批先上数值、触发与横幅/战报文字）
Object.assign(SIGNATURES, {
  p002: { key: 'wilt_hundred', name: '百分先生', line: '张伯伦低位碾进去，百分先生还要加罚' },
  p048: { key: 'bird_talk', name: '大鸟垃圾话', line: '伯德先喷一句垃圾话，再把三分投进' },
  p004: { key: 'oscar_engine', name: '三双引擎', line: '奥斯卡三双引擎轰起来，全队都跟着顺' },
  p026: { key: 'drj_glide', name: '博士滑翔', line: '欧文罚球线起跳，博士滑翔扣篮' },
  p003: { key: 'west_logo', name: 'Logo 先生', line: 'Logo 先生韦斯特，压哨球就是为他准备的' },
  p051: { key: 'mailman_roll', name: '邮差挡拆', line: '邮差挡拆顺下，铁肘开路单手扣' },
  p027: { key: 'moses_putback', name: '二次进攻之王', line: '摩西·马龙连跳补篮，二次进攻之王' },
  p077: { key: 'pippen_lock', name: '蝙蝠侠领防', line: '皮蓬蝙蝠侠领防，长臂一掏就断' },
  p052: { key: 'barkley_coast', name: '飞猪快攻', line: '巴克利抢板自己推，飞猪快攻过半场' },
  p076: { key: 'admiral_block', name: '海军上将', line: '罗宾逊正面大帽，海军上将镇守禁区' },
  p130: { key: 'giannis_euro', name: '希腊怪兽', line: '字母哥欧洲步杀进来，希腊怪兽还要加罚' },
  p053: { key: 'stockton_pnr', name: '挡拆手术刀', line: '斯托克顿击地穿人缝，挡拆手术刀' },
  p106: { key: 'nash_wind', name: '风之子', line: '纳什绕挡拆不减速，风之子单脚抛投' },
  p050: { key: 'isiah_smile', name: '微笑刺客', line: '托马斯低重心变向，微笑刺客杀进内线' },
  p078: { key: 'kidd_outlet', name: '长传快攻', line: '基德四分卫长传，队友直接上篮' },
  p057: { key: 'mchale_fridge', name: '低位冰箱', line: '麦克海尔上下步晃起防守，低位冰箱' },
  p054: { key: 'ewing_mid', name: '大猩猩中投', line: '尤因面框中投，大猩猩落地怒吼' },
  p133: { key: 'cp3_mismatch', name: '小打大', line: '保罗小打大，绕掩护急停中投' },
});

// 第四批（凑满 60 种：格文/威尔金斯/德雷克斯勒/皮尔斯/威斯布鲁克/霍华德/
// 塔图姆/巴特勒/文班亚马/亚历山大/恩比德/戴维斯；像素演出待 GPT 接手，
// 本批先上数值、触发与横幅/战报文字，动画暂走通用动作）
Object.assign(SIGNATURES, {
  p030: { key: 'gervin_roll', name: '冰人手指卷', line: '格文冰人手指卷，球像融化一样滑进篮筐' },
  p056: { key: 'nique_dunk', name: '人类电影精华', line: '威尔金斯大风车扣篮，人类电影精华' },
  p055: { key: 'drexler_glide', name: '滑翔机', line: '德雷克斯勒滑翔机起飞，空中横移拉杆' },
  p108: { key: 'pierce_truth', name: '真理时刻', line: '皮尔斯真理时刻，后撤步跳投摊手' },
  p134: { key: 'westbrook_rush', name: '神龟冲锋', line: '威斯布鲁克神龟冲锋，撞开防守杀进去' },
  p112: { key: 'howard_beast', name: '魔兽降临', line: '霍华德魔兽降临，双手把球扇飞' },
  p140: { key: 'tatum_pullup', name: '獭兔干拔', line: '塔图姆獭兔干拔，高出手点谁也够不着' },
  p141: { key: 'butler_hard', name: '硬汉模式', line: '巴特勒硬汉模式，第四节他来接管' },
  p184: { key: 'wemby_block', name: '外星人封盖', line: '文班亚马外星人封盖，长臂罩住整片天' },
  p138: { key: 'sga_snake', name: '蛇形变向', line: '亚历山大蛇形变向，变向急停造犯规' },
  p137: { key: 'embiid_post', name: '大帝背打', line: '恩比德大帝背打，碾进去转身跳投' },
  p136: { key: 'ad_lob', name: '浓眉空接', line: '戴维斯浓眉空接，高空接球暴扣' },
});
