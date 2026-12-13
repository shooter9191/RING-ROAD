// 联网排行榜：/api/leaderboard（Cloudflare Pages Functions + KV）
// 取不到就退回本地存储，界面上会明确标出「未联网」。
// 所有提交都带设备签名（device + sig），服务端会验签、按设备限流、查数值合理性。
import { deviceId } from './device.js';
import { sign } from './sign.js';

const API = '/api/leaderboard';
const TEAM_API = '/api/teams';
const RECORD_API = '/api/records';
const SEED_API = '/api/daily';
const LOCAL_KEY = 'r2r.board';

function localTop() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveLocal(list) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 50))); } catch (e) { /* ignore */ }
}

export async function fetchTop() {
  try {
    const r = await fetch(API, { cache: 'no-store' });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j || !Array.isArray(j.top)) throw new Error('bad body');
    saveLocal(j.top);
    return { online: true, top: j.top };
  } catch (e) {
    return { online: false, top: localTop() };
  }
}

export async function submitScore(row) {
  try {
    const device = deviceId();
    // 签名字段顺序必须和 functions/api/leaderboard.js 里的 parts 完全一致
    const sig = await sign([device, row.name, row.score, row.seasons, row.titles, row.jerseys, row.best]);
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...row, device, sig }),
    });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j.ok) throw new Error(j.msg || 'rejected');
    saveLocal(j.top || []);
    return { online: true, id: j.id, rank: j.rank, dup: !!j.dup, top: j.top || [] };
  } catch (e) {
    // 离线：至少在本机看到自己
    const list = localTop();
    const mine = { ...row, id: 'local-' + Date.now(), ts: Date.now() };
    list.push(mine);
    list.sort((a, b) => b.score - a.score);
    saveLocal(list);
    return { online: false, id: mine.id, rank: list.findIndex((x) => x.id === mine.id) + 1, top: list.slice(0, 50) };
  }
}

/** 挑战王朝：前 10 支 */
export async function fetchChallenges() {
  try {
    const r = await fetch(TEAM_API, { cache: 'no-store' });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j || !Array.isArray(j.top)) throw new Error('bad body');
    return { online: true, top: j.top };
  } catch (e) {
    return { online: false, top: [] };
  }
}

export async function submitChallenge(entry) {
  try {
    const device = deviceId();
    const sig = await sign([
      device, entry.name, entry.seasonNo, entry.paper, entry.w, entry.l,
      entry.champion ? 1 : 0, (entry.players || []).length, (entry.players || [])[0]?.cn || '',
    ]);
    const r = await fetch(TEAM_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...entry, device, sig }),
    });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j.ok) throw new Error(j.msg || 'rejected');
    return { online: true, id: j.id, rank: j.rank, dup: !!j.dup, top: j.top || [] };
  } catch (e) {
    return { online: false, id: null, rank: null, top: [] };
  }
}

/** 挑战战绩：全部 / 某支王朝 */
export async function fetchRecords(teamId) {
  try {
    const url = teamId ? `${RECORD_API}?teamId=${encodeURIComponent(teamId)}` : RECORD_API;
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j || !Array.isArray(j.records)) throw new Error('bad body');
    return { online: true, records: j.records };
  } catch (e) {
    return { online: false, records: [] };
  }
}

export async function submitRecord(row) {
  try {
    const device = deviceId();
    const sig = await sign([device, row.teamId, row.by, row.lineName, row.margin, row.us, row.them]);
    const r = await fetch(RECORD_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...row, device, sig }),
    });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j.ok) throw new Error(j.msg || 'rejected');
    return { online: true, id: j.id };
  } catch (e) {
    return { online: false, id: null };
  }
}

/** 每日 / 每周种子榜：前 50 条 */
export async function fetchDaily(period, key) {
  try {
    const url = `${SEED_API}?period=${encodeURIComponent(period)}&key=${encodeURIComponent(key)}`;
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j || !j.ok || !Array.isArray(j.top)) throw new Error('bad body');
    return { online: true, top: j.top };
  } catch (e) {
    return { online: false, top: [] };
  }
}

/** 提交一条种子成绩；签名顺序必须和 functions/api/daily.js 一致 */
export async function submitDaily(row) {
  try {
    const device = deviceId();
    const champion = row.champion ? 1 : 0;
    const sig = await sign([
      device, row.period, row.key, row.name, row.team,
      row.score, row.wins, row.losses, champion, row.seasons,
    ]);
    const r = await fetch(SEED_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...row, champion, device, sig }),
    });
    if (!r.ok) throw new Error('bad status');
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.msg) || 'rejected');
    return { online: true, id: j.id, rank: j.rank, dup: !!j.dup, top: j.top || [] };
  } catch (e) {
    return { online: false, rank: 0, top: [] };
  }
}

const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
/** 渲染榜单到容器里 */
export function renderBoard(host, { top, online, highlightId } = {}) {
  host.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'lb-head';
  head.innerHTML = `<b>王朝排行榜</b><span>${online ? '实时 · 全世界同一张榜' : '未联网 · 只显示本机记录'}</span>`;
  host.append(head);

  const list = document.createElement('div');
  list.className = 'lb-list';
  if (!top || !top.length) {
    const empty = document.createElement('p');
    empty.className = 'lb-empty';
    empty.textContent = '还没有人上传。第一个王朝就是第一行。';
    list.append(empty);
  } else {
    top.slice(0, 20).forEach((row, i) => {
      const el = document.createElement('div');
      el.className = 'lb-row';
      if (highlightId && row.id === highlightId) el.classList.add('is-me');
      el.innerHTML = `
        <span class="lb-rank">${i + 1}</span>
        <b class="lb-name"></b>
        <span class="lb-score">${fmt(row.score)}</span>
        <span class="lb-meta">${row.seasons || 0} 季 · ${row.titles || 0} 冠 · ${row.jerseys || 0} 件</span>`;
      el.querySelector('.lb-name').textContent = row.name || '匿名王朝';
      list.append(el);
    });
  }
  host.append(list);
}
