import {readFormat,queryFormat,boardName,signedFields,formatTag} from './_competition.js';
// 王朝排行榜 API（Cloudflare Pages Functions + KV）
// GET  /api/leaderboard       → 前 50 名
// POST /api/leaderboard       → 提交一条成绩（必须带设备签名）
//
// 防刷三层：
//   1. 设备签名：device + 字段的 SHA-256，挡「改个数字就提交」的随手伪造；
//   2. 按设备每日配额：一台设备一天最多 10 次；
//   3. 数值合理性：球衣数不能超过季数、分数不能高于由季数推出的边界。
// 仍然不是绝对可信（密钥在前端可见），但刷榜成本被拉高了一个量级。
//
// ⚠️ 验签用客户端原样发来的值（见 _util.js 的说明），规范化放到验签之后。

import { json, cors, verify, rateLimit, kvReady, readRows, bad } from './_util.js';

const KEY = 'scores'; // 注意：和 /api/teams 的 'teams' 分开，不然两张榜会互相覆盖
const MAX_ROWS = 50;
const MAX_SCORE = 100000;
// 号码池只有 1–55，一件球衣占一个号，所以 55 是硬上限
const MAX_JERSEYS = 55;
const MAX_BEST = 2000;
const MAX_SEASONS = 50;
const DAILY_LIMIT = 10;

function clampStr(v, max) {
  return String(v == null ? '' : v).slice(0, max);
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const toInt = (v) => Math.round(v);

/** 同一条记录只留一条（KV 最终一致，写入后立刻读可能还是旧数据） */
const SCORE_ID_FIELDS = ['name', 'score', 'seasons', 'titles', 'jerseys', 'best'];
function fingerprint(r) {
  if (r.key) return `key|${r.key}`;
  // 无 key 老数据必须同设备、全部成绩字段一致；没有设备时仅能认同一记录 id。
  if (!r.device) return r.id ? `legacy-id|${r.id}` : null;
  return `legacy|${JSON.stringify([r.device, ...SCORE_ID_FIELDS.map(k => r[k])])}`;
}

function dedupe(list) {
  const seen = new Map();
  for (const r of list) {
    const fp = fingerprint(r) || Symbol();
    const old = seen.get(fp);
    if (!old || (r.score || 0) > (old.score || 0)) seen.set(fp, r);
  }
  return [...seen.values()];
}

export async function onRequestGet({ request, env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  const format=queryFormat(request);if(!format)return bad('invalid competition format');
  const raw = await readRows(env, boardName(KEY,format));
  if (!raw) return bad('榜单暂时读不到，请稍后重试', 503);
  const clean = dedupe(raw).sort((a, b) => b.score - a.score || a.ts - b.ts);
  return json({ ok: true, ...formatTag(format), top: clean.slice(0, MAX_ROWS) });
}

export async function onRequestPost({ request, env }) {
  if (!kvReady(env)) return bad('kv not bound', 500);
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return bad('bad json');
  }

  // 1) 先按客户端原样发来的值验签（字段顺序必须和 js/ui/online.js 的 submitScore 一致）
  const format=readFormat(body?.competitionFormat);if(!format)return bad('invalid competition format');
  const FIELDS = ['name', 'score', 'seasons', 'titles', 'jerseys', 'best'];
  for (const f of FIELDS) {
    if (body[f] === undefined || body[f] === null) return bad(`missing ${f}`);
  }
  const v = await verify(body, signedFields(FIELDS.map((f) => body[f]),format));
  if (!v.ok) return bad(v.msg);

  // 2) 数值必须本身就在合法范围内——不替客户端偷偷 clamp，clamp 只会把真成绩变成 bad sig
  const NUMS = ['score', 'seasons', 'titles', 'jerseys', 'best'];
  for (const f of NUMS) {
    if (!isNum(body[f])) return bad(`bad ${f}`);
  }
  const score = toInt(body.score);
  const seasons = toInt(body.seasons);
  const titles = toInt(body.titles);
  const jerseys = toInt(body.jerseys);
  const best = toInt(body.best);
  const name = clampStr(body.name, 24) || '匿名王朝';

  // 3) 数值合理性：只拦明显不可能的，别拦真实成绩
  //    一件球衣的分数 = 季数×8 + 冠军×55 + 队史得分/80 + 门面8 + 个人荣誉；
  //    8 个人同一年夺冠会各记一次冠军，所以 Σ冠军可以到 8×titles，上界必须放得宽。
  if (seasons < 1 || seasons > MAX_SEASONS) return bad('seasons out of range');
  if (titles < 0 || titles > seasons) return bad('titles > seasons');
  // 每季最多 8 个人在队，所以球衣数不可能超过 季数×8；号码池 55 是另一个硬上限
  if (jerseys < 0 || jerseys > MAX_JERSEYS || jerseys > seasons * 8) return bad('jerseys out of range');
  if (best < 0 || best > MAX_BEST) return bad('best out of range');
  // 0 分是合法的：没有球衣退役的王朝也该能上榜
  if (score < 0 || score > MAX_SCORE) return bad('score out of range');
  // 每季最多约 700 分（顶配阵容：8 人合计年限 + 8×55 冠军 + 荣誉全拿）
  if (score > seasons * 700 + 2000) return bad('score inconsistent with seasons');

  const row = {
    ...formatTag(format),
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

  const top = await readRows(env, boardName(KEY,format));
  if (!top) return bad('榜单暂时读不到，请稍后重试', 503);
  const sorted = () => top.slice().sort((a, b) => b.score - a.score || a.ts - b.ts);
  // 有 key 的存档按 key 判断。仅旧无 key 数据在同设备且全部成绩一致时兜底；
  // 两个独立存档碰巧同名同分同季，不应被当成一次上传。
  const dup = top.find((r) => (row.key && r.key === row.key)
    || ((!row.key || !r.key) && row.device === r.device
      && SCORE_ID_FIELDS.every(k => r[k] === row[k])));
  if (dup) {
    // 重复提交不消耗每日配额：玩家反复打开结算页不该把额度烧光
    const rank = sorted().findIndex((r) => r.id === dup.id) + 1;
    return json({ ok: true, ...formatTag(format), dup: true, id: dup.id, rank: rank || null, top: sorted().slice(0, MAX_ROWS) });
  }

  // 4) 设备每日配额
  const rl = await rateLimit(env, String(body.device), 'score', DAILY_LIMIT);
  if (!rl.ok) return bad('daily limit reached', 429);

  top.push(row);
  const next = sorted().slice(0, MAX_ROWS);
  try {
    await env.LB.put(boardName(KEY,format), JSON.stringify(next));
  } catch (e) {
    return bad('store failed', 500);
  }

  const rank = next.findIndex((r) => r.id === row.id) + 1;
  return json({ ok: true, ...formatTag(format), id: row.id, rank: rank || null, top: next });
}

export async function onRequestOptions() {
  return cors();
}
