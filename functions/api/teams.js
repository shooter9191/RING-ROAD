import {readFormat,queryFormat,boardName,signedFields,formatTag} from './_competition.js';
// 挑战王朝 API：把「最强赛季的八人阵容」传上来，别人可以挑一支来打表演赛。
// GET  /api/teams  → 前 10 支（按纸面实力降序）
// POST /api/teams  → 提交一支（带设备签名 + 每日配额）
//
// ⚠️ 验签用客户端原样发来的值（见 _util.js 的说明），规范化放到验签之后。

import { json, cors, verify, rateLimit, kvReady, readRows, bad } from './_util.js';

const KEY = 'teams'; // 注意：和 /api/leaderboard 的 'scores' 分开
const MAX_ROWS = 40;
const KEEP = 10;
const DAILY_LIMIT = 5;

const clampStr = (v, max) => String(v == null ? '' : v).slice(0, max);
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function cleanPlayer(p) {
  if (!p || typeof p !== 'object') return null;
  const r = p.r || {};
  const dim = (k) => Math.max(35, Math.min(99, Math.round(Number(r[k]) || 60)));
  // 可选字段，不改旧榜、签名格式或成绩键；不接收任意网页文本作为路径/时期 ID。
  const sourceId = typeof p.sourceId === 'string' && /^p[0-9]{3}(?:-[a-z0-9-]{1,36})?$/.test(p.sourceId) ? p.sourceId : null;
  const altPos = ['PG','SG','SF','PF','C'].includes(p.altPos) && p.altPos !== p.pos ? p.altPos : null;
  const traits = Array.isArray(p.traits) ? p.traits.filter(t => typeof t === 'string' && /^[\p{L}\p{N} ·+（）、，：/—-]{1,32}$/u.test(t)).slice(0,8) : [];
  const stats = Object.fromEntries(['ppg','rpg','apg','spg','bpg'].filter(k => isNum(p.stats?.[k]) && p.stats[k]>=0 && p.stats[k]<=120).map(k => [k,p.stats[k]]));
  return {
    cn: clampStr(p.cn, 20) || '无名球员',
    ...(sourceId ? {sourceId} : {}), ...(altPos ? {altPos} : {}),
    ...(Number.isInteger(p.seat) && p.seat>=0 && p.seat<8 ? {seat:p.seat} : {}),
    ...(traits.length ? {traits} : {}), ...(Object.keys(stats).length ? {stats} : {}),
    pos: ['PG', 'SG', 'SF', 'PF', 'C'].includes(p.pos) ? p.pos : 'SF',
    num: num(p.num, 0, 99),
    faceId: Number.isInteger(p.faceId) && p.faceId >= 0 && p.faceId < 64 ? p.faceId : undefined,
    age: num(p.age, 18, 45),
    overall: Math.max(40, Math.min(99, Math.round(Number(p.overall) || 70))),
    r: { off: dim('off'), def: dim('def'), play: dim('play'), reb: dim('reb'), phys: dim('phys'), clutch: dim('clutch') },
  };
}

/** 同一套阵容只留一条（KV 是最终一致的，写入后立刻读可能读到旧数据，所以读的时候再兜一次底） */
function legacyFingerprint(r, originalFields = false) {
  // 老数据没有 key：比较整套规范化阵容和赛季成绩，不再只看前三个人的姓氏。
  return JSON.stringify([
    r.seasonNo, r.paper, r.w, r.l, !!r.champion,
    (r.players || []).map(p => {
      const row=cleanPlayer(p);
      if (!originalFields || !row) return row;
      const {sourceId,altPos,seat,traits,stats,...original}=row;
      return original;
    }),
  ]);
}

// 旧客户端没记时期/顺序。新旧重传比较原版保存过的全部明细；两条新记录仍区分时期。
function sameLegacyTeam(a,b) {
  const rich = r => (r.players || []).some(p => p && (p.sourceId || Number.isInteger(p.seat) || p.traits || p.stats || p.altPos));
  const originalFields = !rich(a) || !rich(b);
  return legacyFingerprint(a,originalFields) === legacyFingerprint(b,originalFields);
}

function fingerprint(r) {
  if (r.key) return `key|${r.key}`;
  if (!r.device) return r.id ? `legacy-id|${r.id}` : null;
  return `legacy|${r.device}|${legacyFingerprint(r)}`;
}

function dedupe(list) {
  const seen = new Map();
  for (const r of list) {
    const fp = fingerprint(r) || Symbol();
    const old = seen.get(fp);
    if (!old) { seen.set(fp, r); continue; }
    // 留分高的；同分留早的
    if ((r.paper || 0) > (old.paper || 0)) seen.set(fp, r);
  }
  return [...seen.values()];
}

export async function onRequestGet({ request, env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  const format=queryFormat(request);if(!format)return bad('invalid competition format');
  const raw = await readRows(env, boardName(KEY,format));
  if (!raw) return bad('榜单暂时读不到，请稍后重试', 503);
  const clean = dedupe(raw).sort((a, b) => b.paper - a.paper || a.ts - b.ts);
  return json({ ok: true, ...formatTag(format), top: clean.slice(0, KEEP) });
}

export async function onRequestPost({ request, env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return bad('bad json');
  }
  const format=readFormat(body?.competitionFormat);if(!format)return bad('invalid competition format');
  const rawPlayers = Array.isArray(body.players) ? body.players : [];
  const FIELDS = ['name', 'seasonNo', 'paper', 'w', 'l'];
  for (const f of FIELDS) {
    if (body[f] === undefined || body[f] === null) return bad(`missing ${f}`);
  }
  // 验签：字段顺序必须和 js/ui/online.js 的 submitChallenge 一致，用原样发来的值
  const v = await verify(body, signedFields([
    body.name, body.seasonNo, body.paper, body.w, body.l,
    body.champion ? 1 : 0, rawPlayers.length, rawPlayers[0]?.cn || '',
  ],format));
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
  if(format==='unified15'&&(!Number.isInteger(body.w)||!Number.isInteger(body.l)||body.w<0||body.l<0||w+l!==15))return bad('need 15 completed regular games');

  const row = {
    ...formatTag(format),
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

  const top = await readRows(env, boardName(KEY,format));
  if (!top) return bad('榜单暂时读不到，请稍后重试', 503);
  const sorted = () => top.slice().sort((a, b) => b.paper - a.paper || a.ts - b.ts);
  // 同一个 key 才是同一存档；无 key 老数据只接受同设备、同完整阵容与成绩。
  const dup = top.find((r) => (row.key && row.key === r.key)
    || ((!row.key || !r.key) && row.device === r.device && sameLegacyTeam(r,row)));
  if (dup) {
    const rank = sorted().findIndex((r) => r.id === dup.id) + 1;
    return json({ ok: true, ...formatTag(format), dup: true, id: dup.id, rank: rank || null, top: sorted().slice(0, KEEP) });
  }
  // 重复提交不消耗每日配额
  const rl = await rateLimit(env, String(body.device), 'team', DAILY_LIMIT);
  if (!rl.ok) return bad('daily limit reached', 429);

  top.push(row);
  const next = sorted().slice(0, MAX_ROWS);
  try {
    await env.LB.put(boardName(KEY,format), JSON.stringify(next));
  } catch (e) {
    return bad('store failed', 500);
  }

  const rank = next.findIndex((r) => r.id === row.id) + 1;
  return json({ ok: true, ...formatTag(format), id: row.id, rank: rank || null, top: next.slice(0, KEEP) });
}

export async function onRequestOptions() {
  return cors();
}
