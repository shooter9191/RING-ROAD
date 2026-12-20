// 联盟：15 支历史豪强 + 你。全部用「年份 + 队名」的传奇形态出场，
// 这样对手本身就是一段记忆，而不是一串抽象数值。
//
// off/def 是 1-100 的球队评分，与玩家球队同一标尺（见 sim/ratings.js）。

export const LEGEND_TEAMS = [  {
    id: 'chi96', name: '96 公牛', abbr: 'CHI', color: '#ce1141', color2: '#0b0b0b',
    off: 92, def: 94, pace: 96, style: '磨', star: 'Michael Jordan',
    assets: ['Dennis Rodman', 'Scottie Pippen', 'Toni Kukoc'],
    blurb: '72 胜。所有关键球都归同一个人。',
  },
  {
    id: 'gsw17', name: '17 勇士', abbr: 'GSW', color: '#ffc72c', color2: '#1d428a',
    off: 96, def: 88, pace: 104, style: '投', star: 'Stephen Curry',
    assets: ['Klay Thompson', 'Draymond Green', 'Andre Iguodala'],
    blurb: '四星连珠，全联盟都在追他们的三分线。',
  },
  {
    id: 'lal87', name: '87 湖人', abbr: 'LAL', color: '#fdb927', color2: '#552583',
    off: 92, def: 87, pace: 101, style: '快', star: 'Magic Johnson',
    assets: ['James Worthy', 'Kareem Abdul-Jabbar', 'Byron Scott'],
    blurb: '表演时刻。快攻一起，全场起立。',
  },
  {
    id: 'bos86', name: '86 凯尔特人', abbr: 'BOS', color: '#007a33', color2: '#ffffff',
    off: 90, def: 90, pace: 95, style: '传', star: 'Larry Bird',
    assets: ['Kevin McHale', 'Robert Parish', 'Dennis Johnson'],
    blurb: '史上最会传球的前场三人组。',
  },
  {
    id: 'lal01', name: '01 湖人', abbr: 'LAL', color: '#552583', color2: '#fdb927',
    off: 92, def: 91, pace: 93, style: '单', star: "Shaquille O'Neal",
    assets: ['Kobe Bryant', 'Derek Fisher', 'Rick Fox'],
    blurb: '禁区里站着一个无解的人。',
  },
  {
    id: 'sas14', name: '14 马刺', abbr: 'SAS', color: '#c4ced4', color2: '#000000',
    off: 91, def: 92, pace: 94, style: '传', star: 'Tim Duncan',
    assets: ['Kawhi Leonard', 'Tony Parker', 'Manu Ginobili'],
    blurb: '体系机器。每一次传导都有理由。',
  },
  {
    id: 'mia13', name: '13 热火', abbr: 'MIA', color: '#98002e', color2: '#f9a01b',
    off: 93, def: 89, pace: 97, style: '单', star: 'LeBron James',
    assets: ['Dwyane Wade', 'Chris Bosh', 'Ray Allen'],
    blurb: '两连冠，全联盟都在等他们犯错。',
  },
  {
    id: 'bos08', name: '08 凯尔特人', abbr: 'BOS', color: '#007a33', color2: '#ba9653',
    off: 88, def: 94, pace: 92, style: '磨', star: 'Kevin Garnett',
    assets: ['Paul Pierce', 'Ray Allen', 'Rajon Rondo'],
    blurb: '防守冠军。想得分先问问他们的轮转。',
  },
  {
    id: 'det04', name: '04 活塞', abbr: 'DET', color: '#c8102e', color2: '#1d42ba',
    off: 84, def: 96, pace: 90, style: '磨', star: 'Ben Wallace',
    assets: ['Chauncey Billups', 'Rasheed Wallace', 'Richard Hamilton'],
    blurb: '没有超级巨星，但没人愿意碰上他们。',
  },
  {
    id: 'hou94', name: '94 火箭', abbr: 'HOU', color: '#ce1141', color2: '#c4ced4',
    off: 90, def: 92, pace: 92, style: '单', star: 'Hakeem Olajuwon',
    assets: ['Clyde Drexler', 'Vernon Maxwell', 'Robert Horry'],
    blurb: '一个人镇守禁区，也一个人终结进攻。',
  },
  {
    id: 'phi83', name: '83 76人', abbr: 'PHI', color: '#006bb6', color2: '#ed174c',
    off: 91, def: 88, pace: 98, style: '快', star: "Moses Malone",
    assets: ["Julius Erving", 'Maurice Cheeks', 'Andrew Toney'],
    blurb: '篮下全是他们的，篮板抢完就跑。',
  },
  {
    id: 'phx05', name: '05 太阳', abbr: 'PHX', color: '#e56020', color2: '#1d1160',
    off: 95, def: 80, pace: 108, style: '快', star: 'Steve Nash',
    assets: ["Amar'e Stoudemire", 'Shawn Marion', 'Joe Johnson'],
    blurb: '七秒进攻。防守是什么，能吃吗。',
  },
  {
    id: 'mil21', name: '21 雄鹿', abbr: 'MIL', color: '#00471b', color2: '#eee1c6',
    off: 90, def: 91, pace: 96, style: '单', star: 'Giannis Antetokounmpo',
    assets: ['Khris Middleton', 'Jrue Holiday', 'Brook Lopez'],
    blurb: '一个人把禁区变成收费站。',
  },
  {
    id: 'okc12', name: '12 雷霆', abbr: 'OKC', color: '#007ac1', color2: '#ef3b24',
    off: 92, def: 87, pace: 99, style: '单', star: 'Kevin Durant',
    assets: ['Russell Westbrook', 'James Harden', 'Serge Ibaka'],
    blurb: '三个年轻人，一个还没打完的故事。',
  },
  {
    id: 'tor19', name: '19 猛龙', abbr: 'TOR', color: '#ce1141', color2: '#000000',
    off: 88, def: 93, pace: 94, style: '磨', star: 'Kawhi Leonard',
    assets: ['Kyle Lowry', 'Pascal Siakam', 'Fred VanVleet'],
    blurb: '一年租借，一座奖杯。',
  },
];

// 玩家可选的建队城市与队名
export const CITIES = [
  { id: 'sea', name: '西雅图', en: 'SEATTLE' },
  { id: 'lv', name: '拉斯维加斯', en: 'LAS VEGAS' },
  { id: 'sd', name: '圣迭戈', en: 'SAN DIEGO' },
  { id: 'kc', name: '堪萨斯城', en: 'KANSAS CITY' },
  { id: 'nsh', name: '纳什维尔', en: 'NASHVILLE' },
  { id: 'pit', name: '匹兹堡', en: 'PITTSBURGH' },
  { id: 'buf', name: '水牛城', en: 'BUFFALO' },
  { id: 'stl', name: '圣路易斯', en: 'ST. LOUIS' },
];

export const NICKNAMES = [
  { id: 'mammoth', name: '猛犸', en: 'MAMMOTHS', abbr: 'MAM' },
  { id: 'bolt', name: '闪电', en: 'BOLTS', abbr: 'BLT' },
  { id: 'tide', name: '巨浪', en: 'TIDE', abbr: 'TID' },
  { id: 'forge', name: '熔炉', en: 'FORGE', abbr: 'FRG' },
  { id: 'sentinel', name: '哨兵', en: 'SENTINELS', abbr: 'SNT' },
  { id: 'raider', name: '掠夺者', en: 'RAIDERS', abbr: 'RDR' },
  { id: 'owl', name: '夜枭', en: 'OWLS', abbr: 'OWL' },
  { id: 'bull', name: '斗牛犬', en: 'BULLDOGS', abbr: 'BDG' },
];

export const PALETTES = [
  { id: 'purple-gold', name: '紫金', primary: '#6f2da8', secondary: '#ffc72c' },
  { id: 'crimson', name: '绯红', primary: '#c8102e', secondary: '#1a1a1a' },
  { id: 'ocean', name: '深海', primary: '#0b5aa8', secondary: '#f2b23c' },
  { id: 'teal', name: '青绿', primary: '#00a3a1', secondary: '#101820' },
  { id: 'black-gold', name: '黑金', primary: '#1a1a1a', secondary: '#d4af37' },
  { id: 'wine', name: '酒红', primary: '#7a1f3d', secondary: '#e8d3a2' },
  { id: 'forest', name: '森林', primary: '#1d5c3a', secondary: '#cfd8c7' },
  { id: 'neon', name: '霓虹', primary: '#e0367a', secondary: '#2a1b3d' },
  { id: 'gold-violet', name: '金紫', primary: '#ffbd28', secondary: '#552583' },
  { id: 'gold-blue', name: '金蓝', primary: '#ffcb31', secondary: '#164797' },
];
// 每支传奇队的首发/轮换名单（用于对手的数据统计，让「乔丹 34 分」这种行真的出现）
const FIVES = {
  chi96: ['Michael Jordan','Scottie Pippen','Dennis Rodman','Toni Kukoc','Ron Harper','Luc Longley','Steve Kerr','Bill Wennington'],
  gsw17: ['Stephen Curry','Kevin Durant','Klay Thompson','Draymond Green','Andre Iguodala','Shaun Livingston','Zaza Pachulia','David West'],
  lal87: ['Magic Johnson','Kareem Abdul-Jabbar','James Worthy','Byron Scott','Michael Cooper','A.C. Green','Mychal Thompson','Kurt Rambis'],
  bos86: ['Larry Bird','Kevin McHale','Robert Parish','Dennis Johnson','Danny Ainge','Bill Walton','Scott Wedman','Jerry Sichting'],
  lal01: ["Shaquille O'Neal",'Kobe Bryant','Derek Fisher','Rick Fox','Robert Horry','Horace Grant','Brian Shaw','Tyronn Lue'],
  sas14: ['Tim Duncan','Kawhi Leonard','Tony Parker','Manu Ginobili','Danny Green','Boris Diaw','Tiago Splitter','Patty Mills'],
  mia13: ['LeBron James','Dwyane Wade','Chris Bosh','Ray Allen','Mario Chalmers','Shane Battier','Udonis Haslem','Chris Andersen'],
  bos08: ['Kevin Garnett','Paul Pierce','Ray Allen','Rajon Rondo','Kendrick Perkins','James Posey','Eddie House','Tony Allen'],
  det04: ['Chauncey Billups','Richard Hamilton','Rasheed Wallace','Ben Wallace','Tayshaun Prince','Corliss Williamson','Mike James','Elden Campbell'],
  hou94: ['Hakeem Olajuwon','Vernon Maxwell','Otis Thorpe','Kenny Smith','Mario Elie','Robert Horry','Sam Cassell','Carl Herrera'],
  phi83: ['Moses Malone','Julius Erving','Maurice Cheeks','Andrew Toney','Bobby Jones','Marc Iavaroni','Clint Richardson','Franklin Edwards'],
  phx05: ['Steve Nash',"Amar'e Stoudemire",'Shawn Marion','Joe Johnson','Quentin Richardson','Leandro Barbosa','Jim Jackson','Steven Hunter'],
  mil21: ['Giannis Antetokounmpo','Khris Middleton','Jrue Holiday','Brook Lopez','Bobby Portis','Pat Connaughton','Donte DiVincenzo','P.J. Tucker'],
  okc12: ['Kevin Durant','Russell Westbrook','James Harden','Serge Ibaka','Thabo Sefolosha','Kendrick Perkins','Nick Collison','Derek Fisher'],
  tor19: ['Kawhi Leonard','Kyle Lowry','Pascal Siakam','Marc Gasol','Danny Green','Fred VanVleet','Serge Ibaka','Norman Powell'],
};
for (const t of LEGEND_TEAMS) t.five = FIVES[t.id] || [];

// 标称评级校准：这些传奇队八人名单里通常只有一两个真人在池子里，其余得按位置补，
// 所以场上首发的真实攻防一直比标称值低 6 分左右（实测 90.5 → 84.7）。
// 之前场上按真实值打、榜上按标称值排，等于「你打的和榜上的不是同一支队」。
// 这里把标称值压到真实水平：难度不变，但数字不再骗人。
for (const t of LEGEND_TEAMS) {
  t.off = Math.max(60, Math.round(t.off - 6));
  t.def = Math.max(60, Math.round(t.def - 6));
}
