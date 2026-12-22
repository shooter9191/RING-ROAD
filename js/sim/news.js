// 赛后新闻：只把已经发生的比分、球员表现和连胜翻译成人话，不改任何结果。

import { tripleLine } from './box-feats.js';

function teamName(run) {
  const city = run?.team?.city || '';
  const name = run?.team?.name || '';
  return `${city}${name}` || '我们';
}

function scoreLine(entry) {
  return `${entry.us}-${entry.them}`;
}

function quarterLine(entry) {
  const qs = Array.isArray(entry.quarters) ? entry.quarters : [];
  let best = null;
  qs.forEach((q, i) => {
    const diff = (q.us || 0) - (q.them || 0);
    if (!best || diff > best.diff) best = { i, diff, q };
  });
  if (!best || best.diff <= 0) return '';
  return `关键一节：第 ${best.i + 1} 节 ${best.q.us}-${best.q.them}`;
}

// 只在持久化战报用更严格的证据优先级，不改变旧动态的标签和发帖触发。
function recapLead(entry, { team, opp, win, top, td, deficit, margin, decisiveName, scoringLeader }) {
  const result = `${team} ${scoreLine(entry)} ${win ? '击败' : '不敌'}${opp}`;
  if (entry.us === entry.them) return `${team} ${scoreLine(entry)} 战平${opp}`;
  if (decisiveName) return `${decisiveName} 压哨绝杀，${result}`;
  if (win && deficit >= 12) return `${entry.deficitSource==='possessions'?'场中':'节间'}曾落后 ${deficit} 分，${result} 完成逆转`;
  if (scoringLeader?.cn && scoringLeader.pts >= 50) return `${scoringLeader.cn} 得 ${scoringLeader.pts} 分，${result}`;
  if (td?.cn && tripleLine(td)) {
    return `${td.cn} 交出 ${tripleLine(td)}，${result}`;
  }
  const streak = entry.streak;
  if ((win && streak >= 3) || (!win && streak <= -3)) return `${Math.abs(streak)} 连${win ? '胜' : '败'}，${result}`;
  const qs = entry.quarters || [];
  // 优先报末节确实发生的一波；其余异常分节取分差最大的一节。
  const swing = (q) => q && Math.abs(q.us - q.them) >= 12 && (q.us > q.them) === win;
  let index = swing(qs[3]) ? 3 : -1;
  if (index < 0) {
    for (let i = 0; i < qs.length; i++) {
      if (swing(qs[i]) && (index < 0 || Math.abs(qs[i].us - qs[i].them) > Math.abs(qs[index].us - qs[index].them))) index = i;
    }
  }
  if (index >= 0) {
    const name = ['第一节', '第二节', '第三节', '第四节'][index] || `第 ${index - 3} 个加时`;
    return `${name} ${scoreLine(qs[index])}，${result}`;
  }
  if (margin >= 20) return `${win ? '净胜' : '净负'} ${margin} 分，${result}`;
  return top?.cn && Number.isFinite(top.pts) ? `${result}；全场最佳 ${top.cn} 得 ${top.pts} 分` : result;
}

/** 一场比赛的头条、简讯与号外候选。entry 结构与年鉴 gameLog 一致。 */
export function gameNews(run, entry, options = {}) {
  if (!entry) return null;
  const team = teamName(run);
  const opp = entry.oppName || '对手';
  const us = entry.us ?? 0;
  const them = entry.them ?? 0;
  const win = !!entry.win;
  const margin = Math.abs(us - them);
  const top = entry.top || null;
  const td = entry.tripleDouble || null;
  const buzzer = !!entry.buzzer && !!entry.buzzerPlay;
  const decisive = buzzer && entry.buzzerPlay.decisive;
  // 绝杀归属只认实际出手人（entry.buzzerBy）；旧档没记出手人就不点名绝杀，
  // 更不能拿全场最佳冒充——那正是头条大面积写错人的根源。
  const buzzerBy = entry.buzzerBy?.cn ? entry.buzzerBy : null;
  const ourBuzzer = buzzer && buzzerBy?.side === 'us';
  const theirBuzzer = buzzer && buzzerBy?.side === 'them';
  const deficit = Math.max(0, entry.deficit || 0);
  const streak = win ? Math.max(0, entry.streak ?? run?.almanac?.streak ?? 0) : 0;
  const big = [];
  const briefs = [];

  if (top && top.pts >= 50) {
    big.push({ kind: '50', label: '50 分夜', text: `${top.cn} 单场 ${top.pts} 分` });
  }
  if (td) big.push({ kind: 'triple', label: '三双', text: `${td.cn} ${tripleLine(td)}` });
  if (ourBuzzer && decisive && win) big.push({ kind: 'buzzer', label: '压哨绝杀', text: `${buzzerBy.cn} 最后时刻送走${opp}` });
  if (ourBuzzer && !decisive && win) big.push({kind:'buzzer',label:'压哨命中',text:`${buzzerBy.cn} 终场前命中，比分 ${scoreLine(entry)}`});
  if (ourBuzzer && !win) big.push({ kind: 'buzzer', label: '压哨命中', text: `${buzzerBy.cn} 最后一投命中，仍以 ${scoreLine(entry)} 惜败` });
  if (theirBuzzer && decisive && !win) big.push({ kind: 'buzzer', label: '被压哨绝杀', text: `${buzzerBy.cn} 最后时刻命中，${team} ${scoreLine(entry)} 惜败` });
  if (win && deficit >= 12) big.push({ kind: 'comeback', label: '大逆转', text: `${entry.deficitSource==='possessions'?'最多':'节末曾'}落后 ${deficit} 分翻盘` });
  if (win && streak >= 5) big.push({ kind: 'streak', label: '五连胜', text: `${team} 已经连赢 ${streak} 场` });
  if (margin >= 25) big.push({ kind: 'blowout', label: '悬殊比分', text: `${win ? '净胜' : '净负'} ${margin} 分` });

  let lead;
  if (ourBuzzer && decisive && win) {
    lead = `${buzzerBy.cn}压哨绝杀！${team} ${scoreLine(entry)} 击败${opp}`;
  } else if (theirBuzzer && decisive && !win) {
    lead = `${buzzerBy.cn}压哨绝杀，${team} ${scoreLine(entry)} 不敌${opp}`;
  } else if (top && top.pts >= 50) {
    lead = `${top.cn} 狂砍 ${top.pts} 分，${team} ${win ? '拿下' : '不敌'}${opp} ${scoreLine(entry)}`;
  } else if (td) {
    lead = `${td.cn} 打出 ${tripleLine(td)} 三双，${team}${win ? '拿下' : '仍不敌'}${opp}`;
  } else if (win && deficit >= 12) {
    lead = `${team} 落后 ${deficit} 分完成逆转，${scoreLine(entry)} 击败${opp}`;
  } else if (win && streak >= 3) {
    lead = `${streak} 连胜！${team} ${scoreLine(entry)} 击败${opp}`;
  } else if (margin >= 20) {
    lead = `${win ? '一场大胜' : '一场惨败'}，${team} ${scoreLine(entry)} ${win ? '轻取' : '不敌'}${opp}`;
  } else if (ourBuzzer && !win) {
    lead = `${buzzerBy.cn}最后一投命中，${team} ${scoreLine(entry)} 仍惜败${opp}`;
  } else {
    lead = `${entry.home ? '主场' : '客场'}${win ? '拿下' : '不敌'}${opp}，${team} ${scoreLine(entry)}`;
  }

  if (options.recap) lead = recapLead(entry, { team, opp, win, top, td, deficit, margin, ...options });

  if (top) {
    briefs.push(`全场最佳：${top.cn} ${top.pts} 分 ${top.reb} 篮板 ${top.ast} 助攻`);
  }
  for (const item of big.slice(0, 2)) {
    const line = `${item.label}：${item.text}`;
    if (!briefs.includes(line) && briefs.length < 3) briefs.push(line);
  }
  const q = quarterLine(entry);
  if (q && briefs.length < 3) briefs.push(q);
  if (run?.season?.record && briefs.length < 3) {
    briefs.push(`常规赛战绩：${run.season.record.w} 胜 ${run.season.record.l} 负`);
  }
  if (run?.phase === 'season' && briefs.length < 3) {
    const next = run.season?.games?.[run.season.idx];
    if (next) briefs.push(`下一场：${next.home ? '主场' : '客场'} vs ${next.oppName}`);
  }

  return { lead, briefs: briefs.slice(0, 3), big, entry };
}

/** 当前赛季最近一场的新闻；没有比赛日志时返回 null。 */
export function latestGameNews(run) {
  const log = run?.season?.gameLog;
  if (!Array.isArray(log) || !log.length) return null;
  return gameNews(run, log[log.length - 1]);
}

/** 结算页用的赛季摘要：从真实比赛日志里挑出最值得回看的两三件事。 */
export function seasonNews(run) {
  const news = [];
  if (!run) return news;
  const team = teamName(run);
  const w = run.season?.record?.w || 0;
  const l = run.season?.record?.l || 0;
  if (run.champion) {
    news.push({ tag: '冠军', text: `${team} 拿下总冠军，常规赛 ${w} 胜 ${l} 负。` });
  }
  const log = Array.isArray(run.season?.gameLog) ? run.season.gameLog : [];
  if (log.length) {
    const latest = gameNews(run, log[log.length - 1]);
    if (latest) news.push({ tag: '收官', text: latest.lead });
    const hot = log.slice().sort((a, b) => {
      const ap = a.top?.pts || 0;
      const bp = b.top?.pts || 0;
      return bp - ap;
    })[0];
    if (hot && hot.top && hot.top.pts >= 30) {
      news.push({ tag: '高光', text: `${hot.top.cn} 对${hot.oppName || '对手'}砍下 ${hot.top.pts} 分（${hot.us}-${hot.them}）。` });
    }
    const bestWin = log.filter((e) => e.win).sort((a, b) => (b.margin || 0) - (a.margin || 0))[0];
    if (bestWin && (bestWin.margin || 0) >= 15) {
      news.push({ tag: '名局', text: `对${bestWin.oppName || '对手'} ${bestWin.us}-${bestWin.them}，净胜 ${bestWin.margin} 分。` });
    }
  }
  if (!news.length) {
    news.push({ tag: '赛季', text: `${team} 常规赛 ${w} 胜 ${l} 负。` });
  }
  if (!run.champion) {
    news.push({ tag: '战绩', text: `常规赛 ${w} 胜 ${l} 负，${run.season?.seed <= 8 ? '进入季后赛' : '排名第 ' + (run.season?.seed ?? '—')}。` });
  } else if (news.length < 3) {
    news.push({ tag: '战绩', text: `常规赛 ${w} 胜 ${l} 负，最终夺冠。` });
  }
  return news.slice(0, 3);
}

export function newsHeadline(run) {
  const latest = latestGameNews(run);
  if (latest) return latest.lead;
  return `${teamName(run)} 正在备战新赛季。`;
}
