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

// 玩家固定为圆心，第 r 轮打赛表上的第 r 支队。其余 14 支在环上对称相遇。
// 15 为奇数，每一对对手只有一个对称中心；不用额外存一份可能和玩家赛程分叉的对阵表。
// 每一对均按 [主, 客] 返回：每个 AI 的 14 场 AI 对决恰好 7 主 7 客。
export function expandedRoundPairs(games, round) {
  const n = games.length;
  if (n !== 15 || !Number.isInteger(round) || round < 0 || round >= n) return [];
  const fixture = games[round];
  const pairs = [fixture.home ? ['me', fixture.oppId] : [fixture.oppId, 'me']];
  for (let offset = 1; offset <= (n - 1) / 2; offset++) {
    pairs.push([games[(round + offset) % n].oppId, games[(round - offset + n) % n].oppId]);
  }
  return pairs;
}

// 已落盘的正常赛果有双方比分；只保存了胜负时也不编比分。缺赛果、平局不算一轮。
function resultWin(result) {
  if (!result) return null;
  if (result.us !== undefined || result.them !== undefined) {
    if (!Number.isSafeInteger(result.us) || !Number.isSafeInteger(result.them)
        || result.us < 0 || result.them < 0 || result.us === result.them) return null;
    return result.us > result.them;
  }
  return typeof result.win === 'boolean' ? result.win : null;
}

// 排名与伤停共用已结算轮次。读取赛程本身不修改伤停，也不预测以后会打的比赛。
export function* settledLeagueRounds(teams, rounds, playerGames = null) {
  const ids = teams.map(t => t.id);
  let list = [...ids, null];
  // 无赛表、非本联盟或同队被约两次时都不能造出一套积分榜。
  if (playerGames && (playerGames.length !== 15 || new Set(playerGames.map(g => g?.oppId)).size !== 15
      || playerGames.some(g => !ids.includes(g?.oppId)))) rounds = 0;
  for (let round = 0; round < rounds; round++) {
    const playerWin = playerGames ? resultWin(playerGames[round]?.result) : null;
    if (playerGames && playerWin === null) break;
    const roundGames = playerGames ? expandedRoundPairs(playerGames, round) : [];
    if (!playerGames) {
      for (let i = 0; i < list.length / 2; i++) {
        const a = list[i];
        const b = list[list.length - 1 - i];
        if (a && b) roundGames.push([a, b]);
      }
    }
    yield { round, roundGames, playerWin };
    if (!playerGames) list = [list[0], list[list.length - 1], ...list.slice(1, list.length - 1)];
  }
}

/** 没有 playerGames：保留原 15 支 AI + 轮空；有：16 队同一赛程，只结算玩家真正打过的轮次。 */
export function simulateLeague(teams, strength, seed, rounds, seasonNo = 1, playerGames = null, lockedRounds = null) {
  const ids = teams.map(t => t.id);
  const allIds = playerGames ? [...ids, 'me'] : ids;
  const rec = Object.fromEntries(allIds.map(id => [id, { w: 0, l: 0 }]));
  const streak = Object.fromEntries(allIds.map(id => [id, 0]));
  const last5 = Object.fromEntries(allIds.map(id => [id, []]));
  let lastMatches;
  for (const { round, roundGames, playerWin } of settledLeagueRounds(teams, rounds, playerGames)) {
    const rr = rng((seed ^ Math.imul(round + 1, 2654435761) ^ Math.imul(seasonNo, 40503)) >>> 0);
    // 同轮所有比赛先定状态再结算，避免某支队的状态受别的场次顺序影响
    const locked=lockedRounds?.[round];
    if(lockedRounds&&(!locked?.strength||teams.some(t=>!Number.isFinite(locked.strength[t.id]))||
      (locked.matches&&locked.matches.length!==roundGames.length)))throw Error('正式阵容：联盟轮次凭据损坏');
    if(lockedRounds)lastMatches=[];
    const skill = {};
    for (const t of teams) {
      skill[t.id] = ((locked?.strength||strength)[t.id] || 70) + formDelta(seed, seasonNo, round, t.id) + streak[t.id] * 0.35;
    }
    for (const [a, b] of roundGames) {
      // 玩家不掷骰、不生成虚构比分；同轮另外 7 场才由原有实力/近况模型产生赢家。
      const receipt=locked?.matches?.[lastMatches?.length];
      if(locked?.matches&&(!receipt||receipt.a!==a||receipt.b!==b||![a,b].includes(receipt.winner) || (a==='me'||b==='me') && (receipt.winner==='me')!==playerWin))throw Error('正式阵容：联盟胜负凭据损坏');
      const aWin = receipt ? receipt.winner===a : a === 'me' ? playerWin : b === 'me' ? !playerWin
        : rr() < 1 / (1 + Math.exp(-(skill[a] - skill[b]) / 5.5));
      const win = aWin ? a : b;
      const lose = aWin ? b : a;
      if(lockedRounds)lastMatches.push({a,b,winner:win});
      rec[win].w++; rec[lose].l++;
      streak[win] = streak[win] > 0 ? streak[win] + 1 : 1;
      streak[lose] = streak[lose] < 0 ? streak[lose] - 1 : -1;
      last5[win].push('w'); last5[lose].push('l');
      if (last5[win].length > 5) last5[win].shift();
      if (last5[lose].length > 5) last5[lose].shift();
    }
  }
  const formOf = {};
  for (const id of allIds) formOf[id] = formSummary(last5[id], streak[id]);
  return { rec, formOf, ...(lockedRounds&&{lastMatches}) };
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
