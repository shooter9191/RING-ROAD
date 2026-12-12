// 王朝排行榜 API（Cloudflare Pages Functions + KV）
// GET  /api/leaderboard       → 前 50 名
// POST /api/leaderboard       → 提交一条成绩（必须带设备签名）
//
// 防刷三层：
//   1. 设备签名：device + 字段的 SHA-256，挡「改个数字就提交」的随手伪造；
//   2. 按设备每日配额：一台设备一天最多 10 次；
//   3. 数值合理性：球衣数不能超过季数、分数不能低于/高于由季数与冠军推出的边界。
// 仍然不是绝对可信（密钥在前端可见），但刷榜成本被拉高了一个量级。

import { json, cors, verify, rateLimit } from './_util.js';

const KEY = 'scores'; // 注意：和 /api/teams 的 'teams' 分开，不然两张榜会互相覆盖
const MAX_ROWS = 50;
const MAX_SCORE = 20000;
const DAILY_LIMIT = 10;

async function readTop(env) {
  try {
    const raw = await env.LB.get(KEY, 'json');
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function clampStr(v, max) {
  return String(v == null ? '' : v).slice(0, max);
}

/** 同一条记录只留一条（KV 最终一致，写入后立刻读可能还是旧数据） */
function fingerprint(r) {
  if (r.key) return r.key;
  // 老数据没 key：分数 + 季数 + 球衣数 基本能认定是同一个王朝
  return `fp|${r.score}|${r.seasons}|${r.jerseys}`;
}

function dedupe(list) {
  const seen = new Map();
  for (const r of list) {
    const fp = fingerprint(r);
    const old = seen.get(fp);
    if (!old || (r.score || 0) > (old.score || 0)) seen.set(fp, r);
  }
  return [...seen.values()];
}

export async function onRequestGet({ env }) {
  const raw = await readTop(env);
  const clean = dedupe(raw).sort((a, b) => b.score - a.score || a.ts - b.ts);
  if (clean.length !== raw.length) {
    try { await env.LB.put(KEY, JSON.stringify(clean.slice(0, MAX_ROWS))); } catch (e) { /* 忽略 */ }
  }
  return json({ ok: true, top: clean.slice(0, MAX_ROWS) });
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ ok: false, msg: 'bad json' }, 400);
  }

  const score = Math.round(Number(body.score) || 0);
  if (!Number.isFinite(score) || score <= 0 || score > MAX_SCORE) {
    return json({ ok: false, msg: 'score out of range' }, 400);
  }
  const seasons = Math.max(0, Math.min(50, Math.round(Number(body.seasons) || 0)));
  const titles = Math.max(0, Math.min(50, Math.round(Number(body.titles) || 0)));
  const jerseys = Math.max(0, Math.min(50, Math.round(Number(body.jerseys) || 0)));
  // best 是「最高的一件球衣评分」，不是球员综合分，所以上限放到 2000。
  // 注意：这个值参与签名，客户端必须先 clamp 成同样的整数再签，否则永远验签失败。
  const best = Math.max(0, Math.min(2000, Math.round(Number(body.best) || 0)));
  const name = clampStr(body.name, 24) || '匿名王朝';

  // 1) 验签：字段顺序必须和 js/ui/online.js 的 submitScore 一致
  const v = await verify(body, [name, score, seasons, titles, jerseys, best]);
  if (!v.ok) return json({ ok: false, msg: v.msg }, 400);

  // 3) 数值合理性：只拦明显不可能的，别拦真实成绩
  //    一件球衣的分数 = 季数×8 + 冠军×55 + 队史得分/80 + 门面8 + 个人荣誉；
  //    8 个人同一年夺冠会各记一次冠军，所以 Σ冠军可以到 8×titles，上界必须放得宽。
  if (jerseys > Math.min(48, seasons * 8)) return json({ ok: false, msg: 'jerseys > seasons' }, 400);
  if (titles > seasons) return json({ ok: false, msg: 'titles > seasons' }, 400);
  // 每季最多约 400 分（顶配阵容：8 人合计年限 + 8×55 冠军 + 荣誉全拿）
  const upper = seasons * 400 + 500;
  if (score > upper) return json({ ok: false, msg: 'score inconsistent with seasons' }, 400);
  if (score < seasons * 4) return json({ ok: false, msg: 'score too low for seasons' }, 400);

  // 2) 设备每日配额
  const rl = await rateLimit(env, String(body.device), 'score', DAILY_LIMIT);
  if (!rl.ok) return json({ ok: false, msg: 'daily limit reached' }, 429);

  const row = {
    id: crypto.randomUUID().slice(0, 8),
    key: clampStr(body.key, 64), // 同一个存档只进榜一次
    name,
    score,
    seasons,
    titles,
    jerseys,
    best,
    device: clampStr(body.device, 32),
    ts: Date.now(),
  };

  const top = await readTop(env);
  // 去重：同一个存档、或者同名同分同季，都不重复占榜
  const dup = top.find((r) => (row.key && r.key === row.key)
    || (r.name === row.name && r.score === row.score && r.seasons === row.seasons));
  if (dup) {
    const rank = top.slice().sort((a, b) => b.score - a.score || a.ts - b.ts).findIndex((r) => r.id === dup.id) + 1;
    return json({ ok: true, dup: true, id: dup.id, rank: rank || null, top: top.slice(0, MAX_ROWS) });
  }
  top.push(row);
  top.sort((a, b) => b.score - a.score || a.ts - b.ts);
  const next = top.slice(0, MAX_ROWS);
  await env.LB.put(KEY, JSON.stringify(next));

  const rank = next.findIndex((r) => r.id === row.id) + 1;
  return json({ ok: true, id: row.id, rank: rank || null, top: next });
}

export async function onRequestOptions() {
  return cors();
}
