// 挑战王朝 API：把「最强赛季的八人阵容」传上来，别人可以挑一支来打表演赛。
// GET  /api/teams  → 前 10 支（按纸面实力降序）
// POST /api/teams  → 提交一支（带设备签名 + 每日配额）
//
// ⚠️ 验签用客户端原样发来的值（见 _util.js 的说明），规范化放到验签之后。

import { json, cors, verify, rateLimit, kvReady, bad } from './_util.js';

const KEY = 'teams'; // 注意：和 /api/leaderboard 的 'scores' 分开
const MAX_ROWS = 40;
const KEEP = 10;
const DAILY_LIMIT = 5;

async function readTop(env) {
  try {
    const raw = await env.LB.get(KEY, 'json');
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

const clampStr = (v, max) => String(v == null ? '' : v).slice(0, max);
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function cleanPlayer(p) {
  if (!p || typeof p !== 'object') return null;
  const r = p.r || {};
  const dim = (k) => Math.max(35, Math.min(99, Math.round(Number(r[k]) || 60)));
  return {
    cn: clampStr(p.cn, 20) || '无名球员',
    pos: ['PG', 'SG', 'SF', 'PF', 'C'].includes(p.pos) ? p.pos : 'SF',
    num: num(p.num, 0, 99),
    age: num(p.age, 18, 45),
    overall: Math.max(40, Math.min(99, Math.round(Number(p.overall) || 70))),
    r: { off: dim('off'), def: dim('def'), play: dim('play'), reb: dim('reb'), phys: dim('phys'), clutch: dim('clutch') },
  };
}

/** 同一套阵容只留一条（KV 是最终一致的，写入后立刻读可能读到旧数据，所以读的时候再兜一次底） */
function fingerprint(r) {
  if (r.key) return r.key;
  // 老数据没有 key：用「赛季 + 前三个人的名字」当指纹，能认出换过名字的同一套阵容
  const names = (r.players || []).slice(0, 3).map((p) => p.cn).join(',');
  return `fp|${r.seasonNo}|${names}`;
}

function dedupe(list) {
  const seen = new Map();
  for (const r of list) {
    const fp = fingerprint(r);
    const old = seen.get(fp);
    if (!old) { seen.set(fp, r); continue; }
    // 留分高的；同分留早的
    if ((r.paper || 0) > (old.paper || 0)) seen.set(fp, r);
  }
  return [...seen.values()];
}

export async function onRequestGet({ env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  const raw = await readTop(env);
  const clean = dedupe(raw).sort((a, b) => b.paper - a.paper || a.ts - b.ts);
  // 顺手把历史重复清掉，别让它们一直躺在库里
  if (clean.length !== raw.length) {
    try { await env.LB.put(KEY, JSON.stringify(clean.slice(0, MAX_ROWS))); } catch (e) { /* 忽略 */ }
  }
  return json({ ok: true, top: clean.slice(0, KEEP) });
}

export async function onRequestPost({ request, env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return bad('bad json');
  }
  const rawPlayers = Array.isArray(body.players) ? body.players : [];
  const FIELDS = ['name', 'seasonNo', 'paper', 'w', 'l'];
  for (const f of FIELDS) {
    if (body[f] === undefined || body[f] === null) return bad(`missing ${f}`);
  }
  // 验签：字段顺序必须和 js/ui/online.js 的 submitChallenge 一致，用原样发来的值
  const v = await verify(body, [
    body.name, body.seasonNo, body.paper, body.w, body.l,
    body.champion ? 1 : 0, rawPlayers.length, rawPlayers[0]?.cn || '',
  ]);
  if (!v.ok) return bad(v.msg);

  for (const f of ['seasonNo', 'paper', 'w', 'l']) {
    if (!isNum(body[f])) return bad(`bad ${f}`);
  }
  const players = rawPlayers.map(cleanPlayer).filter(Boolean);
  if (players.length < 5) return bad('need at least 5 players');

  const name = clampStr(body.name, 24) || '匿名王朝';
  const seasonNo = num(body.seasonNo, 1, 50);
  const paper = num(body.paper, 1, 120);
  const w = num(body.w, 0, 99);
  const l = num(body.l, 0, 99);
  const champion = !!body.champion;

  const row = {
    id: crypto.randomUUID().slice(0, 8),
    key: clampStr(body.key, 64), // 同一存档同一季只进榜一次
    name,
    seasonNo,
    paper,
    w,
    l,
    champion,
    device: clampStr(body.device, 32),
    players: players.slice(0, 8),
    ts: Date.now(),
  };

  const top = await readTop(env);
  const sorted = () => top.slice().sort((a, b) => b.paper - a.paper || a.ts - b.ts);
  // 去重：同一个 key（或者同名+同季+同一个状元）已经传过，就不再新增一条
  const fp = row.players[0] ? row.players[0].cn : '';
  const dup = top.find((r) => (row.key && r.key === row.key)
    || (r.name === row.name && r.seasonNo === row.seasonNo && (r.players?.[0]?.cn || '') === fp));
  if (dup) {
    const rank = sorted().findIndex((r) => r.id === dup.id) + 1;
    return json({ ok: true, dup: true, id: dup.id, rank: rank || null, top: sorted().slice(0, KEEP) });
  }
  // 重复提交不消耗每日配额
  const rl = await rateLimit(env, String(body.device), 'team', DAILY_LIMIT);
  if (!rl.ok) return bad('daily limit reached', 429);

  top.push(row);
  const next = sorted().slice(0, MAX_ROWS);
  try {
    await env.LB.put(KEY, JSON.stringify(next));
  } catch (e) {
    return bad('store failed', 500);
  }

  const rank = next.findIndex((r) => r.id === row.id) + 1;
  return json({ ok: true, id: row.id, rank: rank || null, top: next.slice(0, KEEP) });
}

export async function onRequestOptions() {
  return cors();
}
