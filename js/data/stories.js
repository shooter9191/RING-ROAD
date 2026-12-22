// 赛季支线的台词和奖励。资格、实际到账数和防重领凭据由 season-stories 判定。
export const STORIES = [
  {
    id: 'owner', tag: '老板', title: '老板来了训练馆',
    body: ({ hurt }) => `老板看了伤情单：${hurt.cn}还要休息 ${hurt.injury} 场。“补阵容还是借我的医疗组？你开口。”`,
    options: [
      { label: '要本季预算', cap: 3 },
      { label: '借医疗组', heal: 2 },
    ],
  },
  {
    id: 'media', tag: '媒体', title: '输了球，记者还没走',
    body: ({ last }) => `采访区的屏幕还停在 ${last.us} 比 ${last.them}。记者问：“下一堂训练课准备练什么？”`,
    options: [
      { label: '练防守轮转', train: 'def' },
      { label: '合练一堂', train: 'chem' },
    ],
  },
  {
    id: 'locker', tag: '更衣室', title: '更衣室的灯还亮着',
    body: ({ last }) => `上一场 ${last.us} 比 ${last.them} 输了。队长留下来等你：把大家叫回来聊聊，还是先让身体缓一缓？`,
    options: [
      { label: '围成一圈聊聊', train: 'chem' },
      { label: '复盘防守轮转', train: 'def' },
      { label: '给伤员安排康复', heal: 1 },
    ],
  },
  {
    id: 'rookie', tag: '新秀', title: '最后一盏训练灯',
    body: ({ rookie }) => `散场后，${rookie.cn}还没收拾球鞋。这是他的新秀赛季：明早安排全队陪他练什么？`,
    options: [
      { label: '练进攻跑位', train: 'off' },
      { label: '练折返跑', train: 'phys' },
    ],
  },
  {
    id: 'fans', tag: '球迷', title: '球迷开放日',
    body: ({ last }) => last?.win
      ? `上一场 ${last.us} 比 ${last.them} 赢了。开放日的第一位球迷拿着那张记分单，请队员们签名。`
      : '训练馆打开边门。球迷们等着看一堂公开课，你来定今天的安排。',
    options: [
      { label: '办一场球迷活动', cap: 2 },
      { label: '公开合练', train: 'chem' },
    ],
  },
  {
    id: 'rival', tag: '宿敌', title: '又要碰这支队',
    body: ({ rival }) => `下一场对${rival.name}。以前打过 ${rival.w} 胜 ${rival.l} 负，队员们一看赛程就知道该准备什么了。`,
    options: [
      { label: '拆对手的进攻录像', train: 'def' },
      { label: '办赛前球迷场', cap: 1.5 },
    ],
  },
];
