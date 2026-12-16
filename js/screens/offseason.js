// 休赛期向导：老化 → 续约 → 选秀 → 补位 → 交易 → 开始下一季
import { hashStr } from '../ui/hash.js';
import { el, toast, rng, clamp, modal } from '../ui/dom.js';
import { appBar, money, sectionTitle } from '../ui/chrome.js';
import { playerFace } from '../ui/photo.js';
import { POOL } from '../data/players.js';
import { overallOf, teamProfile } from '../sim/ratings.js';
import { saveState, ROSTER_SIZE } from '../state.js';
import { buildOffers, offerPlayer, applyRumorDiscount } from './trade.js';
import { makeWalkOn } from '../data/rookies.js';
import { bumpDex } from '../ui/dex.js';
import { marketSummary, capLimit } from '../sim/social.js';
import {
  resign, release, signPlayer, startNextSeason, canStartSeason, recomputeCap, refreshLineup,
  renewalQuote, nextCap, marketMul,
  maybeRetireJersey, legacyScore, JERSEY_THRESHOLD, endDynasty, DYNASTY_MAX_SEASONS, flushHonors,
} from '../dynasty.js';


const SCOUT_TIERS = [
  { id: 'phys', cost: 3, spread: 8, acc: 0.6, name: '体测', desc: '三项区间 ±8' },
  { id: 'scrim', cost: 9, spread: 4, acc: 0.78, name: '对抗赛', desc: '区间 ±4 + 性格' },
  // 跟训很贵（20M 工资帽，赌错基本等于错过三年夺冠窗口），所以它得真的准
  { id: 'camp', cost: 20, spread: 2, acc: 0.94, name: '跟训', desc: '区间 ±2 + 球探态度' },
];
const PERSONAS = ['训练狂', '比赛型选手', '沉默寡言', '体能怪', '玻璃体质', '吃饼型', '要球权'];
const DEV_LABEL = (g) => (g >= 1.9 ? '晚熟（还能长）' : g >= 1.25 ? '正常发育' : '已定型');

/** 买一份报告：真实能力之外的噪声，永远不含上限 */
function makeReport(run, p, tier) {
  const r = rng((run.seed ^ hashStr(p.id) ^ (tier.cost * 7919)) >>> 0);
  const truth = !!p.phenom;
  // 命中率：越高档越准，但最高档也会撒谎（15% 的假货会被鉴定成「确信」）
  const verdictReal = r() < tier.acc ? truth : !truth;
  const noisy = (v) => Math.round(clamp(v + (r() - 0.5) * 2 * tier.spread, 25, 99));
  return {
    tier: tier.id,
    cost: tier.cost,
    verdict: verdictReal ? 'real' : 'flat',
    phys: noisy(p.r.phys),
    clutch: noisy(p.r.clutch),
    skill: noisy((p.r.off + p.r.play) / 2),
    dev: DEV_LABEL(p.growth || 1.5),
    persona: tier.cost >= 9 ? PERSONAS[Math.floor(r() * PERSONAS.length)] : null,
    confident: tier.cost >= 20 ? (verdictReal ? '确信' : '存疑') : null,
    spread: tier.spread,
  };
}

const STEPS = [
  { id: 'summary', label: '老化' },
  { id: 'resign', label: '续约' },
  { id: 'draft', label: '选秀' },
  { id: 'fill', label: '补位' },
  { id: 'trade', label: '交易' },
  { id: 'ready', label: '开赛' },
];

export function render(host, app) {
  const run = app.state;
  if (!run || !run.offseason) { app.go(run ? 'result' : 'title'); return; }
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  const off = run.offseason;
  if (host.dataset.step !== off.step) {
    host.scrollTop = 0;
    window.scrollTo(0, 0);
    host.dataset.step = off.step;
  }
  host.innerHTML = '';
  // 有人刚入选穹顶（退役/裁员/交易都算），在这第一时间告诉你
  const honors = flushHonors(run);

  host.append(appBar(run, {
    step: `休赛期 · 第 ${off.seasonNo} / ${DYNASTY_MAX_SEASONS} 季结束`,
    right: [
      { label: '球队社媒', onClick: () => { saveState(run); app.go('social'); } },
    ],
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const wrap = el('div.offseason');
  if (off.step === 'summary') wrap.append(head(run));
  wrap.append(stepBar(run, off, host, app));
  wrap.append(body(run, off, host, app));
  host.append(wrap);
  host.append(footer(run, off, host, app));
  if (honors.length) honorsCeremony(host, honors);
}

function head(run) {
  const h = el('div.off-head');
  const last = run.history?.[run.history.length - 1];
  h.append(el('p.eyebrow', { html: '<i></i>休赛期' }));
  h.append(el('h1', { text: last?.champion ? '举起奖杯之后' : '赛季结束了' }));
  const c = run.career || { w: 0, l: 0, titles: 0, seasons: 1 };
  const resultText = last ? (last.result || (last.champion ? '总冠军' : last.eliminated ? '止步季后赛' : '赛季结束')) : '';
  h.append(el('p.sub', {
    text: `第 ${run.seasonNo || 1} 季：${last ? `${last.w}-${last.l}，${resultText}` : ''}。王朝累计 ${c.w}-${c.l}，${c.titles} 座奖杯。` +
      (run.seasonNo >= DYNASTY_MAX_SEASONS ? '最后一个休赛期。结算只计已退役球衣，留队球员不计分。' : `本局共 ${DYNASTY_MAX_SEASONS} 季。`),
  }));
  return h;
}

function stepBar(run, off, host, app) {
  const bar = el('div.off-steps');
  const idx = STEPS.findIndex((s) => s.id === off.step);
  STEPS.forEach((s, i) => {
    const chip = el('button.off-step' + (i === idx ? '.is-now' : '') + (i < idx ? '.is-done' : ''));
    if (i === idx) chip.setAttribute('aria-current', 'step');
    const last = s.id === 'ready' && run.seasonNo >= DYNASTY_MAX_SEASONS;
    chip.append(el('span', { text: last ? '收官' : s.label }));
    chip.onclick = () => { off.step = s.id; saveState(run); paint(host, app); };
    bar.append(chip);
  });
  return bar;
}

function body(run, off, host, app) {
  const box = el('div.off-body');
  switch (off.step) {
    case 'summary': box.append(summaryStep(run, off)); break;
    case 'resign': box.append(resignStep(run, off, host, app)); break;
    case 'draft': box.append(draftStep(run, off, host, app)); break;
    case 'fill': box.append(fillStep(run, off, host, app)); break;
    case 'trade': box.append(tradeStep(run, off, host, app)); break;
    default: box.append(readyStep(run, off));
  }
  return box;
}

function summaryStep(run, off) {
  const sec = el('section.off-sec');

  // 先报喜：这个夏天谁上了穹顶
  if (off.honored && off.honored.length) {
    const rafters = el('div.rafters-banner');
    for (const j of off.honored) {
      const card = el('div.rafters-card');
      card.append(el('span.rb-num', { text: `#${j.num}` }));
      const txt = el('div.rb-text');
      txt.append(el('b', { text: j.cn }));
      txt.append(el('span', {
        text: `效力 ${j.seasons} 季 · ${j.titles} 冠 · 队史 ${j.pts} 分 · 巅峰 ${j.peak}`,
      }));
      card.append(txt);
      card.append(el('em.rb-tag', { text: '球衣退役' }));
      rafters.append(card);
    }
    sec.append(rafters);
  }

  sec.append(sectionTitle('这个夏天，每个人都老了一岁', '26 岁前还在长，30 岁后开始掉，33 岁往后随时可能退役。'));

  // 上季个人荣誉（MVP / 最佳阵容 / 全明星）
  if (off.awards && off.awards.length) {
    const box = el('div.off-awards');
    box.append(el('b', { text: '上季个人荣誉' }));
    const row = el('div.oa-row');
    for (const a of off.awards) {
      const chip = el('span' + (a.kind === 'mvp' ? '.is-mvp' : a.kind === 'fmvp' ? '.is-fmvp' : ''));
      chip.append(el('i', { text: a.kind === 'mvp' ? '🏆' : a.kind === 'fmvp' ? '👑' : '⭐' }));
      chip.append(el('b', { text: a.cn }));
      chip.append(el('em', { text: a.label }));
      row.append(chip);
    }
    box.append(row);
    sec.append(box);
  }

  // 这一季刚在联盟登场的新面孔
  if (off.entrants && off.entrants.length) {
    const box = el('div.off-entrants');
    box.append(el('b', { text: `下季新登场 ${off.entrants.length} 人` }));
    const row = el('div.oe-row');
    for (const p of off.entrants) {
      row.append(el('span', { text: `${p.pos} ${p.cn} ${p.overall}` }));
    }
    box.append(row);
    sec.append(box);
  }
  const list = el('div.off-list');
  for (const a of off.aged) {
    const row = el('div.off-row' + (a.retire ? '.is-retire' : ''));
    row.append(el('span.of-pos', { text: a.pos }));
    row.append(el('b', { text: a.cn }));
    row.append(el('span.of-age', { text: `${a.age} 岁 · 第 ${a.seasons || 1} 季` }));
    const d = Math.round((a.after - a.before) * 10) / 10;
    row.append(el('span.of-delta' + (d >= 0 ? '.up' : '.down'), { text: `${d >= 0 ? '+' : ''}${d}` }));
    row.append(el('span.of-ovr', { text: `${a.before.toFixed(1)} → ${a.after.toFixed(1)}` }));
    if (a.retire) row.append(el('em.of-tag', { text: '退役' }));
    else if (a.contract <= 0) row.append(el('em.of-tag.warn', { text: '合同到期' }));
    list.append(row);
  }
  if (off.retired.length) {
    list.append(el('p.off-note', { text: `退役 ${off.retired.length} 人。名单还剩 ${run.roster.length} 个，得补人。` }));
  }
  sec.append(list);
  sec.append(el('p.off-note', {
    text: `挂上穹顶的门槛是队史评分 ${JERSEY_THRESHOLD}：冠军最重，其次是效力年限和队史总得分。`,
  }));
  return sec;
}

function resignStep(run, off, host, app) {
  const sec = el('section.off-sec');
  const exp = (run.roster || []).filter((p) => off.expiring.includes(p.id));
  const quotes = exp.map(p => renewalQuote(run, p));
  const leftAll = Math.round((run.cap - quotes.reduce((s, q) => s + q.delta, 0)) * 10) / 10;
  sec.append(el('h2.market-title', {}, ['合同续约', el('small', { text: exp.length + ' 人到期' })]));
  if (!exp.length) {
    sec.append(el('p.off-empty', { text: '所有合同已处理' }));
    return sec;
  }
  sec.append(overCapBar(run, off, host, app));
  sec.append(el('p.renew-all', { text: `全部续约后${leftAll < 0 ? '超帽' : '剩余'} $${money(Math.abs(leftAll))}M` }));
  exp.forEach((p, i) => {
    const { price, left } = quotes[i];
    const row = playerRow(p, 'div');
    const actions = el('div.renew-actions');
    actions.append(el('span', { text: `原薪 $${money(p.price || 0)}M` }),
      el('strong', { text: `续约 $${money(price)}M` }));
    const yes = el('button.renew-yes', { 'aria-label': '续约' + p.cn, text: left < 0 && !off.overCap ? '差 $' + money(-left) + 'M' : '续约' });
    yes.disabled = left < 0 && !off.overCap;
    yes.onclick = () => {
      const r = resign(run, p.id, 3, { overCap: !!off.overCap });
      if (!r.ok) { toast(r.msg, 'bad'); return; }
      saveState(run);
      paint(host, app);
    };
    const no = el('button.renew-no', { 'aria-label': '放走' + p.cn, text: '放走' });
    no.onclick = () => modal({
      title: '放走' + p.cn + '？',
      body: '这会空出一个名额，需要通过选秀或补位重新填满。',
      actions: [{ label: '取消' }, { label: '确认放走', kind: 'btn-primary', onClick: () => {
        release(run, p.id);
        saveState(run);
        paint(host, app);
      } }],
    });
    actions.append(no, yes);
    row.append(actions);
    sec.append(row);
  });
  return sec;
}

function playerRow(p, tag, status = '') {
  const rating = Math.round(p.overall);
  const row = el(tag + '.market-player');
  const info = el('div.market-bio', {}, [
    el('b', { text: p.cn }), el('span', { text: `${p.pos} · ${p.age} 岁` }),
  ]);
  if (status) info.append(el('small', { text: status }));
  row.append(playerFace(p, { cls: 'market-face', num: false }), info,
    el('div.market-rating', {}, [el('b', { text: rating })]));
  if (rating >= 95) row.classList.add('is-legend');
  return row;
}

function overCapBar(run, off, host, app) {
  const bar = el('div.market-switch');
  const forecast = nextCap(run);
  const box = el('button', { role: 'switch', 'aria-checked': String(!!off.overCap), text: '超帽签约' });
  box.onclick = () => {
    off.overCap = !off.overCap;
    saveState(run);
    paint(host, app);
  };
  bar.append(box);
  if (forecast.tax || off.overCap) {
    bar.append(el('small', { text: `超帽计税 50% · 下季工资帽预计 $${money(forecast.limit)}M` }));
  }
  return bar;
}

function draftStep(run, off, host, app) {
  const sec = el('section.off-sec');
  // 上季排名越差，签位越靠前（16 队：倒数第一拿状元）
  const pickNo = Math.max(1, Math.min(16, 17 - (run.season.seed || 8)));
  const full = run.roster.length >= ROSTER_SIZE;
  const weakest = full ? run.roster.slice().sort((a, b) => a.overall - b.overall)[0] : null;
  sec.append(sectionTitle('选秀大会', `你手里还有 ${off.picksLeft || 0} 个签（上季排第 ${run.season.seed || '?'} 种子，按倒序拿第 ${pickNo} 顺位）。新秀按新秀合同打 6.5 折，25 岁前每年还在涨。${full ? '名单满了，选谁就要裁掉最弱的一个。' : ''}`));
  if (!off.picksLeft) {
    sec.append(el('p.off-empty', { text: '今年的签已经用完了。' }));
    return sec;
  }
  const list = el('div.draft-list');
  const rookies = (off.rookies || []).slice(0, 6);
  // 球探标记的人初始评分往往很低，排不进前六——单独摆出来，给不赌的机会
  for (const ph of (off.rookies || [])) {
    if (ph.scout === 'phenom' && !rookies.includes(ph)) rookies.push(ph);
  }
  for (const p of rookies) {
    const flagged = p.scout === 'phenom';
    // 被标记的卡片里要放「买报告」按钮，所以用 div 而不是 button（按钮不能嵌套）
    const card = flagged ? el('div.draft-card.is-phenom') : el('button.draft-card');
    const top = el('div.dc-top');
    top.append(playerFace(p, { cls: 'rookie-face', num: false }));
    top.append(el('span.of-pos', { text: p.pos }));
    top.append(el('b', { text: p.cn }));
    top.append(el('span.dc-ovr', { text: String(Math.round(p.overall)) }));
    card.append(top);
    const money2 = money(Math.round(p.salary * 0.65 * 2) / 2);
    const reports = run.scoutReports || (run.scoutReports = {});
    const rep = reports[p.id];
    if (!flagged) {
      card.append(el('span.dc-meta', {
        text: `${p.age} 岁 · 新秀合同 $${money2}M（市价 $${money(p.salary)}M） · ${p.traits.join(' / ') || '没有标签'}${full && weakest ? ` · 顶掉 ${weakest.cn}` : ''}`,
      }));
    } else {
      card.append(el('span.dc-meta', {
        text: `${p.age} 岁 · 新秀合同 $${money2}M · 球探只给了个标签：天选之子（报告只测现在，测不出上限）${full && weakest ? ` · 顶掉 ${weakest.cn}` : ''}`,
      }));
      if (rep) {
        // 报告：只有当前能力和发育档位，永远没有「上限」
        const pg = el('div.dc-report-detail');
        pg.append(el('b', { text: `球探报告 · ${(SCOUT_TIERS.find((t) => t.id === rep.tier) || {}).name || '体测'}` }));
        pg.append(el('span', {
          text: `身体 ${rep.phys} ±${rep.spread} · 关键球 ${rep.clutch} ±${rep.spread} · 技术 ${rep.skill} ±${rep.spread}`,
        }));
        pg.append(el('span', { text: `发育：${rep.dev}${rep.persona ? ` · 性格：${rep.persona}` : ''}${rep.confident ? ` · 球探：${rep.confident}` : ''}` }));
        pg.append(el('em' + (rep.verdict === 'real' ? '.good' : ''), {
          text: rep.verdict === 'real' ? '球探倾向：身体条件很特别' : '球探倾向：没什么特别的',
        }));
        if (rep.cost < 20) pg.append(el('i', { text: '报告只能提高命中率，永远不是答案。' }));
        card.append(pg);
      }
      const report = el('span.dc-report');
      for (const tier of SCOUT_TIERS) {
        if (rep && rep.cost >= tier.cost) continue; // 已买过的档不重复买
        const buy = el('button.btn.btn-ghost.btn-sm', {
          text: rep ? `升级到${tier.name} $${tier.cost}M` : `${tier.name} $${tier.cost}M`,
        });
        const extra = Math.max(0, tier.cost - (rep ? rep.cost : 0));
        buy.disabled = run.cap - extra < 0;
        buy.title = tier.desc;
        buy.onclick = (ev) => {
          ev.stopPropagation();
          if (run.cap - extra < 0) { toast(`工资帽只剩 $${money(run.cap)}M，买不起`, 'bad'); return; }
          run.scoutSpend = Math.round(((run.scoutSpend || 0) + extra) * 10) / 10;
          reports[p.id] = makeReport(run, p, tier);
          recomputeCap(run);
          saveState(run);
          toast(`球探报告到手（${tier.name}），花了 $${extra}M 工资帽`, 'good');
          paint(host, app);
        };
        report.append(buy);
      }
      card.append(report);
      // 侦察费是花掉的工资帽，不会因为你最后没签他而退
      if (rep) card.append(el('span.dc-fee-note', { text: '侦察费已扣工资帽，签不签都不退。' }));
    }
    card.onclick = () => {
      const res = signPlayer(run, p, { rookie: true, replace: full, overCap: !!off.overCap });
      if (!res.ok) { toast(res.msg, 'bad'); return; }
      toast(res.cut ? `${p.cn} 加入，${res.cut.cn} 被裁` : `${p.cn} 加入球队`, 'good');
      saveState(run);
      // 还有签位就留在选秀这步，别逼人再点回来
      off.step = (off.picksLeft || 0) > 0 && run.roster.length < ROSTER_SIZE ? 'draft' : 'fill';
      paint(host, app);
    };
    list.append(card);
  }
  sec.append(list);
  return sec;
}

function fillStep(run, off, host, app) {
  const sec = el('section.off-sec');
  const need = ROSTER_SIZE - run.roster.length;
  sec.append(el('h2.market-title', { text: '自由球员' }));
  if (need <= 0) {
    sec.append(el('p.off-empty', { text: '八个人齐了。' }));
    return sec;
  }
  const market = marketSummary(run);
  const controls = overCapBar(run, off, host, app);
  controls.prepend(el('span', { text: market.tier.name + (market.discount ? ' · 签约价已减 ' + Math.round(market.discount * 100) + '%' : '') }));
  sec.append(controls);
  const faPrice = (p) => Math.round(p.salary * marketMul(run) * (1 - market.discount) * 2) / 2;
  const list = el('div.market-list');
  const visibleFa = [
    ...(off.fa || []).filter((p) => p.marketStar),
    ...(off.fa || []).filter((p) => !p.marketStar),
  ].slice(0, 6);
  for (const p of visibleFa) {
    const price = faPrice(p);
    const gap = Math.round((price - run.cap) * 10) / 10;
    const card = playerRow(p, 'button', p.marketStar ? '★ 球星来投' : p.freshEntrant ? '本季新登场' : '');
    const values = card.lastElementChild;
    values.append(el('span', { text: `$${money(price)}M` }));
    if (gap > 0) values.append(el('small', { text: (off.overCap ? '超帽 ' : '差 ') + '$' + money(gap) + 'M' }));
    card.onclick = () => {
      if (gap > 0 && !off.overCap) {
        const bar = host.querySelector('.off-bar');
        bar.querySelector('.market-alert')?.remove();
        const alert = el('div.market-alert', { role: 'status' }, [
          el('span', { text: `还差 $${money(gap)}M` }),
          el('button', { text: '开启超帽', onclick: () => controls.querySelector('button').click() }),
        ]);
        bar.prepend(alert);
        list.querySelector('.is-selected')?.classList.remove('is-selected');
        card.classList.add('is-selected');
        return;
      }
      const res = signPlayer(run, p, { overCap: !!off.overCap });
      if (!res.ok) { toast(res.msg, 'bad'); return; }
      toast(`${p.cn} 签约`, 'good');
      saveState(run);
      paint(host, app);
    };
    list.append(card);
  }
  sec.append(list);

  // 兜底：钱花光了也得能把名单凑满，不然开不了下一季
  const walk = el('div.walkon-box');
  walk.append(el('b', { text: '钱花光了？签落选秀凑数' }));
  walk.append(el('p', { text: '$0 合同、综合 60，不占工资帽。练得出来算你赚，练不出来至少能开季。' }));
  const row = el('div.wo-row');
  const POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];
  for (const pos of POS5) {
    const b = el('button.btn.btn-outline.btn-sm', { text: `${pos} · 落选秀` });
    b.onclick = () => {
      const p = makeWalkOn(run, pos);
      const res = signPlayer(run, p, { walkOn: true });
      if (!res.ok) { toast(res.msg, 'bad'); return; }
      toast(`${p.cn}（综合 60）加入，合同 $0`, 'good');
      saveState(run);
      paint(host, app);
    };
    row.append(b);
  }
  walk.append(row);
  sec.append(walk);
  return sec;
}

function tradeStep(run, off, host, app) {
  const sec = el('section.off-sec');
  sec.append(sectionTitle('交易市场', '休赛期只有一笔。换进来的人要能补上你缺的那块。'));
  if (!run.trades.offers.length) run.trades.offers = buildOffers(run);

  applyRumorDiscount(run);
  const list = el('div.off-trades');
  if (run.trades.offers.some(o => o.discount)) sec.append(el('p.off-note', { text: '社媒回应生效 · 对方承担 8% 薪资，报价已更新' }));
  for (const o of run.trades.offers) {
    const outP = run.roster.find((p) => p.id === o.giveId);
    const getP = offerPlayer(o);
    if (!outP || !getP) continue;
    const card = el('div.off-trade');
    const line = el('div.ot-line');
    line.append(el('b', { text: outP.cn }));
    line.append(el('span', { text: '⇄' }));
    line.append(el('b', { text: getP.cn }));
    card.append(line);
    card.append(el('span.ot-meta', {
      text: `${o.fromName} · 综合 ${Math.round(outP.overall)} → ${Math.round(overallOf(getP.r))} · 工资 ${o.delta > 0 ? '多花' : '省下'} $${money(Math.abs(o.delta))}M`,
    }));
    const btn = el('button.btn.btn-outline.btn-sm', { text: run.trades.done ? '已经用掉' : '接受' });
    btn.disabled = run.trades.done || run.cap - o.delta < 0;
    btn.onclick = () => {
      const aging = 24 + (o.getPid.length % 8);
      const out = run.roster.find((p) => p.id === outP.id);
      if (out) maybeRetireJersey(run, out);
      run.roster = run.roster.map((p) => (p.id === outP.id
        ? {
          ...getP, r: { ...getP.r }, price: o.getSalary ?? getP.salary, contract: 3, age: aging,
          slotIndex: null, slot: getP.pos, role: null,
          teamSeasons: 0, teamPts: 0, teamTitles: 0, peakOvr: overallOf(getP.r),
        }
        : p));
      run.trades.done = true;
      run.trades.bought = [getP.id];
      bumpDex(run, getP.id);
      recomputeCap(run);
      refreshLineup(run);
      saveState(run);
      toast(`${getP.cn} 加入`, 'good');
      paint(host, app);
    };
    card.append(btn);
    list.append(card);
  }
  if (!list.children.length) list.append(el('p.off-empty', { text: '今年没有合适的报价。' }));
  sec.append(list);
  return sec;
}

function readyStep(run, off) {
  const sec = el('section.off-sec');
  const ending = run.seasonNo >= DYNASTY_MAX_SEASONS;
  sec.append(ending
    ? sectionTitle('王朝收官', '结算只计已经升上穹顶的退役球衣。')
    : sectionTitle('准备好开下一季了吗', `第 ${(run.seasonNo || 1) + 1} 季，常规赛十场。`));
  if (ending) {
    sec.append(el('p.off-note', { text: '可以直接收官，不必补满名单。' }));
    return sec;
  }

  // 纸面实力对比：让玩家知道这个夏天是赚了还是亏了
  const now = Math.round(teamProfile(run).overall * 10) / 10;
  const before = run.paperBefore ?? now;
  const d = Math.round((now - before) * 10) / 10;
  const panel = el('div.paper-panel');
  const cell = (label, val) => {
    const c = el('div.pp-cell');
    c.append(el('span', { text: label }));
    c.append(el('b', { text: String(val) }));
    return c;
  };
  panel.append(cell('上季纸面', before.toFixed(1)));
  panel.append(el('div.pp-arrow', { text: '→' }));
  panel.append(cell('现在', now.toFixed(1)));
  const delta = el('div.pp-delta' + (d >= 0 ? '.up' : '.down'));
  delta.append(el('b', { text: `${d >= 0 ? '+' : ''}${d.toFixed(1)}` }));
  delta.append(el('span', { text: d >= 0 ? '这个夏天赚了' : '这个夏天亏了' }));
  panel.append(delta);
  sec.append(panel);

  const tips = el('div.off-tips');
  tips.append(el('b', { text: '怎么变强' }));
  const dims = { 进攻: 'off', 防守: 'def', 组织: 'play', 篮板: 'reb', 体能: 'phys', 关键球: 'clutch' };
  const ratings = teamProfile(run).ratings;
  const weakest = Object.entries(dims).sort((a, b) => ratings[a[1]] - ratings[b[1]])[0];
  tips.append(el('p', {
    text: `现在最弱的一环是${weakest[0]}（${Math.round(ratings[weakest[1]] || 0)}）——选秀和交易优先补这一块。`,
  }));
  tips.append(el('p', { text: '选秀是主要途径：新秀按新秀合同打 6.5 折，而且 25 岁前每年还在涨。' }));
  tips.append(el('p', { text: '老将的合同不会跟着能力降，值不值得续约要算一算；实在留不住就用签位补。' }));
  tips.append(el('p', { text: '基础工资帽每年涨 $1.8M，最高 $158M。超帽会扣税，球市加成另算。' }));
  sec.append(tips);

  const list = el('div.off-list');
  for (const p of run.roster || []) {
    const row = el('div.off-row' + ((p.phenom || p.scout) ? '.is-phenom' : ''));
    row.append(el('span.of-pos', { text: p.pos }));
    row.append(el('b', { text: p.cn }));
    row.append(el('span.of-age', { text: `${p.age} 岁` }));
    row.append(el('span.of-ovr', { text: `综合 ${Math.round(p.overall)}` }));
    let cost;
    if (p.age < 23 && (p.phenom || p.scout)) {
      cost = '球探标记 · 上限待揭晓（23 岁见）';
    } else if (p.phenom) {
      cost = `上限 ${p.ceiling} · 天赋兑现`;
    } else if (p.scout) {
      cost = '球探看走眼了（普通球员）';
    } else {
      cost = `$${money(p.price)}M · ${p.contract} 年`;
    }
    row.append(el('span.of-cost', { text: cost }));
    list.append(row);
  }
  sec.append(list);
  sec.append(el('p.off-note', { text: `工资帽剩余 $${money(run.cap)}M（本赛季帽 $${money(capLimit(run))}M）。` }));

  // 超帽 / 名单不满的提醒：能开季，但要说清代价
  const gate = canStartSeason(run);
  if (!gate.ok) {
    sec.append(el('div.ready-warn', { text: gate.msg + '——回到「补位」那一步，签个 $0 落选秀也能凑满。' }));
  } else if (gate.tax) {
    sec.append(el('div.ready-warn', { text: gate.msg }));
  }
  return sec;
}

function footer(run, off, host, app) {
  const bar = el('div.off-bar');
  const info = el('div.off-bar-info');
  const idx = STEPS.findIndex((s) => s.id === off.step);
  const need = ROSTER_SIZE - run.roster.length;
  const hints = {
    summary: '本季回顾',
    resign: off.expiring.length ? `待处理 ${off.expiring.length} 份合同` : '合同已处理',
    draft: `剩余 ${off.picksLeft || 0} 个选秀权`,
    fill: need ? `还差 ${need} 人补齐名单` : '名单已满',
    trade: run.trades?.done ? '交易已完成' : '查看交易报价',
  };
  info.textContent = hints[off.step] || '';
  bar.append(info);

  if (off.step === 'ready') {
    const gate = canStartSeason(run);
    const seasons = run.career?.seasons || run.seasonNo || 0;
    const ending = seasons >= DYNASTY_MAX_SEASONS;
    if (ending) {
      const end = el('button.btn.btn-primary.btn-xl', { text: '结束王朝，算总账' });
      end.onclick = () => {
        endDynasty(run);
        saveState(run);
        app.go('legacy');
      };
      bar.append(el('span.off-warn', { text: `已经打满 ${DYNASTY_MAX_SEASONS} 季` }));
      bar.append(end);
      return bar;
    }
    if (!gate.ok) bar.append(el('span.off-warn', { text: gate.msg }));
    else if (gate.tax) bar.append(el('span.off-warn', { text: gate.msg }));
    const go = el('button.btn.btn-primary.btn-xl', { text: `开始第 ${(run.seasonNo || 1) + 1} 季` });
    go.disabled = !gate.ok;
    go.onclick = () => {
      if (!gate.ok) { toast(gate.msg, 'bad'); return; }
      startNextSeason(run);
      saveState(run);
      toast(`第 ${run.seasonNo} 季开始`, 'good');
      app.go('season');
    };
    // 提前收尾：把这段王朝结算掉
    const stop = el('button.btn.btn-ghost.btn-sm', { text: '提前结束王朝' });
    stop.onclick = () => {
      const L = endDynasty(run);
      saveState(run);
      toast(`王朝收尾：穹顶总分 ${L.score}`, 'good');
      app.go('legacy');
    };
    bar.append(stop, go);
    return bar;
  }

  const next = el('button.btn.btn-primary.btn-xl', { text: '下一步' });
  next.onclick = () => {
    off.step = STEPS[Math.min(STEPS.length - 1, idx + 1)].id;
    saveState(run);
    paint(host, app);
  };
  bar.append(next);
  return bar;
}

/* ---------- 穹顶典礼 ---------- */
function honorsCeremony(host, list) {
  const ov = el('div.hc');
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  const inner = el('div.hc-inner');
  inner.append(el('p.eyebrow', { html: '<i></i>穹顶' }));
  inner.append(el('h2', { text: list.length > 1 ? '他们的球衣，一起升上穹顶' : '球衣升上穹顶' }));
  inner.append(el('p.hc-sub', { text: '从今天起，这件球衣挂在穹顶。' }));

  const cards = el('div.hc-cards');
  for (const j of list) {
    const card = el('div.hc-card');
    const art = el('div.hc-art');
    art.append(playerFace(j, { cls: 'honor-face', num: false, lazy: false }));
    card.append(art);
    card.append(el('span.hc-num', { text: `#${j.num}` }));
    card.append(el('b.hc-name', { text: j.cn }));
    card.append(el('span.hc-meta', { text: `${j.pos} · 队史 ${j.seasons} 季` }));

    const stats = el('div.hc-stats');
    for (const [label, value] of [['冠军', j.titles], ['队史得分', j.pts], ['巅峰', j.peak], ['队史评分', j.score]]) {
      const cell = el('div');
      cell.append(el('b', { text: String(value ?? 0) }));
      cell.append(el('span', { text: label }));
      stats.append(cell);
    }
    card.append(stats);

    const h = j.honors || {};
    const bits = [];
    if (h.mvps) bits.push(`MVP ×${h.mvps}`);
    if (h.fmvps) bits.push(`FMVP ×${h.fmvps}`);
    if (h.allNba) bits.push(`一阵 ×${h.allNba}`);
    if (h.allstars) bits.push(`全明星 ×${h.allstars}`);
    if (bits.length) card.append(el('span.hc-honors', { text: bits.join(' · ') }));
    cards.append(card);
  }
  inner.append(cards);

  const btn = el('button.btn.btn-primary.btn-xl', { text: '上穹顶' });
  btn.onclick = () => ov.remove();
  inner.append(btn);
  ov.append(inner);
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
  host.append(ov);
}
