// 球队社媒：涨粉、发帖、回应流言，把球队经营成大球市。
import { el, toast } from '../ui/dom.js';
import { appBar, money, sectionTitle } from '../ui/chrome.js';
import { saveState } from '../state.js';
import { overallOf } from '../sim/ratings.js';
import { checkAchievements } from '../data/achievements.js';
import { personalityOf } from '../data/personalities.js';
import {
  ensureSocial, marketSummary, postGains, fmtFans, SOCIAL_POSTS_PER_SEASON,
  postHype, supportPlayer, criticizePlayer, postSeasonWrap,
  getRumors, respondRumor, criticismFires,
} from '../sim/social.js';

function backTarget(run) {
  if (run.phase === 'result') return ['result', '回到结算'];
  if (run.phase === 'offseason' && run.offseason) return ['offseason', '回到休赛期'];
  if (run.phase === 'legacy') return ['legacy', '回到王朝结算'];
  if (run.phase === 'season') return ['season', '回到赛季'];
  return ['title', '回到标题'];
}

function announceAchievements(run) {
  const fresh = checkAchievements(run);
  if (fresh.length) toast(`解锁成就：${fresh.map((a) => a.name).join('、')}`, 'good');
}

function quotaLabel(left) {
  return left ? `剩 ${left} 次` : '本季已用完';
}

function quotaNotice(left, detail) {
  const box = el('div.soc-quota');
  box.append(el('b', { text: `社媒每季共用 ${SOCIAL_POSTS_PER_SEASON} 次 · ${quotaLabel(left)}` }));
  box.append(el('span', { text: `${detail}下季刷新。` }));
  return box;
}

function postControls(run, social, onChange) {
  function finish(res) {
    if (!res.ok) { toast(res.msg, 'bad'); return; }
    saveState(run);
    const after = marketSummary(run);
    const bonus = after.capBonus - social.capBonus;
    const upgrade = bonus > 0 ? ` · 升至${after.tier.name}，工资帽 +$${bonus}M` : '';
    toast(`${res.msg} · 社媒${quotaLabel(after.postsLeft)}${upgrade}`, 'good');
    announceAchievements(run);
    onChange?.();
  }
  return (label, gain, publish, style = 'btn-outline.btn-sm', extra = '') => {
    const btn = el(`button.btn.soc-action.${style}`, { text: label });
    btn.disabled = !social.postsLeft;
    btn.append(el('small', { text: btn.disabled ? '次数已用完' : `+${fmtFans(gain)}${extra ? ` · ${extra}` : ''}` }));
    btn.onclick = () => finish(publish());
    return btn;
  };
}

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  const s = ensureSocial(run);
  const social = marketSummary(run);
  const seasonNo = run.seasonNo || 1;
  const canWrap = (run.champion || run.offseason || ['result', 'offseason', 'legacy'].includes(run.phase))
    && s.wrapSeason !== seasonNo;
  const [back, backLabel] = backTarget(run);

  host.innerHTML = '';
  const wrap = el('div.soc-page');
  wrap.append(appBar(run, {
    step: `第 ${seasonNo} 季 · 社媒${quotaLabel(social.postsLeft)}`,
    right: [{ label: backLabel, onClick: () => { saveState(run); app.go(back); } }],
  }));

  const head = el('div.soc-head');
  head.append(el('p.eyebrow', { html: '<i></i>球队自媒体' }));
  head.append(el('h1', { text: '把球队做成一座城' }));
  head.append(el('p.sub', { text: '发帖涨粉，回应交易流言。粉丝越多，球市越大——工资帽更高、续约和自由球员更便宜、主场更凶，超级明星也更愿意来投。发帖还会给下一场 / 本季的交易带来实际加成。' }));
  wrap.append(head);

  const hero = el('div.soc-hero');
  const fans = el('div.soc-fans');
  fans.append(el('span.soc-k', { text: '球迷总数' }));
  fans.append(el('b.soc-big', { text: fmtFans(social.followers) }));
  const tierLine = el('div.soc-tierline');
  tierLine.append(el('em', { text: social.tier.name }));
  tierLine.append(el('span', { text: social.tier.desc }));
  fans.append(tierLine);
  const track = el('div.soc-progress');
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(100, Math.round(social.progress * 100)))}%`;
  track.append(fill);
  fans.append(track);
  fans.append(el('p.soc-next', {
    text: social.next
      ? `再涨 ${fmtFans(social.next.min - social.followers)} 升至「${social.next.name}」：工资帽 +$${social.next.capBonus - social.capBonus}M · 续约/自由球员 -${social.next.id}% · 主场 +${((social.next.id - social.tier.id) * 0.6).toFixed(1)}${social.next.starSlots ? ` · 球星 ${social.next.starSlots} 位` : ''}`
      : '已经站在联盟商业价值的顶端。',
  }));
  fans.append(el('p.soc-marketline', {
    text: `主场热度：上座率 ${social.attendancePct}% · 门票与周边约 $${money(social.gateM)}M/季`,
  }));
  if (social.shortMode) {
    fans.append(el('p.soc-marketline', { text: '短赛程加成：起步 9 万粉 · 发帖涨粉 ×2（单赛季 / 每日 / 每周）' }));
  }
  hero.append(fans);

  const perks = el('div.soc-perks');
  const perk = (k, v, note, on = false) => {
    const cell = el('div.soc-perk' + (on ? '.is-on' : ''));
    cell.append(el('span', { text: k }));
    cell.append(el('b', { text: v }));
    if (note) cell.append(el('em', { text: note }));
    return cell;
  };
  perks.append(perk('球市工资帽', social.capBonus ? `+$${money(social.capBonus)}M` : '+$0M', `本季帽 $${money(social.capLimit)}M`, social.capBonus > 0));
  perks.append(perk('续约 / 自由球员', social.discount ? `-${Math.round(social.discount * 100)}%` : '无折扣', '每级 1%，最高 4%；签约与续约都按折后价', social.discount > 0));
  perks.append(perk('主场加成', `进攻 +${social.homeBoost.toFixed(1)}`, '基础 +1.2，每级再 +0.6', social.tier.id > 0));
  perks.append(perk('球星引力', social.tier.starSlots ? `每季 ${social.tier.starSlots} 位` : '还没开启', social.tier.starSlots ? '自由市场主动来投' : '升到「全国热门」开启', social.tier.starSlots > 0));
  hero.append(perks);
  wrap.append(hero);

  const guide = el('section.soc-guide');
  guide.append(el('b', { text: '怎么用' }));
  const guideList = el('div.soc-guide-list');
  guideList.append(el('p', { text: '赛前喊话：涨粉 + 下一场随机抽「进攻 / 防守 / 节奏 / 默契」一种全队加成；只占 1 次发帖额度（每季共 4 次），不花别的资源。' }));
  guideList.append(el('p', { text: '回应流言：涨粉 + 本季交易对方承担 8% 薪资（新援按 92% 占帽），占用 1 次发帖额度。' }));
  guideList.append(el('p', { text: '点名批评：涨粉比力挺更高。吃激将的性格接下来 2 场手感 +0.3；不吃的下一场手感 -0.15、全队默契 -1。力挺：该球员 4 场手感 +0.3。' }));
  guide.append(guideList);
  wrap.append(guide);

  const buffBox = buffStrip(run, social);
  if (buffBox) wrap.append(buffBox);

  const gains = postGains(run);
  const refresh = () => paint(host, app);
  const postButton = postControls(run, social, refresh);

  const grid = el('div.soc-grid');
  const mainCol = el('div.soc-main');

  const ops = el('section.soc-sec');
  ops.append(sectionTitle('运营台'));
  ops.append(quotaNotice(social.postsLeft, '赛前喊话、力挺或批评球员、回应流言、赛季总结，每条消耗 1 次。'));
  const actions = el('div.soc-actions');
  actions.append(postButton('发一条赛前喊话', gains.hype, () => postHype(run), 'btn-primary', '随机：进攻/防守/节奏/默契'));
  if (canWrap) {
    actions.append(postButton('发赛季总结', gains.wrap, () => postSeasonWrap(run), 'btn-outline.btn-sm', '涨粉最多'));
  }
  ops.append(actions);

  ops.append(el('h3.soc-sub', { text: '球员风向 · 力挺：接下来 4 场手感 +0.3。点名批评：涨粉更高；吃激将的性格（铁血领袖 / 冷血杀手 / 火药桶 / 硬汉）反而 2 场手感 +0.3，其他性格下一场手感 -0.15、全队默契 -1。' }));
  const rosterList = el('div.soc-players');
  for (const p of run.roster || []) {
    const persona = personalityOf(p);
    const fires = criticismFires(p);
    const row = el('div.soc-player');
    const info = el('div.soc-pinfo');
    info.append(el('b', { text: p.cn }));
    info.append(el('span', {
      text: `${p.pos} · 综合 ${Math.round(p.overall || overallOf(p.r))} · $${money(p.price ?? p.salary ?? 0)}M`,
    }));
    info.append(el('span.soc-persona' + (fires ? '.is-fired' : ''), {
      text: `${persona.glyph} ${persona.name} · ${fires ? '吃激将' : '不吃激将'}`,
    }));
    info.append(el('span.soc-take-effect', {
      text: fires ? '点名批评 → 接下来 2 场手感 +0.3' : '点名批评 → 下一场手感 -0.15、全队默契 -1',
    }));
    row.append(info);
    const pacts = el('div.soc-pacts');
    pacts.append(
      postButton('力挺', gains.support, () => supportPlayer(run, p.id), 'btn-outline.btn-sm', '4 场手感+'),
      postButton('点名批评', gains.criticize, () => criticizePlayer(run, p.id), 'btn-outline.btn-sm.soc-critic', fires ? '激将+2 场' : '不服-下场'),
    );
    row.append(pacts);
    rosterList.append(row);
  }
  if (!run.roster?.length) rosterList.append(el('p.off-empty', { text: '名单里还没有球员。' }));
  ops.append(rosterList);
  mainCol.append(ops);

  const sideCol = el('div.soc-side');

  const rumorsSec = el('section.soc-sec');
  rumorsSec.append(sectionTitle('交易流言', '可信度越高，回应涨粉越多。回应不占交易机会。'));
  const rumorBox = el('div.soc-rumors');
  const offers = run.trades?.offers?.length ? run.trades.offers : null;
  renderRumorList(rumorBox, run, offers, refresh);
  rumorsSec.append(rumorBox);
  if (run.phase === 'season' && run.season?.idx >= 5 && !run.trades?.done) {
    rumorsSec.append(el('button.btn.btn-ghost.btn-sm', {
      text: '去交易市场看完整报价',
      onclick: () => { saveState(run); app.go('trade'); },
    }));
  }
  sideCol.append(rumorsSec);

  const pulse = recentPulse(run);
  if (pulse) sideCol.append(pulse);

  const feedSec = el('section.soc-sec');
  feedSec.append(sectionTitle('最新动态', '你发出的帖子、赛季结算和官方回应都收在这里。'));
  const feedList = el('div.soc-feed-list');
  if (!s.feed.length) {
    feedList.append(el('p.off-empty', { text: '还没有发过帖子。先发一条赛前喊话，把第一批球迷拉进来。' }));
  }
  for (const it of s.feed.slice(0, 8)) {
    const card = el('article.soc-post' + (it.tone === 'gold' ? '.is-gold' : it.tone === 'good' ? '.is-good' : it.tone === 'hot' ? '.is-hot' : ''));
    const top = el('div.soc-post-top');
    top.append(el('span.soc-tag', { text: it.tag || '动态' }));
    top.append(el('time', { text: `第 ${it.seasonNo} 季` }));
    if (it.gain) top.append(el('b.soc-gain', { text: `+${fmtFans(it.gain)}` }));
    card.append(top);
    card.append(el('h3', { text: it.title }));
    card.append(el('p', { text: it.text }));
    if (it.comments?.length) {
      const cm = el('div.soc-comments');
      for (const c of it.comments) cm.append(el('span.soc-comment', { text: c }));
      card.append(cm);
    }
    feedList.append(card);
  }
  feedSec.append(feedList);
  sideCol.append(feedSec);

  grid.append(mainCol, sideCol);
  wrap.append(grid);
  wrap.append(el('p.soc-foot', {
    text: `球市等级：${social.tier.name}（${fmtFans(social.followers)}）。升到下一级会立刻兑现：工资帽 +$1M、续约/自由球员多 1% 折扣、主场多 +0.6 进攻，球市够大还会在休赛期「补齐名单」里出现球星来投。赛前喊话随机抽进攻 / 防守 / 节奏 / 默契一种，给下一场加成；力挺给该球员 4 场手感 +0.3，点名批评涨粉更高，吃激将的性格接下来 2 场手感 +0.3，不吃激将的性格下一场手感 -0.15、全队默契 -1；回应流言让本季交易对方承担 8% 薪资。`,
  }));
  host.append(wrap);
}

/** 当前生效的社媒效果：下一场加成、球员手感、本季交易折扣 */
function buffStrip(run, social) {
  const b = social.buffs;
  const items = [];
  if (b.team) items.push(`${b.team.text}（赛前喊话）`);
  if (b.trade) items.push(`本季交易 -${Math.round(b.trade.discount * 100)}% 薪资（流言回应）`);
  if (b.chem) items.push(`全队默契 ${b.chem.chem > 0 ? '+' : ''}${b.chem.chem}（还剩 ${b.chem.games} 场）`);
  for (const [id, v] of Object.entries(b.players || {})) {
    const p = (run.roster || []).find((x) => x.id === id);
    if (p) items.push(`${p.cn} ${v.form > 0 ? '手感 +' : '手感 -'}${Math.abs(v.form)}（${v.label || '发帖'}，还剩 ${v.games} 场）`);
  }
  if (!items.length) return null;
  const box = el('div.soc-buffs');
  box.append(el('b', { text: '生效中' }));
  for (const t of items) box.append(el('span', { text: t }));
  return box;
}

function recentPulse(run) {
  const done = (run.season?.games || []).filter((g) => g.result).slice(-2).reverse();
  if (!done.length) return null;
  const sec = el('section.soc-sec');
  sec.append(sectionTitle('赛后风向', '最近两场的评论区，球迷正在讨论。'));
  const box = el('div.soc-pulse');
  for (const g of done) {
    const win = !!g.result.win;
    const row = el('div.soc-pulse-row');
    row.append(el('span.soc-pulse-tag' + (win ? '.is-win' : '.is-loss'), { text: win ? '胜' : '负' }));
    const txt = el('div');
    txt.append(el('b', { text: `${g.home ? '主' : '客'} vs ${g.oppName || '对手'} ${g.result.us}-${g.result.them}` }));
    txt.append(el('span', {
      text: win ? '评论区：这场硬仗拿下了，下一场继续冲。' : '评论区：问题出在哪？下一场见真章。',
    }));
    row.append(txt);
    box.append(row);
  }
  sec.append(box);
  return sec;
}

/** 交易流言列表，社媒页和交易页共用；offers 传当前交易报价，不传则显示联盟流言。 */
export function renderRumorList(host, run, offers, onChange) {
  host.innerHTML = '';
  const rumors = getRumors(run, offers);
  if (!rumors.length) {
    host.append(el('p.off-empty', { text: '现在没有新的流言。' }));
    return;
  }
  const social = marketSummary(run);
  const gains = postGains(run);
  const postButton = postControls(run, social, onChange);
  host.append(quotaNotice(social.postsLeft, '每次回应消耗 1 次，和赛前喊话、球员点评、赛季总结共用。'));
  host.append(el('p.soc-rumor-note', { text: '回应后本季交易：对方承担 8% 薪资（新援按 92% 计入工资帽）。' }));
  for (const r of rumors) {
    const card = el('article.soc-rumor' + (r.trust === '高' ? '.is-hot' : ''));
    const top = el('div.soc-rumor-top');
    top.append(el('span.soc-source', { text: r.source }));
    const trust = el('span.soc-trust' + (r.trust === '高' ? '.is-high' : r.trust === '低' ? '.is-low' : ''), { text: `可信度 ${r.trust}` });
    top.append(trust);
    top.append(el('span.soc-kind', { text: r.kind === 'offer' ? '报价流言' : '球员动向' }));
    card.append(top);
    card.append(el('h3', { text: r.headline }));
    card.append(el('p', { text: r.text }));
    const meta = el('div.soc-rumor-meta');
    meta.append(el('span', { text: r.asking }));
    if (r.replied) {
      meta.append(el('em.soc-replied', { text: `已回应 · +${fmtFans(r.replied.gain)}` }));
    } else {
      meta.append(postButton('公开回应', gains.rumor[r.trust], () => respondRumor(run, r), 'btn-outline.btn-sm', '本季交易 -8% 薪资'));
    }
    card.append(meta);
    host.append(card);
  }
}
