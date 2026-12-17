// 球队社媒：涨粉、发帖、回应流言，把球队经营成大球市。
import { el, toast } from '../ui/dom.js';
import { playerFace } from '../ui/photo.js';
import { money, sectionTitle } from '../ui/chrome.js';
import { saveState } from '../state.js';
import { latestGameNews } from '../sim/news.js';
import { paletteOf, loadChain, activeTitle } from '../data/chain-rewards.js';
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

export function render(host, app, { hype } = {}) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  paint(host, app);
  if (hype) requestAnimationFrame(() => host.querySelector('.soc-actions button')?.scrollIntoView({ block: 'center' }));
}

function paint(host, app, tab = '动态', selected) {
  const run = app.state;
  const s = ensureSocial(run);
  const social = marketSummary(run);
  const seasonNo = run.seasonNo || 1;
  const canWrap = (run.champion || run.offseason || ['result', 'offseason', 'legacy'].includes(run.phase))
    && s.wrapSeason !== seasonNo;
  const [back, backLabel] = backTarget(run);

  host.innerHTML = '';
  const wrap = el('div.soc-page');
  wrap.style.setProperty('--team', paletteOf(run).primary);
  const nav = el('header.media-nav');
  nav.append(el('button', { text: '‹', 'aria-label': backLabel, onclick: () => { saveState(run); app.go(back); } }),
    el('h1', { text: '球队社媒' }),
    el('span', { text: `本季剩 ${social.postsLeft} / ${SOCIAL_POSTS_PER_SEASON} 次` }));
  wrap.append(nav);

  const hero = el('div.soc-hero');
  const fans = el('div.soc-fans');
  const brand = el('div.media-brand');
  brand.append(el('b', { text: run.team.abbr }), el('strong', { text: run.team.city + run.team.name }),
    el('span', { text: social.tier.name }));
  const titleNow = activeTitle(loadChain());
  if (titleNow) brand.append(el('em.soc-title-chip', { text: titleNow.name }));
  fans.append(brand);
  fans.append(el('b.soc-big', { text: fmtFans(social.followers) }));
  const track = el('div.soc-progress');
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(100, Math.round(social.progress * 100)))}%`;
  track.append(fill);
  fans.append(track);
  fans.append(el('p.soc-next', {
    text: social.next
      ? `再涨 ${fmtFans(social.next.min - social.followers)}，晋级${social.next.name}`
      : '已经站在联盟商业价值的顶端。',
  }));
  if (social.next) {
    const stars = social.next.starSlots - social.tier.starSlots;
    fans.append(el('b.media-boost', { text: `升级后　工资帽 +$1M　${stars ? '球星来投 +1 人' : '签约折扣多 1%'}` }));
  }
  const details = el('section.soc-sec');
  details.append(el('p.soc-marketline', {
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
  details.append(perks);
  wrap.append(hero);
  const tabs = el('nav.media-tabs', { 'aria-label': '社媒栏目' });
  for (const name of ['动态', '交易流言', '球市']) {
    tabs.append(el('button', { text: name, 'aria-pressed': String(tab === name),
      onclick: () => paint(host, app, name, selected) }));
  }
  wrap.append(tabs);

  const guide = el('details.soc-guide');
  guide.append(el('summary', { text: '怎么用社媒影响比赛和交易？' }));
  const guideList = el('div.soc-guide-list');
  guideList.append(el('p', { text: '赛前喊话：涨粉 + 下一场随机抽「进攻 / 防守 / 节奏 / 默契」一种全队加成；只占 1 次发帖额度（每季共 4 次），不花别的资源。' }));
  guideList.append(el('p', { text: '回应流言：涨粉 + 本季交易对方承担 8% 薪资（新援按 92% 占帽），占用 1 次发帖额度。' }));
  guideList.append(el('p', { text: '点名批评：涨粉比力挺更高。吃激将的性格接下来 2 场手感 +0.3；不吃的下一场手感 -0.15、全队默契 -1。力挺：该球员 4 场手感 +0.3。' }));
  guide.append(guideList);
  if (tab === '动态') wrap.append(guide);

  const buffBox = buffStrip(run, social);
  if (buffBox) wrap.append(buffBox);

  const gains = postGains(run);
  const refresh = () => paint(host, app, tab, selected);
  const postButton = postControls(run, social, refresh);

  const mainCol = el('div.soc-main');
  const roster = run.roster || [];
  const news = latestGameNews(run);
  const player = roster.find(p => p.id === selected) || roster.find(p => p.id === news?.entry.top?.id) || roster[0];
  if (player) {
    const fires = criticismFires(player);
    const persona = personalityOf(player);
    const story = el('article.soc-sec.media-story');
    const last = (run.season?.games || []).filter(g => g.result).at(-1);
    const line = last ? `${last.result.us} 比 ${last.result.them}，${last.result.win ? '赢下' : '输掉'}这场后，` : '';
    const picker = el('select', { 'aria-label': '选择回应对象', onchange: e => paint(host, app, tab, e.target.value) });
    for (const p of roster) picker.append(el('option', { value: p.id, selected: p === player, text: p.cn + (criticismFires(p) ? ' · 吃激将' : '') }));
    story.append(el('div.media-byline', {}, [el('b', { text: run.team.city + '篮球报' }), picker]),
      el('h2', { text: news?.lead || line + '球队如何评价' + player.cn + '？' }));
    const art = el('div.media-photo');
    art.append(playerFace(player, { cls: 'media-player', num: false, lazy: false }),
      el('strong', { text: '#' + player.num }), el('span', { text: player.pos + '  /  第 ' + seasonNo + ' 季' }));
    story.append(art,
      el('h3', { text: player.cn + ' · ' + persona.name }),
      el('p.media-effect' + (fires ? '.is-fired' : ''), {
        text: fires ? '吃激将，批评后 2 场手感 +0.3' : '不吃激将，批评后下一场手感 -0.15、全队默契 -1',
      }));
    story.append(el('div.media-choice', {}, [
      postButton('公开力挺', gains.support, () => supportPlayer(run, player.id), 'btn-primary', '4 场手感 +0.3'),
      postButton('点名批评', gains.criticize, () => criticizePlayer(run, player.id), 'btn-outline.soc-critic', fires ? '2 场手感 +0.3' : '下场手感和默契下降'),
    ]));
    mainCol.append(story);
  }

  const ops = el('section.soc-sec');
  ops.append(sectionTitle('运营台'));
  ops.append(quotaNotice(social.postsLeft, '赛前喊话、力挺或批评球员、回应流言、赛季总结，每条消耗 1 次。'));
  const actions = el('div.soc-actions');
  actions.append(postButton('发一条赛前喊话', gains.hype, () => postHype(run), 'btn-primary', '随机：进攻/防守/节奏/默契'));
  if (canWrap) {
    actions.append(postButton('发赛季总结', gains.wrap, () => postSeasonWrap(run), 'btn-outline.btn-sm', '涨粉最多'));
  }
  ops.append(actions);

  mainCol.append(ops);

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

  const pulse = recentPulse(run);
  if (pulse) mainCol.append(pulse);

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
  mainCol.append(feedSec);
  wrap.append(tab === '动态' ? mainCol : tab === '交易流言' ? rumorsSec : details);
  if (tab === '球市' && social.next) wrap.append(el('p.soc-foot', {
    text: '升级后立即增加 $1M 工资帽、1% 签约与续约折扣、0.6 主场进攻。球星来投会在休赛期的自由市场出现。',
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
