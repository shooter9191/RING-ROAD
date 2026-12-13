// 每日 / 每周种子榜（Cloudflare Pages Functions + KV）
// GET  /api/daily?period=daily&key=2026-12-13
// POST /api/daily  { period, key, name, team, score, wins, losses, champion, seasons, device, sig }
//
// 和王朝榜共用 LB 命名空间，但 key 分开：seed:daily:<date> / seed:weekly:<week>。
// 防刷：设备签名 + 每日配额 + 同一设备同一期只保留最高分。

import { json, cors, verify, rateLimit } from './_util.js';

const MAX_ROWS = 50;
const MAX_SCORE = 100000;
const DAILY_LIMIT = 5;

const boardKey = (period, key) => `seed:${period}:${key}`;

async function readBoard(env, key) {
  try {
    const raw = await env.LB.get(key, 'json');
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function clampStr(v, max) {
  return String(v == null ? '' : v).slice(0, max);
}

function validKey(period, key) {
  if (period === 'daily') return /^\d{4}-\d{2}-\d{2}$/.test(key);
  if (period === 'weekly') return /^\d{4}-W\d{2}$/.test(key);
  return false;
}

function dedupeByDevice(list) {
  const map = new Map();
  for (const r of list) {
    const k = r.device || r.id;
    const old = map.get(k);
    if (!old || (r.score || 0) > (old.score || 0)) map.set(k, r);
  }
  return [...map.values()];
}

function sortTop(list) {
  return list.sort((a, b) => (b.score || 0) - (a.score || 0) || (a.ts || 0) - (b.ts || 0));
}

function rankOf(top, id) {
  const i = top.findIndex((r) => r.id === id);
  return i >= 0 ? i + 1 : 0;
}

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const period = u.searchParams.get('period') || '';
  const key = u.searchParams.get('key') || '';
  if (!validKey(period, key)) return json({ ok: false, msg: 'bad period/key' }, 400);
  const top = sortTop(dedupeByDevice(await readBoard(env, boardKey(period, key)))).slice(0, MAX_ROWS);
  return json({ ok: true, period, key, top });
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ ok: false, msg: 'bad json' }, 400);
  }

  const period = String(body.period || '');
  const key = clampStr(body.key, 16);
  if (!validKey(period, key)) return json({ ok: false, msg: 'bad period/key' }, 400);

  const name = clampStr(body.name, 24) || '匿名玩家';
  const team = clampStr(body.team, 12);
  const score = Math.round(Number(body.score) || 0);
  const wins = Math.max(0, Math.min(60, Math.round(Number(body.wins) || 0)));
  const losses = Math.max(0, Math.min(60, Math.round(Number(body.losses) || 0)));
  const champion = Number(body.champion) ? 1 : 0;
  const seasons = Math.max(1, Math.min(5, Math.round(Number(body.seasons) || 1)));

  if (score < 0 || score > MAX_SCORE) return json({ ok: false, msg: 'score out of range' }, 400);
  if (period === 'daily' && (seasons !== 1 || wins + losses > 10)) {
    return json({ ok: false, msg: 'daily must be one 10-game season' }, 400);
  }
  if (period === 'weekly' && (seasons !== 5 || wins + losses > 50)) {
    return json({ ok: false, msg: 'weekly must be five seasons' }, 400);
  }

  // 字段顺序必须和 js/ui/online.js 的 submitDaily 一致
  const v = await verify(body, [period, key, name, team, score, wins, losses, champion, seasons]);
  if (!v.ok) return json({ ok: false, msg: v.msg }, 400);

  const rl = await rateLimit(env, String(body.device), `seed-${period}`, DAILY_LIMIT);
  if (!rl.ok) return json({ ok: false, msg: 'daily limit reached' }, 429);

  const k = boardKey(period, key);
  const top = sortTop(dedupeByDevice(await readBoard(env, k))).slice(0, MAX_ROWS);
  const old = top.find((r) => r.device === body.device);
  if (old && (old.score || 0) >= score) {
    return json({ ok: true, dup: true, id: old.id, rank: rankOf(top, old.id), top });
  }
  if (old) top.splice(top.indexOf(old), 1);

  const row = {
    id: crypto.randomUUID().slice(0, 8),
    name,
    team,
    score,
    wins,
    losses,
    champion,
    seasons,
    device: clampStr(body.device, 32),
    ts: Date.now(),
  };
  top.push(row);
  const clean = sortTop(top).slice(0, MAX_ROWS);
  try {
    await env.LB.put(k, JSON.stringify(clean));
  } catch (e) {
    return json({ ok: false, msg: 'store failed' }, 500);
  }
  return json({ ok: true, id: row.id, rank: rankOf(clean, row.id), top: clean });
}

export async function onRequestOptions() {
  return cors();
}
