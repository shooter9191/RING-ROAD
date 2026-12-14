// 活联盟：15 支传奇队的战绩不是简单掷硬币，而是带着当轮状态打。
// 同一场比赛重开结果不变；每支队的连胜/连败、近五场会随轮次推进。
import { rng } from '../ui/dom.js';
import { hashStr } from '../ui/hash.js';

function formDelta(seed, seasonNo, round, id) {
  const n = hashStr(`${seed}|${seasonNo}|${round}|${id}`) / 4294967296;
  return (n - 0.5) * 3.2;
}

/** 连胜 + 近五场合成一份近况；传奇队和玩家队共用。 */
export function formSummary(last5, streak) {
  const wins5 = last5.filter((x) => x === 'w').length;
  return {
    streak,
    last5,
    label: streak >= 2 ? `${streak} 连胜` : streak <= -2 ? `${-streak} 连败` : last5.length ? `近 5 场 ${wins5}-${last5.length - wins5}` : '赛季未开打',
    hot: streak >= 3 || (last5.length >= 4 && wins5 >= 4),
    cold: streak <= -3 || (last5.length >= 4 && wins5 <= 1),
  };
}

/** 完成前 rounds 轮圆桌联赛，返回战绩、连胜、近五场。 */
export function simulateLeague(teams, strength, seed, rounds, seasonNo = 1) {
  const rec = Object.fromEntries(teams.map((t) => [t.id, { w: 0, l: 0 }]));
  const streak = Object.fromEntries(teams.map((t) => [t.id, 0]));
  const last5 = Object.fromEntries(teams.map((t) => [t.id, []]));
  let list = [...teams.map((t) => t.id), null];
  for (let round = 0; round < rounds; round++) {
    const rr = rng((seed ^ Math.imul(round + 1, 2654435761) ^ Math.imul(seasonNo, 40503)) >>> 0);
    const roundGames = [];
    for (let i = 0; i < list.length / 2; i++) {
      const a = list[i];
      const b = list[list.length - 1 - i];
      if (!a || !b) continue;
      roundGames.push([a, b]);
    }
    // 同轮所有比赛先定状态再结算，避免某支队的状态受别的场次顺序影响
    const skill = {};
    for (const t of teams) {
      skill[t.id] = (strength[t.id] || 70) + formDelta(seed, seasonNo, round, t.id) + streak[t.id] * 0.35;
    }
    for (const [a, b] of roundGames) {
      const pA = 1 / (1 + Math.exp(-(skill[a] - skill[b]) / 5.5));
      const aWin = rr() < pA;
      const win = aWin ? a : b;
      const lose = aWin ? b : a;
      rec[win].w++; rec[lose].l++;
      streak[win] = streak[win] > 0 ? streak[win] + 1 : 1;
      streak[lose] = streak[lose] < 0 ? streak[lose] - 1 : -1;
      last5[win].push('w'); last5[lose].push('l');
      if (last5[win].length > 5) last5[win].shift();
      if (last5[lose].length > 5) last5[lose].shift();
    }
    list = [list[0], list[list.length - 1], ...list.slice(1, list.length - 1)];
  }
  const formOf = {};
  for (const t of teams) {
    formOf[t.id] = formSummary(last5[t.id], streak[t.id]);
  }
  return { rec, formOf };
}

/** 联盟动态：只从当前排名里挑新闻，不额外保存状态。 */
export function leagueHeadlines(rows, seasonNo = 1) {
  const news = [];
  if (!rows.length) return news;
  const top = rows[0];
  news.push({ tag: '领跑', text: `${top.name} 以 ${top.w}-${top.l} 排在联盟第一` });
  const hot = rows.slice().filter((r) => r.form?.hot).sort((a, b) => (b.form.streak || 0) - (a.form.streak || 0))[0];
  if (hot) news.push({ tag: '手热', text: `${hot.name} ${hot.form.label}，谁碰上都得小心` });
  const cold = rows.slice().filter((r) => r.form?.cold).sort((a, b) => (a.form.streak || 0) - (b.form.streak || 0))[0];
  if (cold) news.push({ tag: '低迷', text: `${cold.name} ${cold.form.label}，更衣室气压很低` });
  const me = rows.find((r) => r.me);
  if (me) {
    news.push({
      tag: '我们',
      text: me.seed <= 8 ? `现在排第 ${me.seed}，守住前八` : `排第 ${me.seed}，离前八还差 ${me.seed - 8} 位`,
    });
  }
  // 每季再给一条固定话题，让不同赛季的联盟有自己的故事
  const topics = [
    '交易截止日前，多支球队在打听侧翼防守者。',
    '联盟办公室准备在下赛季调整背靠背赛程。',
    '几位名宿在节目里争论：现在的中锋到底该不该投三分。',
    '新秀观察名单更新，两名年轻人突然冲进乐透区。',
    '球员工会再次提出缩短季前赛。',
  ];
  news.push({ tag: '联盟', text: `${seasonNo > 1 ? `第 ${seasonNo} 季 · ` : ''}${topics[(seedPick(rows[0].id, seasonNo)) % topics.length]}` });
  return news.slice(0, 5);
}

function seedPick(id, seasonNo) {
  return hashStr(`${id}|${seasonNo}`);
}
