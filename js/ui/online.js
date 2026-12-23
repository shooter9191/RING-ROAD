import { inOfflineSpace } from '../save-space.js';
// 联网排行榜：/api/leaderboard（Cloudflare Pages Functions + KV）
// 取不到就退回本地存储，界面上会明确标出「未联网」。
// 所有提交都带设备签名（device + sig），服务端会验签、按设备限流、查数值合理性。
//
// 两条规矩（都是踩过的坑）：
//   1. 签名的字段必须是「实际发出去的那个值」。先规范化再签，别把原值签了却发别的。
//   2. 服务端拒绝（400/429/500）和「没联上网」是两回事，要分开报，
//      否则玩家只会看到「未联网」，根本不知道是签名错了还是被限流了。
import { deviceId } from './device.js';
import { sign } from './sign.js';

/** 线上正式地址：本地打开（127.0.0.1 / localhost / 双击 index.html）时，
 *  相对路径 /api/* 会 404，这时直接连线上，本地玩也能上传、能看全服榜。 */
const PROD_ORIGIN = 'https://ring-road-13k.pages.dev';

function apiBase() {
  try {
    const override = localStorage.getItem('r2r.api'); // 想连别的后端：localStorage.setItem('r2r.api', 'https://…')
    if (override) return override.replace(/\/+$/, '');
  } catch { /* 禁用本地存储时仍然可以读榜 */ }
  const host = globalThis.location?.hostname || '';
  return /(^|\.)ring-road-13k\.pages\.dev$/.test(host) ? '' : PROD_ORIGIN;
}

const API = '/api/leaderboard';
const TEAM_API = '/api/teams';
const RECORD_API = '/api/records';
const SEED_API = '/api/daily';
const fmtTag=f=>f==='unified15'?{competitionFormat:f}:{};
const fOf=row=>row?.competitionFormat===undefined?'legacy10':row.competitionFormat==='unified15'?'unified15':null;
const blocked={ok:false,online:false,rejected:true,msg:'该赛制不能进入正式榜'};
const apiFormat=(path,f)=>f==='unified15'?path+(path.includes('?')?'&':'?')+'competitionFormat='+f:path;
const verifiedReply=(res,f)=>res.ok&&(f!=='unified15'||res.data.competitionFormat===f);
const sigFields=(parts,f)=>f==='unified15'?[...parts,f]:parts;
const LOCAL_KEY = 'r2r.board';

const int = (v) => Math.round(Number(v) || 0);
const str = (v, max) => String(v == null ? '' : v).slice(0, max);

function localTop(f='legacy10') {
  try {
    const raw = localStorage.getItem(f==='unified15'?LOCAL_KEY+':unified15':LOCAL_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveLocal(list,f='legacy10') {
  try { localStorage.setItem(f==='unified15'?LOCAL_KEY+':unified15':LOCAL_KEY, JSON.stringify(list.slice(0, 50))); } catch (e) { /* ignore */ }
}

/**
 * 统一的请求出口：把「没联上网」「服务端拒绝」「服务端炸了」分清楚。
 * 返回 { reached, ok, data?, rejected?, status?, msg? }
 */
async function request(path, init, retry = !init.method) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), retry ? 5000 : 9000);
  let r;
  let j;
  try {
    r = await fetch(apiBase() + path, { ...init, signal: controller.signal });
    const text = await r.text();
    try { j = JSON.parse(text); } catch { /* 下方区分网页和非 JSON 错误 */ }
    if (r.ok && !j && text.trimStart().startsWith('<')) {
      return { reached: true, ok: false, status: r.status, msg: '接口返回了网页，请检查榜单服务是否已上线' };
    }
  } catch (e) {
    if (retry) return request(path, init, false);
    return { reached: false, ok: false, msg: controller.signal.aborted ? '连接超时' : '暂时连不上榜单服务' };
  } finally {
    clearTimeout(timer);
  }
  if (retry && [502, 503, 504].includes(r.status)) return request(path, init, false);
  if (r.ok && j && j.ok) return { reached: true, ok: true, data: j };
  // 服务端明确说了不行（验签失败 / 数值不合理 / 限流 / 没绑 KV）
  if (j && j.ok === false) return { reached: true, ok: false, rejected: true, status: r.status, msg: j.msg || '被拒绝' };
  // 拿到的是 HTML 错误页之类的：服务器出问题了，不是玩家没网
  return { reached: true, ok: false, status: r.status, msg: r.ok ? '榜单数据格式异常' : `服务器返回 ${r.status}` };
}

export async function fetchTop(format='legacy10') {
  if(!['legacy10','unified15'].includes(format))return {online:false,top:[],records:[],msg:blocked.msg};
  const res = await request(apiFormat(API,format), { cache: 'no-store' });
  if (verifiedReply(res,format) && Array.isArray(res.data.top)) {
    saveLocal(res.data.top,format);
    return { online: true, top: res.data.top, msg: '' };
  }
  return { online: false, top: localTop(format), msg: res.msg || '榜单数据格式异常' };
}

export async function submitScore(row) {
  const format=fOf(row);if(!format)return blocked;
  if (inOfflineSpace()) return {ok:false,rejected:true,msg:'本机模式不上传成绩或阵容。'};
  // 签的就是发出去的这份，两边永远对得上
  const name = str(row.name, 24).trim();
  if (!name) return { online: false, ok: false, rejected: true, msg: '先填写经理名字，再上传成绩', top: localTop(format) };
  const payload = {
    ...fmtTag(format),
    key: str(row.key, 64),
    name,
    score: int(row.score),
    seasons: int(row.seasons),
    titles: int(row.titles),
    jerseys: int(row.jerseys),
    best: Math.max(0, Math.min(2000, int(row.best))),
  };
  const device = deviceId();
  // 签名字段顺序必须和 functions/api/leaderboard.js 里的 parts 完全一致
  const sig = await sign(sigFields([device, payload.name, payload.score, payload.seasons, payload.titles, payload.jerseys, payload.best],format));
  const res = await request(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...payload, device, sig }),
  });
  if(res.ok&&!verifiedReply(res,format))return {...blocked,msg:'服务端尚未支持十五场分榜'};
  if (verifiedReply(res,format)) {
    saveLocal(res.data.top || [],format);
    return { online: true, ok: true, id: res.data.id, rank: res.data.rank, dup: !!res.data.dup, top: res.data.top || [] };
  }
  if (res.rejected) {
    // 被服务端拒绝：别装成本地已上传，也别假装是网络问题
    return { online: false, ok: false, rejected: true, status: res.status, msg: res.msg, top: localTop(format) };
  }
  // 没联上网：至少在本机看到自己（同一个存档只占一行，别每进一次结算页就多一条）
  const list = localTop(format);
  const mine = { ...payload, id: 'local-' + Date.now(), ts: Date.now() };
  const at = payload.key ? list.findIndex((x) => x.key === payload.key) : -1;
  if (at >= 0) { mine.id = list[at].id; list[at] = mine; }
  else list.push(mine);
  list.sort((a, b) => b.score - a.score);
  saveLocal(list,format);
  return { online: false, ok: false, msg: res.msg, id: mine.id, rank: list.findIndex((x) => x.id === mine.id) + 1, top: list.slice(0, 50) };
}

/** 挑战王朝：前 10 支 */
export async function fetchChallenges(format='legacy10') {
  if(!['legacy10','unified15'].includes(format))return {online:false,top:[],records:[],msg:blocked.msg};
  const res = await request(apiFormat(TEAM_API,format), { cache: 'no-store' });
  if (verifiedReply(res,format) && Array.isArray(res.data.top)) return { online: true, top: res.data.top, msg: '' };
  return { online: false, top: [], msg: res.msg || '榜单数据格式异常' };
}

export async function submitChallenge(entry) {
  const format=fOf(entry);if(!format)return blocked;
  if (inOfflineSpace()) return {ok:false,rejected:true,msg:'本机模式不上传成绩或阵容。'};
  const players = Array.isArray(entry.players) ? entry.players.slice(0, 8) : [];
  const name = str(entry.name, 24).trim();
  if (!name) return { online: false, ok: false, rejected: true, msg: '先填写经理名字，再上传阵容' };
  const payload = {
    ...fmtTag(format),
    key: str(entry.key, 64),
    name,
    seasonNo: int(entry.seasonNo),
    paper: int(entry.paper),
    w: int(entry.w),
    l: int(entry.l),
    champion: !!entry.champion,
    players,
  };
  const device = deviceId();
  const sig = await sign(sigFields([
    device, payload.name, payload.seasonNo, payload.paper, payload.w, payload.l,
    payload.champion ? 1 : 0, players.length, players[0]?.cn || '',
  ],format));
  const res = await request(TEAM_API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...payload, device, sig }),
  });
  if(res.ok&&!verifiedReply(res,format))return {...blocked,msg:'服务端尚未支持十五场分榜'};
  if (verifiedReply(res,format)) {
    return { online: true, ok: true, id: res.data.id, rank: res.data.rank, dup: !!res.data.dup, top: res.data.top || [] };
  }
  return { online: false, ok: false, rejected: !!res.rejected, status: res.status, msg: res.msg, top: [] };
}

/** 挑战战绩：全部 / 某支王朝 */
export async function fetchRecords(teamId, format='legacy10') {
  const url = teamId ? `${RECORD_API}?teamId=${encodeURIComponent(teamId)}` : RECORD_API;
  if(!['legacy10','unified15'].includes(format))return {online:false,top:[],records:[],msg:blocked.msg};
  const res = await request(apiFormat(url,format), { cache: 'no-store' });
  if (verifiedReply(res,format) && Array.isArray(res.data.records)) return { online: true, records: res.data.records, msg: '' };
  return { online: false, records: [], msg: res.msg || '' };
}

export async function submitRecord(row) {
  const format=fOf(row);if(!format)return blocked;
  if (inOfflineSpace()) return {ok:false,rejected:true,msg:'本机模式不上传成绩或阵容。'};
  const by = str(row.by, 24).trim();
  if (!by) return { online: false, ok: false, rejected: true, msg: '先填写经理名字，再上传战绩', id: null };
  const payload = {
    ...fmtTag(format),
    teamId: str(row.teamId, 32),
    teamName: str(row.teamName, 24),
    by,
    lineName: str(row.lineName, 24) || '我的阵容',
    margin: int(row.margin),
    us: int(row.us),
    them: int(row.them),
    paper: int(row.paper),
  };
  const device = deviceId();
  const sig = await sign(sigFields([device, payload.teamId, payload.by, payload.lineName, payload.margin, payload.us, payload.them],format));
  const res = await request(RECORD_API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...payload, device, sig }),
  });
  if (res.ok) return { online: true, ok: true, id: res.data.id };
  return { online: false, ok: false, rejected: !!res.rejected, status: res.status, msg: res.msg, id: null };
}

/** 每日 / 每周种子榜：前 50 条 */
export async function fetchDaily(period, key, format='legacy10') {
  const url = `${SEED_API}?period=${encodeURIComponent(period)}&key=${encodeURIComponent(key)}`;
  if(!['legacy10','unified15'].includes(format))return {online:false,top:[],records:[],msg:blocked.msg};
  const res = await request(apiFormat(url,format), { cache: 'no-store' });
  if (verifiedReply(res,format) && Array.isArray(res.data.top)) return { online: true, top: res.data.top, msg: '' };
  return { online: false, top: [], msg: res.msg || '榜单数据格式异常' };
}

/** 提交一条种子成绩；签名顺序必须和 functions/api/daily.js 一致 */
export async function submitDaily(row) {
  const format=fOf(row);if(!format)return blocked;
  if (inOfflineSpace()) return {ok:false,rejected:true,msg:'本机模式不上传成绩或阵容。'};
  const name = str(row.name, 24).trim();
  if (!name) return { online: false, ok: false, rejected: true, msg: '先填写经理名字，再提交种子榜', rank: 0, top: [] };
  const payload = {
    ...fmtTag(format),
    period: str(row.period, 8),
    key: str(row.key, 16),
    name,
    team: str(row.team, 12),
    score: int(row.score),
    wins: int(row.wins),
    losses: int(row.losses),
    champion: row.champion ? 1 : 0,
    seasons: int(row.seasons),
  };
  const device = deviceId();
  if (payload.period === 'daily' && row.manager) payload.manager = str(row.manager, 12);
  const sig = await sign(sigFields([
    device, payload.period, payload.key, payload.name, payload.team,
    payload.score, payload.wins, payload.losses, payload.champion, payload.seasons,
    ...(payload.manager ? [payload.manager] : []),
  ],format));
  const res = await request(SEED_API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...payload, device, sig }),
  });
  if(res.ok&&!verifiedReply(res,format))return {...blocked,msg:'服务端尚未支持十五场分榜'};
  if (verifiedReply(res,format)) {
    return { online: true, ok: true, id: res.data.id, rank: res.data.rank, dup: !!res.data.dup, top: res.data.top || [] };
  }
  return { online: false, ok: false, rejected: !!res.rejected, status: res.status, msg: res.msg, rank: 0, top: [] };
}

const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
export async function loadBoard(host,format='unified15') {
  host.textContent = '正在连接王朝排行榜…';
  const { top, online, msg } = await fetchTop(format);
  renderBoard(host, { top, online, note: msg,format });
  if (!online) {
    const retry = document.createElement('button');
    retry.className = 'btn btn-outline btn-sm';
    retry.textContent = '重新连接';
    retry.onclick = () => loadBoard(host,format);
    host.append(retry);
  }
}

/** 渲染榜单到容器里。note：拉不到时把真实原因写出来，别一律说成「未联网」 */
export function renderBoard(host, { top, online, highlightId, note,format='legacy10' } = {}) {
  host.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'lb-head';
  const tip = online
    ? '实时 · 全世界同一张榜'
    : (note ? `没拉到榜单（${note}）· 只显示本机记录` : '未联网 · 只显示本机记录');
  head.innerHTML = `<b>王朝排行榜</b><span></span>`;
  head.querySelector('span').textContent = (format==='unified15'?'十五场正式榜':'旧十场历史榜')+' · '+tip;
  const other=document.createElement('button');other.className='btn btn-outline btn-sm';other.textContent=format==='unified15'?'看旧十场历史':'看十五场正式榜';other.onclick=()=>loadBoard(host,format==='unified15'?'legacy10':'unified15');head.append(other);
  host.append(head);

  const list = document.createElement('div');
  list.className = 'lb-list';
  if (!top || !top.length) {
    const empty = document.createElement('p');
    empty.className = 'lb-empty';
    empty.textContent = online ? '已连接，暂时没有上榜成绩。完成标准王朝后会自动上传。' : '本机暂无缓存记录。';
    list.append(empty);
  } else {
    top.slice(0, 50).forEach((row, i) => {
      const el = document.createElement('div');
      el.className = 'lb-row';
      if (highlightId && row.id === highlightId) el.classList.add('is-me');
      el.innerHTML = `
        <span class="lb-rank">${i + 1}</span>
        <b class="lb-name"></b>
        <span class="lb-score">${fmt(row.score)}</span>
        <span class="lb-meta">${row.seasons || 0} 季 · ${row.titles || 0} 冠 · ${row.jerseys || 0} 件</span>`;
      el.querySelector('.lb-name').textContent = row.name || '旧榜未留名';
      list.append(el);
    });
  }
  host.append(list);
}
