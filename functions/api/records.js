// 挑战记录 API：谁用哪套阵容、以多少分差赢下了哪支王朝。
// GET  /api/records            → 全部记录（按分差降序，取前 50）
// GET  /api/records?teamId=x   → 某支王朝的记录
// POST /api/records            → 提交一条胜利（带设备签名 + 每日配额）
//
// ⚠️ 验签用客户端原样发来的值（见 _util.js 的说明），规范化放到验签之后。

import { json, cors, verify, rateLimit, kvReady, bad } from './_util.js';

const KEY = 'pvp';
const MAX_ROWS = 200;

async function readAll(env) {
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

export async function onRequestGet({ request, env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  const url = new URL(request.url);
  const teamId = url.searchParams.get('teamId');
  const all = await readAll(env);
  // 同一个人用同一套阵容打同一支队只留最好的一次（KV 最终一致，读的时候兜底）
  const best = new Map();
  for (const r of all) {
    if (teamId && r.teamId !== teamId) continue;
    const fp = `${r.teamId}|${r.by || ''}|${r.lineName || ''}`;
    const old = best.get(fp);
    if (!old || (r.margin || 0) > (old.margin || 0)) best.set(fp, r);
  }
  const rows = [...best.values()]
    .sort((a, b) => b.margin - a.margin || a.ts - b.ts)
    .slice(0, teamId ? 20 : 50);
  return json({ ok: true, records: rows });
}

export async function onRequestPost({ request, env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return bad('bad json');
  }
  const FIELDS = ['teamId', 'by', 'lineName', 'margin', 'us', 'them'];
  for (const f of FIELDS) {
    if (body[f] === undefined || body[f] === null) return bad(`missing ${f}`);
  }
  // 验签：字段顺序必须和 js/ui/online.js 的 submitRecord 一致，用原样发来的值
  const v = await verify(body, FIELDS.map((f) => body[f]));
  if (!v.ok) return bad(v.msg);

  for (const f of ['margin', 'us', 'them']) {
    if (!isNum(body[f])) return bad(`bad ${f}`);
  }
  // 只记胜利：以前是 num(margin, 1, 99) 先 clamp 成 1 再判断 <1，
  // 结果「输球/平局」也会被记成 +1 的胜利，而 100 分以上的大胜会被截成 99。
  const margin = Math.round(body.margin);
  if (margin < 1) return bad('only wins count');
  if (margin > 999) return bad('margin out of range');

  const row = {
    id: crypto.randomUUID().slice(0, 8),
    teamId: clampStr(body.teamId, 32),
    teamName: clampStr(body.teamName, 24),
    // 谁赢的：玩家名字（老郑）＋出战阵容
    by: clampStr(body.by, 24) || '匿名玩家',
    lineName: clampStr(body.lineName, 24) || '我的阵容',
    margin,
    us: num(body.us, 0, 999),
    them: num(body.them, 0, 999),
    paper: num(body.paper, 1, 120),
    device: clampStr(body.device, 32),
    ts: Date.now(),
  };
  const rl = await rateLimit(env, String(body.device), 'record', 30);
  if (!rl.ok) return bad('daily limit reached', 429);
  const all = await readAll(env);
  // 同一个人用同一套阵容打同一支队，只记最好的一次
  const same = all.find((r) => r.teamId === row.teamId && r.by === row.by && r.lineName === row.lineName);
  if (same) {
    if (row.margin > same.margin) Object.assign(same, { margin: row.margin, us: row.us, them: row.them, paper: row.paper, ts: row.ts });
    all.sort((a, b) => b.margin - a.margin || a.ts - b.ts);
    try {
      await env.LB.put(KEY, JSON.stringify(all.slice(0, MAX_ROWS)));
    } catch (e) {
      return bad('store failed', 500);
    }
    return json({ ok: true, id: same.id, updated: true });
  }
  all.push(row);
  all.sort((a, b) => b.margin - a.margin || a.ts - b.ts);
  try {
    await env.LB.put(KEY, JSON.stringify(all.slice(0, MAX_ROWS)));
  } catch (e) {
    return bad('store failed', 500);
  }
  return json({ ok: true, id: row.id });
}

export async function onRequestOptions() {
  return cors();
}
