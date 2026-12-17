// 赛季中交易窗口：三笔对方主动报价 + 一个买断市场名额。
// 只做一次交易，所以要想清楚缺哪一块。
import { el, toast, rng, shuffle } from '../ui/dom.js';
import { appBar, money, sectionTitle } from '../ui/chrome.js';
import { seasonTeams } from '../data/teams.js';
import { POOL } from '../data/players.js';
import { overallOf } from '../sim/ratings.js';
import { saveState } from '../state.js';
import { maybeRetireJersey, flushHonors } from '../dynasty.js';
import { bumpDex } from '../ui/dex.js';
import { makeFreeAgents } from '../data/rookies.js';
import { renderRumorList } from './social.js';
import { playerFace } from '../ui/photo.js';
import { tradeDiscount } from '../sim/social.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  // 窗口没开（还没打到第 5 场 / 已经用掉 / 常规赛结束）就不让交易
  if (!run.trades.done && !(run.phase === 'season' && run.season.idx >= 5 && run.season.idx < run.season.games.length)) {
    host.innerHTML = '';
    const box = el('div.trade.locked');
    box.append(el('h2', { text: '现在还不是交易窗口' }));
    box.append(el('p', { text: '常规赛打到第 5 场之后，窗口才会开，而且只有一次机会。' }));
    const back = el('button.btn.btn-primary', { text: '回到赛季' });
    back.onclick = () => app.go('season');
    box.append(back);
    host.append(box);
    return;
  }
  if (!run.trades.offers.length) run.trades.offers = buildOffers(run);
  paint(host, app);
}

function buildOffers(run) {
  // 每一季的报价不同：把赛季号拌进种子里
  const r = rng((run.seed ^ 0x7f4a7c15 ^ ((run.seasonNo || 1) * 2654435761)) >>> 0);
  const teams = shuffle(r, seasonTeams(run)).slice(0, 3);
  const offers = [];
  // 锁定的球员不会被挂进任何交易（防手滑把还在培养的人送走）
  const mine = run.roster.filter((p) => !p.locked);
  // 同一名球员不能被两笔报价同时挂成「送出」
  const usedOut = new Set();
  const usedGet = new Set();
  // 报价只从「现在真的在联盟里」的人里挑：还没登场的、退役的都不算
  const retired = new Set(run.retiredIds || []);
  const debut = run.league?.debut || {};
  const season = run.seasonNo || 1;
  const active = POOL.filter((p) => !retired.has(p.id)
    && (debut[p.id] ?? 1) <= season
    && !run.roster.some((x) => x.id === p.id));

  const addOffer = (fromName, fromColor, fromId, get) => {
    const pool = mine.filter((p) => !usedOut.has(p.id));
    if (!pool.length) return false;
    const target = overallOf(get.r) - 5;
    const out = pool.slice().sort((a, b) => Math.abs(overallOf(a.r) - target) - Math.abs(overallOf(b.r) - target))[0];
    if (!out) return false;
    usedOut.add(out.id);
    usedGet.add(get.id);
    offers.push({
      id: 'off' + offers.length,
      fromId,
      fromName,
      fromColor,
      giveId: out.id,
      getPid: get.id,
      getPlayer: get, // 虚拟球员 / 新登场的人不在 POOL 索引里时也能直接用
      delta: Math.round((get.salary - out.price) * 2) / 2,
      accepted: false,
    });
    return true;
  };

  teams.forEach((team) => {
    const tier = (team.off + team.def) / 2;
    const rest = active.filter((p) => !usedGet.has(p.id));
    if (!rest.length) return;
    // 优先找跟这支球队档位接近的人，符合「他缺这个位置 / 他在清工资」的感觉
    const near = rest.filter((p) => Math.abs(overallOf(p.r) - tier) <= 9);
    const cands = near.length ? near : rest;
    addOffer(team.name, team.color, team.id, cands[Math.floor(r() * cands.length)]);
  });

  // 真没人可换（很少见）：用虚拟球员兜底，别让交易市场空着
  if (offers.length < 3) {
    const filler = makeFreeAgents(run, 6);
    for (const p of filler) {
      if (offers.length >= 3) break;
      if (retired.has(p.id) || usedGet.has(p.id) || run.roster.some((x) => x.id === p.id)) continue;
      addOffer('联盟新面孔', '#5a6b7d', 'fa', p);
    }
  }
  return offers;
}

/** 报价里「得到」的那个人：真实球员从池子里找，虚拟球员直接用对象 */
export function offerPlayer(o) {
  if (!o) return null;
  if (o.getPlayer) return o.getPlayer;
  return POOL.find((p) => p.id === o.getPid) || null;
}

/** 回应流言后的谈判折扣：对方承担一部分薪资，换进来的人按折后薪资计 */
export function applyRumorDiscount(run) {
  const d = tradeDiscount(run);
  for (const o of run.trades?.offers || []) {
    const outP = run.roster.find((p) => p.id === o.giveId);
    const getP = offerPlayer(o);
    if (!outP || !getP) continue;
    o.discount = d;
    o.getSalary = Math.round(getP.salary * (1 - d) * 10) / 10;
    o.delta = Math.round((o.getSalary - outP.price) * 10) / 10;
  }
}

function paint(host, app) {
  const run = app.state;
  host.innerHTML = '';
  flushHonors(run);
  applyRumorDiscount(run);
  host.append(appBar(run, {
    step: '交易窗口',
    right: [],
    onExit: () => { saveState(run); app.go('season'); },
    exit: {
      label: '回赛季',
      title: '先不谈了？',
      body: '窗口会一直开到常规赛结束，随时可以从赛程页再进来。',
      cancel: '再看看',
      confirm: '回赛季',
    },
  }));

  const wrap = el('div.trade');
  const head = el('div.tr-head');
  head.append(el('p.eyebrow', { html: '<i></i>交易截止日' }));
  head.append(el('h1', { text: '交易市场' }));
  head.append(el('p.sub', { text: '常规赛结束前可完成一笔交易。' }));
  wrap.append(head);

  if (run.trades.done) {
    const done = el('div.tr-done');
    done.append(el('h3', { text: '今年的交易已经用完了' }));
    done.append(el('p', { text: '下一次再动阵容，就是下一个赛季。' }));
    const b = el('button.btn.btn-primary', { text: '回到赛季' });
    b.onclick = () => { saveState(run); app.go('season'); };
    done.append(b);
    wrap.append(done);
    host.append(wrap);
    return;
  }

  const offers = el('div.offers');
  for (const o of run.trades.offers) {
    const outP = run.roster.find((p) => p.id === o.giveId);
    const getP = offerPlayer(o);
    if (!outP || !getP) continue;
    const { card, btn } = tradeCard(run, o, outP, getP);
    btn.onclick = () => {
      const out = run.roster.find((p) => p.id === outP.id);
      if (out) maybeRetireJersey(run, out);
      // 换进来的人也要有王朝字段（年龄/合同/队史），否则他会是个不会老的幽灵球员
      const r = rng((run.seed ^ hashId(getP.id)) >>> 0);
      const effSalary = o.getSalary ?? getP.salary;
      const incoming = {
        ...getP,
        r: { ...getP.r },
        price: effSalary,
        salary: effSalary,
        traded: true,
        age: 22 + Math.floor(r() * 9),
        contract: 3,
        teamSeasons: 0,
        teamPts: 0,
        teamTitles: 0,
        peakOvr: overallOf(getP.r),
        slotIndex: null,
        slot: getP.pos,
        role: null,
      };
      run.roster = run.roster.map((p) => (p.id === outP.id ? incoming : p));
      // 换人后如果他在首发里，保持 id 不变？id 变了要修阵容
      run.lineup.starters = run.lineup.starters.map((id) => (id === outP.id ? getP.id : id));
      run.lineup.bench = run.lineup.bench.map((id) => (id === outP.id ? getP.id : id));
      run.cap = Math.round((run.cap - o.delta) * 10) / 10;
      run.trades.done = true;
      run.trades.bought = [getP.id];
      bumpDex(run, getP.id);
      saveState(run);
      toast(`交易完成：${getP.cn} 加入`, 'good');
      // 回赛季，不要回阵容页——那边会重新生成赛程，等于常规赛重来
      app.go('season');
    };
    offers.append(card);
  }
  wrap.append(sectionTitle('球队报价', offers.childElementCount + ' 份'));
  wrap.append(offers);

  // 买断市场
  wrap.append(buyoutSection(run, app));

  const rumors = el('section.tr-rumors');
  rumors.append(sectionTitle('流言与回应', '可信度越高，回应涨粉越多。回应不占交易机会；回应后本季交易对方承担 8% 薪资（占 1 次发帖额度）。'));
  const rumorBox = el('div.soc-rumors');
  renderRumorList(rumorBox, run, run.trades.offers, () => paint(host, app));
  rumors.append(rumorBox);
  wrap.append(rumors);

  // 三份报价都谈不成的时候，得让人一眼看到出路
  const locked = run.roster.filter((p) => p.locked);
  if (locked.length) {
    const lockNote = el('div.tr-locked');
    lockNote.append(el('i', { text: '🔒' }));
    lockNote.append(el('b', { text: `${locked.length} 人已锁定` }));
    lockNote.append(el('span', { text: '锁定的人不会出现在任何报价里。要放开就去阵容页点一下解锁。' }));
    wrap.append(lockNote);
  }

  const allBlocked = run.trades.offers.every((o) => run.cap - o.delta < 0);
  if (allBlocked || !run.trades.offers.length) {
    const allGain = run.trades.offers.length && run.trades.offers.every((o) => o.delta > 0);
    const allLocked = run.roster.every((p) => p.locked);
    const note = el('div.tr-blocked');
    note.append(el('b', {
      text: allLocked ? '全队都锁定了，没人能动' : (run.trades.offers.length ? '今年没有能谈成的交易' : '今年没人来问价'),
    }));
    note.append(el('p', {
      text: allLocked
        ? '想交易的话，先去阵容页把要送走的人解锁（交易锁定那一排）。'
        : !run.trades.offers.length
          ? '没有合适的报价。直接回赛季接着打，窗口会一直开到常规赛结束。'
          : allGain
            ? '三份报价都要多加钱，工资帽已经不够了。不做交易也完全没问题——直接回赛季接着打。'
            : '这几笔交易都会让工资帽爆掉，做不了。直接回赛季接着打。',
    }));
    wrap.append(note);
  }

  const foot = el('div.tr-foot');
  const skip = el('button.btn.btn-primary.btn-xl', { text: '不做交易，回赛季' });
  skip.onclick = () => { saveState(run); app.go('season'); };
  foot.append(skip);
  if (!run.trades.done) {
    foot.append(el('span.tr-foot-hint', { text: '跳过不会用掉窗口，想交易随时可以回来。' }));
  }
  wrap.append(foot);
  host.append(wrap);
}

function buyoutSection(run, app) {
  const r = rng((run.seed ^ 0x1f83d9ab) >>> 0);
  const debut = run.league?.debut || {};
  const season = run.seasonNo || 1;
  const pool = POOL.filter((p) => !(run.retiredIds || []).includes(p.id)
    && (debut[p.id] ?? 1) <= season
    && !run.roster.some((x) => x.id === p.id)
    && p.salary <= run.cap + 8);
  const picks = shuffle(r, pool).slice(0, 2);
  const sec = el('section.tr-buyout');
  sec.append(sectionTitle('买断市场', '被裁掉的老将，价格便宜，能力不一定差。签一个等于换掉队里最弱的那位。'));
  const row = el('div.buyout-row');
  // 买断也要绕开锁定的人：只从没锁的人里挑最弱的送走
  // 只从没锁的人里挑最弱的；全队都锁了就不给买断（不能绕过锁定）
  const weakest = run.roster.filter((p) => !p.locked).sort((a, b) => overallOf(a.r) - overallOf(b.r))[0] || null;
  if (!weakest) {
    const box = el('div.buyout-row');
    box.append(el('span.bu-note', { text: '全队都锁定了，买断市场也不动你的人。要签就先解锁。' }));
    return box;
  }

  for (const p of picks) {
    const delta = Math.round((p.salary - (weakest ? weakest.price : 0)) * 2) / 2;
    const bad = run.cap - delta < 0;
    const card = el('div.buyout-card');
    card.append(playerFace(p, { cls: 'buyout-face', num: false }));
    card.append(el('b', { text: p.pos + ' · ' + p.cn }));
    card.append(el('span.bo-meta', { text: `综合 ${Math.round(overallOf(p.r) * 10) / 10} · $${money(p.salary)}M` }));

    card.append(el('span.bo-cut', { text: '替换 ' + weakest.cn }));
    const btn = el('button.btn.btn-outline.btn-sm', { text: bad ? '空间不足' : '签下' });
    btn.disabled = bad || run.trades.done;
    btn.onclick = () => {
      if (!weakest) return;
      // 买断签进来的人也要有王朝字段，否则进休赛期会变成「不会老的幽灵球员」
      const br = rng((run.seed ^ hashId(p.id)) >>> 0);
      const incoming = {
        ...p,
        r: { ...p.r },
        price: p.salary,
        bought: true,
        age: 22 + Math.floor(br() * 9),
        contract: 3,
        teamSeasons: 0,
        teamPts: 0,
        teamTitles: 0,
        peakOvr: overallOf(p.r),
        slotIndex: null,
        slot: p.pos,
        role: null,
      };
      run.roster = run.roster.map((x) => (x.id === weakest.id ? incoming : x));
      run.lineup.starters = run.lineup.starters.map((id) => (id === weakest.id ? p.id : id));
      run.lineup.bench = run.lineup.bench.map((id) => (id === weakest.id ? p.id : id));
      run.cap = Math.round((run.cap - delta) * 10) / 10;
      run.trades.done = true;
      run.trades.bought = [p.id];
      bumpDex(run, p.id);
      saveState(run);
      toast(`${p.cn} 加入，${weakest.cn} 离队`, 'good');
      app.go('season');
    };
    card.append(btn);
    row.append(card);
  }
  if (!picks.length) row.append(el('p.off-empty', { text: '暂无符合预算的球员' }));
  sec.append(row);
  return sec;
}

export function tradeCard(run, o, outP, getP) {
  const card = el('article.offer');
  card.style.setProperty('--from', o.fromColor || 'var(--amber)');
  const change = o.delta ? (o.delta > 0 ? '增加' : '节省') + ' $' + money(Math.abs(o.delta)) + 'M' : '薪资不变';
  card.append(el('div.of-top', {}, [
    el('span.of-team', { text: o.fromName }),
    el('strong.of-delta' + (o.delta > 0 ? '.neg' : '.pos'), { text: change }),
  ]));
  const salary = o.getSalary ?? getP.salary;
  card.append(el('div.of-swap', {}, [
    playerMini(outP, '送出', 'out'),
    el('div.of-arrow', { text: '⇄' }),
    playerMini(getP, '换入', 'in', salary),
  ]));
  if (o.discount) card.append(el('p.of-note', { text: '对方承担 ' + Math.round(o.discount * 100) + '% 薪资，已计入报价' }));
  const left = Math.round((run.cap - o.delta) * 10) / 10;
  const btn = el('button.btn.btn-primary', { text: run.trades.done ? '交易已用完' : left < 0 ? '空间不足' : '接受交易' });
  btn.disabled = run.trades.done || left < 0;
  card.append(el('div.of-decision', {}, [
    el('span', { text: (left < 0 ? '还差 $' : '交易后剩 $') + money(Math.abs(left)) + 'M' }), btn,
  ]));
  return { card, btn };
}

function playerMini(p, label, kind, salary = p.price ?? p.salary) {
  const box = el('div.pmini.' + kind);
  box.append(el('span.pm-label', { text: label + ' · ' + p.pos }));
  box.append(playerFace(p, { cls: 'swap-face', num: false }));
  box.append(el('b', { text: p.cn }));
  box.append(el('span.pm-meta', { text: '综合 ' + Math.round(overallOf(p.r)) + ' · $' + money(salary) + 'M' }));
  return box;
}

/* ---------- 小工具 ---------- */

function hashId(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export { buildOffers };
