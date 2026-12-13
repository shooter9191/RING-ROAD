// 赛季故事：在赛程之间冒出来的小事件。文案要像这个联盟里发生的事，
// 不做纯数值弹窗——每个选择都给一个看得见的小后果。
export const STORIES = [
  {
    id: 'owner',
    tag: '老板',
    title: '老板想见你',
    body: '老板在训练馆门口等你。他说今年投入不小，想看到点回报，但也可以再给你一点空间。',
    options: [
      { label: '再要点空间', sub: '工资帽 +$3.0M', effect: { cap: 3 }, reply: '老板批了。别让他后悔。' },
      { label: '借医疗组', sub: '伤停最多的人 -2 场', effect: { heal: 2 }, reply: '医疗组今晚加班。' },
    ],
  },
  {
    id: 'media',
    tag: '媒体',
    title: '早报看衰你们',
    body: '本地早报把你们排在季后赛门外，还说这套阵容“只有名字好听”。训练馆里的空气不太对。',
    options: [
      { label: '加练防守', sub: '防守训练 +1', effect: { train: { def: 1 } }, reply: '没人说话，但防守轮转快了一拍。' },
      { label: '关起门聊', sub: '默契训练 +1', effect: { train: { chem: 1 } }, reply: '会开完了，至少大家愿意互相看一眼。' },
    ],
  },
  {
    id: 'locker',
    tag: '更衣室',
    title: '更衣室里有火气',
    body: '输球之后，两个老将为了一次换防吵了起来。有人摔了毛巾，没人去捡。',
    options: [
      { label: '老将谈话', sub: '默契训练 +1', effect: { train: { chem: 1 } }, reply: '第二天训练，两个人开始互相喊话了。' },
      { label: '放一天假', sub: '伤停最多的人 -1 场', effect: { heal: 1 }, reply: '休息有时比加练管用。' },
    ],
  },
  {
    id: 'rookie',
    tag: '新秀',
    title: '新秀留下来加练',
    body: '球馆的灯已经关了一半，那个新秀还在练底角三分。投篮教练问你要不要给他开小灶。',
    options: [
      { label: '练进攻', sub: '进攻训练 +1', effect: { train: { off: 1 } }, reply: '他投到球馆管理员来赶人。' },
      { label: '练体能', sub: '体能训练 +1', effect: { train: { phys: 1 } }, reply: '年轻人第二天还能跑，你有点羡慕。' },
    ],
  },
  {
    id: 'fans',
    tag: '球迷',
    title: '球迷开放日',
    body: '球队开放训练，来了两百多个球迷。有人举着牌子，上面写着“今年别让我们等到四月”。',
    options: [
      { label: '办一场活动', sub: '工资帽 +$2.0M', effect: { cap: 2 }, reply: '门票和周边卖得不错，老板心情很好。' },
      { label: '加练默契', sub: '默契训练 +1', effect: { train: { chem: 1 } }, reply: '球迷看了两个小时战术跑位，居然没走。' },
    ],
  },
  {
    id: 'rival',
    tag: '宿敌',
    title: '宿敌放话',
    body: '下一场的对手在采访里点了你们的名，说“他们打不了硬仗”。记者把这句话转给了你。',
    options: [
      { label: '加练防守', sub: '防守训练 +1', effect: { train: { def: 1 } }, reply: '训练里没人再漏底角。' },
      { label: '不回应', sub: '工资帽 +$1.5M', effect: { cap: 1.5 }, reply: '你把报纸折起来，放进抽屉。' },
    ],
  },
];

export const STORY_BY_ID = Object.fromEntries(STORIES.map((s) => [s.id, s]));

/** 把故事选择的效果落到存档上；效果都要能在界面上看见 */
export function applyStoryEffect(run, effect) {
  if (!run || !effect) return;
  if (effect.cap) run.cap = Math.round((run.cap + effect.cap) * 10) / 10;
  if (effect.heal) {
    const hurt = (run.roster || [])
      .filter((p) => (p.injury || 0) > 0)
      .sort((a, b) => (b.injury || 0) - (a.injury || 0))[0];
    if (hurt) hurt.injury = Math.max(0, (hurt.injury || 0) - effect.heal);
  }
  if (effect.train && run.training) {
    for (const [k, v] of Object.entries(effect.train)) {
      run.training[k] = Math.min(3, (run.training[k] || 0) + v);
    }
  }
}
