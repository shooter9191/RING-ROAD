import {hasLeagueDesk} from '../ui/league-news-data.js';
import {renderLeagueNews} from '../ui/league-news.js';
import {subsidyBuffText} from '../sim/trade-subsidy.js';
// 球队社媒：涨粉、发帖、回应流言，把球队经营成大球市。
import { el, toast } from '../ui/dom.js';
import { playerFace } from '../ui/photo.js';
import { money, sectionTitle } from '../ui/chrome.js';
import { saveState } from '../state.js';
import { latestGameNews } from '../sim/news.js';
import { season15Story } from '../sim/season15-story.js';
import { season15SocialNote } from '../ui/season15-report.js';
import { paletteOf, loadChain, activeTitle } from '../data/chain-rewards.js';
import { checkAchievements } from '../data/achievements.js';
import { personalityOf } from '../data/personalities.js';
import { regularTradeWindow } from '../sim/market.js';
import { draftIntel } from '../sim/draft-intel.js';
import { draftFollowups, rememberDraftIntel } from '../sim/draft-followups.js';
import { draftFollowupPanel, openSocialStats, socialStatTargets, socialStatsLinks } from '../ui/social-followups.js';
import { gameRecaps } from '../sim/game-recaps.js';
import { gameRecapsPanel, recapTeaser } from '../ui/game-recap.js';
import { posLabel } from '../sim/ratings.js';
import {
  ensureSocial, marketSummary, postGains, fmtFans, SOCIAL_POSTS_PER_SEASON,
  postHype, supportPlayer, criticizePlayer, postSeasonWrap,
  getRumors, respondRumor, criticismFires, lastGameLost, latestSocialGame,
  salaryCutInfo, salaryCutEligibility, salaryWillingness,
  negotiateSalaryCut, voluntarySalaryCutOffer, resolveVoluntaryCut,
} from '../sim/social.js';
import { showSocialHandbook } from '../ui/social-guide.js';
import { coachStaffForTier } from '../data/scouting.js';
import { recomputeCap } from '../dynasty.js';
import { playerName } from '../data/player-editions.js';

let activePickerCleanup = null;

// 球员选择器：名单只显示名字，受激将用一个小橙点标记；菜单是页面自己的暗色浮层。
function playerPicker(roster, player, onPick) {
  const root = el('div.soc-picker');
  const trigger = el('button.soc-picker-trigger', {
    type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false',
  });
  const nameEl = el('span.soc-picker-name', { text: playerName(player) });
  trigger.append(nameEl, el('span.soc-picker-caret', { text: '▾', 'aria-hidden': 'true' }));
  const menu = el('div.soc-picker-menu', { role: 'listbox', 'aria-label': '选择回应对象' });
  menu.hidden = true;
  menu.append(el('p.soc-pick-legend', { text: '● 受激将：点名批评反而来劲' }));
  const options = [];
  let open = false;

  const close = (focusTrigger = false) => {
    if (!open) return;
    open = false;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside);
    document.removeEventListener('keydown', onKey);
    if (activePickerCleanup === closePicker) activePickerCleanup = null;
    if (focusTrigger) trigger.focus();
  };
  function closePicker() { close(); }
  const onOutside = (ev) => { if (!root.contains(ev.target)) close(); };
  const onKey = (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); close(true); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) return;
    ev.preventDefault();
    let i = options.indexOf(document.activeElement);
    if (i < 0) i = options.findIndex((b) => b.classList.contains('is-selected'));
    if (ev.key === 'Home') i = 0;
    else if (ev.key === 'End') i = options.length - 1;
    else i = (i + (ev.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[i]?.focus();
  };
  const openMenu = () => {
    if (open) return;
    open = true;
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    activePickerCleanup = closePicker;
    (options.find((b) => b.dataset.id === player.id) || options[0])?.focus();
  };

  for (const p of roster) {
    const fires = criticismFires(p);
    const opt = el('button.soc-picker-option' + (p.id === player.id ? '.is-selected' : ''), {
      type: 'button', role: 'option', 'data-id': p.id, 'aria-selected': String(p.id === player.id),
      'aria-label': playerName(p) + (fires ? '，受激将' : ''),
      onclick: () => { close(); onPick(p.id); },
    });
    opt.append(el('span.soc-picker-option-name', { text: playerName(p) }));
    if (fires) opt.append(el('span.soc-pick-fire', { title: '受激将：点名批评反而来劲' }));
    options.push(opt);
    menu.append(opt);
  }
  trigger.onclick = () => (open ? close() : openMenu());
  trigger.onkeydown = (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); openMenu(); }
  };
  root.append(trigger, menu);
  return root;
}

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
  box.append(el('span', { text: `${detail}赛季总结不占次数，下季刷新其他次数。` }));
  return box;
}

function negotiationStatus(run) {
  const info = salaryCutInfo(run);
  const candidates = (run.roster || []).filter((p) => salaryCutEligibility(run, p, { ignorePhase: true }).ok).length;
  const open = run.phase === 'offseason';
  const left = Math.max(0, info.left || 0);
  return { info, candidates, open, left, maxPct: Math.round(info.capPct * 100) };
}

function negotiationStatusText(nego) {
  if (nego.maxPct <= 0) return '当前档位还不能谈降薪，先把粉丝做上去。';
  if (!nego.open) return `休赛期开放 · 本季名额 ${nego.info.slots} 个 · 候选 ${nego.candidates} 人`;
  if (nego.left <= 0) return `本季名额已用完（${nego.info.slots}/${nego.info.slots}）`;
  if (nego.candidates <= 0) return `名额 ${nego.left}/${nego.info.slots} · 暂无可谈球员`;
  return `名额 ${nego.left}/${nego.info.slots} · 可谈 ${nego.candidates} 人 · 最高降 ${nego.maxPct}%`;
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
  return (label, gain, publish, style = 'btn-outline.btn-sm', extra = '', free = false) => {
    const btn = el(`button.btn.soc-action.${style}`, { text: label });
    btn.disabled = !free && !social.postsLeft;
    btn.append(el('small', { text: btn.disabled ? '次数已用完' : `+${fmtFans(gain)}${extra ? ` · ${extra}` : ''}` }));
    btn.onclick = () => finish(publish());
    return btn;
  };
}

function draftIntelPanel(run, year, changeYear, openStats) {
  const panel = el('section.soc-draft-intel');
  panel.append(sectionTitle('选秀风向', '公开观察，免费查看。不是完整名单，也不预报顺位。'));
  const years = draftIntel(run);
  if (!years.length) {
    panel.append(el('p.off-empty', { text: '当前没有可看的未来选秀。仅标准王朝显示，最多看两届，不超过第 15 季。' }));
    return panel;
  }
  const shown = years.find((y) => y.year === year) || years[0];
  if (shown.prospects.length && rememberDraftIntel(run, shown.year)) saveState(run);
  const tabs = el('div.soc-intel-years', { role: 'group', 'aria-label': '选秀届次' });
  for (const { year } of years) tabs.append(el('button', {
    type: 'button', 'aria-pressed': String(year === shown.year),
    text: `第 ${year} 届`, onclick: () => changeYear(year),
  }));
  panel.append(tabs);
  if (shown.status === 'drafting') panel.append(el('p.soc-intel-note', { text: '本届已开选；这里只列还在选秀池里的候选。' }));
  else panel.append(el('p.soc-intel-note', { text: shown.status === 'far'
    ? '远期观察：先看位置方向，只列少量候选。名单已锁，参选顺位和能否选到还不确定。'
    : '本届候选已锁定。以下只是部分观察名单，不代表排名，也不保证轮到你时仍可选。' }));
  if (shown.focus.length) panel.append(el('p.soc-intel-focus', { text: `本届可多留意：${shown.focus.join('、')}` }));
  if (shown.prospects.length) {
    const list = el('div.soc-intel-cards');
    for (const p of shown.prospects) {
      const card = el('article.soc-post');
      card.append(el('span.soc-tag', { text: p.real ? '真人新秀观察' : '新秀观察' }),
        el('h3', { text: p.name }),
        el('p', { text: `${p.age} 岁 · ${p.position}。${p.cue}。` }));
      list.append(card);
    }
    panel.append(list);
  }
  const links = socialStatsLinks(socialStatTargets(run, { year: shown.year }), (target) => openStats(target, shown.year));
  if (links) panel.append(links);
  return panel;
}

export function render(host, app, { hype, tab, year, recapId, seriesId, onBack, backLabel, recapOpen, restoreScroll, selected } = {}) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  const route = { year, recapId, seriesId, onBack, backLabel, recapOpen };
  if(tab==='league-news'&&hasLeagueDesk(run)){ activePickerCleanup?.();activePickerCleanup=null;renderLeagueNews(host,app,route);return; }
  const restoring = Number.isFinite(restoreScroll);
  const direct = restoring || ['draft-intel', 'game-recaps', 'draft-followups'].includes(tab);
  paint(host, app, direct ? tab : '动态', selected, route);
  if (restoring) requestAnimationFrame(() => {
    if (app.state === run && app.screen === 'social') window.scrollTo({ top: restoreScroll, behavior: 'instant' });
  });
  const s = ensureSocial(run);
  if (!direct && !s.guideSeen) {
    s.guideSeen = true;
    saveState(run);
    showSocialHandbook(app);
  }
  if (hype && !direct) requestAnimationFrame(() => host.querySelector('.soc-actions button')?.scrollIntoView({ block: 'center' }));
}

function paint(host, app, tab = '动态', selected, route = {}) {
  const run = app.state;
  const s = ensureSocial(run);
  const social = marketSummary(run);
  const nego = negotiationStatus(run);
  const seasonNo = run.seasonNo || 1;
  let selectedId = selected;
  activePickerCleanup?.();
  activePickerCleanup = null;
  const canWrap = (run.champion || run.offseason || ['result', 'offseason', 'legacy'].includes(run.phase))
    && s.wrapSeason !== seasonNo;
  const [back, backLabel] = backTarget(run);
  const leave = typeof route.onBack === 'function' ? route.onBack : () => { saveState(run); app.go(back); };

  host.innerHTML = '';
  const wrap = el('div.soc-page');
  wrap.style.setProperty('--team', paletteOf(run).primary);
  const nav = el('header.media-nav');
  nav.append(el('button', { text: '‹', 'aria-label': route.backLabel || backLabel, onclick: leave }),
    el('h1', { text: '球队社媒' }),
    el('span', { text: `本季剩 ${social.postsLeft} / ${SOCIAL_POSTS_PER_SEASON} 次` }));
  nav.append(el('button.media-handbook', { text: '手册', 'aria-label': '打开社媒手册', onclick: () => showSocialHandbook(app) }));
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
    fans.append(el('b.media-boost', {
      html: `升级后　<span class="nb">工资帽 +$1M</span>　<span class="nb">${stars ? '球星来投 +1 人' : '签约折扣多 1%'}</span>`,
    }));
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
  const coachStaff = coachStaffForTier(social.tier.id);
  const coachBox = el('div.coach-staff');
  coachBox.append(el('span', { text: '教练组解读' }), el('b', { text: coachStaff.name }),
    el('em', { text: `准确度 ${Math.round(coachStaff.acc * 100)}% · 候选 ${coachStaff.candidates} 个 · ${coachStaff.confidence}` }));
  coachBox.append(el('p', {
    text: social.next
      ? `粉丝升到「${social.next.name}」后升级为「${coachStaffForTier(social.next.id).name}」：教练组解读更准，不加球队能力。`
      : '已经是最高档教练组：赛前、节间和关键球的解读近乎明牌。',
  }));
  details.append(coachBox);
  const negoCard = el('div.soc-nego-card');
  negoCard.append(el('b', { text: `降薪谈判 · ${social.tier.name}` }));
  negoCard.append(el('p', {
    text: `单名最高降幅 ${nego.maxPct}% · ${negotiationStatusText(nego)}`,
  }));
  negoCard.append(el('button.btn.btn-outline.btn-sm.soc-nego-go', {
    type: 'button', text: '去谈判',
    onclick: () => paint(host, app, '谈判', selectedId, route),
  }));
  details.append(negoCard);
  wrap.append(hero);
  const negoStrip = el('div.soc-nego-strip');
  negoStrip.append(el('p', {}, [
    el('b', { text: '降薪谈判 · ' }),
    el('span', { text: negotiationStatusText(nego) }),
  ]));
  negoStrip.append(el('button.btn.btn-outline.btn-sm.soc-nego-go', {
    type: 'button', text: '去谈判',
    onclick: () => paint(host, app, '谈判', selectedId, route),
  }));
  wrap.append(negoStrip);
  const tabs = el('nav.media-tabs', { 'aria-label': '社媒栏目' });
  for (const [key, label] of [['动态', '动态'], ...(hasLeagueDesk(run)?[['league-news','联盟画报']]:[]), ['交易流言', '交易流言'], ['球市', '球市'], ['谈判', '降薪谈判'], ['draft-intel', '选秀风向'], ['draft-followups', '选秀后续'], ['game-recaps', '比赛战报']]) {
    const btn = el('button', {
      type: 'button', 'aria-pressed': String(tab === key),
      onclick: () => key==='league-news' ? renderLeagueNews(host,app,{backLabel:'‹ 球队社媒',onBack:()=>paint(host,app,tab,selectedId,route)}) : paint(host, app, key, selectedId, route),
    });
    btn.append(el('span.media-tab-label', { text: label }));
    if (key === '谈判') {
      const badge = nego.open && nego.maxPct > 0 && nego.candidates > 0 && nego.left > 0 ? String(nego.candidates) : '';
      if (badge) {
        btn.append(el('span.media-tab-badge', { text: badge, 'aria-hidden': 'true' }));
        btn.setAttribute('aria-label', `降薪谈判，${nego.open ? '可谈' : '休赛期可谈'} ${badge} 人`);
      } else {
        const note = nego.open
          ? (nego.maxPct <= 0 ? '先涨粉' : nego.left <= 0 ? '名额已满' : '暂无可谈')
          : '休赛期';
        btn.append(el('span.media-tab-note', { text: note }));
        btn.setAttribute('aria-label', `降薪谈判，${note}`);
      }
    }
    tabs.append(btn);
  }
  wrap.append(tabs);
  const openStats = (target, year = route.year) => openSocialStats(app, target, {
    ...route, tab, year, selected: selectedId, restoreScroll: window.scrollY,
    recapOpen: tab === 'game-recaps'
      ? [...wrap.querySelectorAll('details.soc-recap-card[open]')].map(node => node.dataset.recapId)
      : route.recapOpen,
  });
  if (tab === 'draft-followups') {
    wrap.append(draftFollowupPanel(run, draftFollowups(run), openStats));
    host.append(wrap);
    return;
  }
  if (tab === 'draft-intel') {
    wrap.append(draftIntelPanel(run, route.year, (year) => paint(host, app, tab, selectedId, { ...route, year }), openStats));
    host.append(wrap);
    return;
  }

  if (tab === 'game-recaps') {
    const { node, target, seriesTarget } = gameRecapsPanel(run, gameRecaps(run), route.recapId, {
      seriesId: route.seriesId,
      openIds: route.recapOpen,
      statLinksFor: (recap) => socialStatsLinks(socialStatTargets(run, { recap }), openStats),
    });
    wrap.append(node);
    host.append(wrap);
    if (target || seriesTarget) requestAnimationFrame(() => {
      const destination = target || seriesTarget;
      if (!destination.isConnected) return;
      (target ? target.querySelector('summary') : destination)?.focus({ preventScroll: true });
      destination.scrollIntoView({ block: 'start' });
    });
    return;
  }

  const guide = el('details.soc-guide');
  guide.append(el('summary', { text: '怎么用社媒影响比赛和交易？' }));
  const guideList = el('div.soc-guide-list');
  guideList.append(el('p', { text: '赛前喊话：涨粉 + 下一场随机抽「进攻 / 防守 / 节奏 / 默契」一种全队加成；占 1 次发帖额度（每季共 4 次），不花别的资源。' }));
  guideList.append(el('p', { text: subsidyBuffText(run,'回应流言：涨粉 + 本季交易对方承担 8% 薪资（新援按 92% 占帽），占用 1 次发帖额度。') }));
  guideList.append(el('p', { text: '力挺：目标球员 2 场手感 +0.25，稳定安全。点名批评：涨粉更高；受激将的性格接下来 3 场手感 +0.3；刚输球时普通性格也会得到 2 场 +0.1，但更衣室默契 -1；其余情况 2 场手感 -0.2、全队默契 -1。' }));
  guideList.append(el('p', { text: '赛季总结：一季一次、不占 4 次发帖额度，涨粉固定高于普通帖（冠军最多）。降薪谈判：休赛期按社媒档位开放名额和上限。' }));
  guide.append(guideList);
  if (tab === '动态') wrap.append(guide);

  const buffBox = buffStrip(run, social);
  if (buffBox) wrap.append(buffBox);

  const gains = postGains(run);
  const refresh = () => paint(host, app, tab, selectedId, route);
  const postButton = postControls(run, social, refresh);

  const mainCol = el('div.soc-main');
  if (tab === '动态') {
    const report = season15SocialNote(season15Story(run), recapId =>
      paint(host, app, 'game-recaps', selectedId, { ...route, recapId }));
    if (report) mainCol.append(report);
  }
  const roster = run.roster || [];
  const news = latestGameNews(run);
  const last = latestSocialGame(run);
  const featuredId = last?.playoff ? last.players?.us?.[0]?.id : news?.entry.top?.id;
  const storyHost = el('div');
  mainCol.append(storyHost);
  const paintStory = () => {
    const player = roster.find(p => p.id === selectedId) || roster.find(p => p.id === featuredId) || roster[0];
    if (!player) return;
    selectedId = player.id;
    const fires = criticismFires(player);
    const lost = lastGameLost(run);
    const persona = personalityOf(player);
    const story = el('article.soc-sec.media-story');
    const hasScore = Number.isFinite(last?.us) && Number.isFinite(last?.them);
    const line = hasScore ? `${last.us} 比 ${last.them}，${last.win ? '赢下' : '输掉'}这场后，`
      : last?.playoff ? '上一场季后赛后，' : '';
    const lead = last?.playoff ? last.title : news?.lead;
    const picker = playerPicker(roster, player, (id) => {
      selectedId = id;
      paintStory();
    });
    story.append(el('div.media-byline', {}, [el('b', { text: run.team.city + '篮球报' }), picker]),
      el('h2', { text: lead || line + '球队如何评价' + playerName(player) + '？' }));
    const art = el('div.media-photo');
    art.append(playerFace(player, { cls: 'media-player', num: false, lazy: false, run }),
      el('strong', { text: '#' + player.num }), el('span', { text: posLabel(player) + '  /  第 ' + seasonNo + ' 季' }));
    story.append(art,
      el('h3', { text: playerName(player) + ' · ' + persona.name }),
      el('p.media-effect' + (fires ? '.is-fired' : ''), {
        text: fires
          ? '受激将：点名批评反而来劲，接下来 3 场手感 +0.3'
          : lost
            ? '刚输球：点名批评可能激起回应，2 场手感 +0.1，但全队默契 -1'
            : '不吃这一套：点名批评后 2 场手感 -0.2、全队默契 -1',
      }));
    story.append(el('div.media-choice', {}, [
      postButton('公开力挺', gains.support, () => supportPlayer(run, player.id), 'btn-primary', '2 场手感 +0.25'),
      postButton('点名批评', gains.criticize, () => criticizePlayer(run, player.id), 'btn-outline.soc-critic', fires ? '3 场手感 +0.3' : lost ? '2 场手感 +0.1，默契 -1' : '2 场手感 -0.2，默契 -1'),
    ]));
    storyHost.replaceChildren(story);
  };
  paintStory();

  const ops = el('section.soc-sec');
  ops.append(sectionTitle('运营台'));
  ops.append(quotaNotice(social.postsLeft, '赛前喊话、力挺或批评球员、回应流言共用次数；'));
  const actions = el('div.soc-actions');
  actions.append(postButton('发一条赛前喊话', gains.hype, () => postHype(run), 'btn-primary', '随机：进攻/防守/节奏/默契'));
  if (canWrap) {
    actions.append(postButton('发赛季总结', gains.wrap, () => postSeasonWrap(run), 'btn-outline.btn-sm', '不占次数，涨粉最高', true));
  }
  ops.append(actions);

  mainCol.append(ops);

  const rumorsSec = el('section.soc-sec');
  rumorsSec.append(sectionTitle('交易流言', '可信度越高，回应涨粉越多。回应不占交易机会。'));
  const rumorBox = el('div.soc-rumors');
  const offers = run.trades?.offers?.length ? run.trades.offers : null;
  renderRumorList(rumorBox, run, offers, refresh);
  rumorsSec.append(rumorBox);
  if (regularTradeWindow(run).open) {
    rumorsSec.append(el('button.btn.btn-ghost.btn-sm', {
      text: '去交易市场看完整报价',
      onclick: () => { saveState(run); app.go('trade'); },
    }));
  }
  const negotiationSec = negotiationPanel(run, refresh);

  const pulse = recentPulse(run);
  if (pulse) mainCol.append(pulse);

  const latestRecap = gameRecaps(run)[0];
  if (latestRecap) mainCol.append(recapTeaser(run, latestRecap, () => {
    paint(host, app, 'game-recaps', selectedId, { ...route, recapId: latestRecap.id });
  }));

  if (draftFollowups(run).length) mainCol.append(el('button.soc-recap-teaser', {
    type: 'button', onclick: () => paint(host, app, 'draft-followups', selectedId, route),
  }, el('span', { text: '查看已结算的选秀后续' })));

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
  wrap.append(tab === '动态' ? mainCol : tab === '交易流言' ? rumorsSec : tab === '谈判' ? negotiationSec : details);
  if (tab === '球市' && social.next) wrap.append(el('p.soc-foot', {
    text: '升级后立即增加 $1M 工资帽、1% 签约与续约折扣、0.6 主场进攻。球星来投会在休赛期的自由市场出现。',
  }));
  host.append(wrap);
}

/** 当前生效的社媒效果：下一场加成、球员手感、本季交易折扣 */
function buffStrip(run, social) {
  const b = social.buffs;
  const items = [];
  if (b.team) items.push(`${b.team.text}（赛前喊话，还剩 ${b.team.games} 场）`);
  if (b.trade) items.push(subsidyBuffText(run,`本季交易 -${Math.round(b.trade.discount * 100)}% 薪资（流言回应）`));
  if (b.chem) items.push(`全队默契 ${b.chem.chem > 0 ? '+' : ''}${b.chem.chem}（还剩 ${b.chem.games} 场）`);
  for (const [id, v] of Object.entries(b.players || {})) {
    const p = (run.roster || []).find((x) => x.id === id);
    if (p) items.push(`${playerName(p)} ${v.form > 0 ? '手感 +' : '手感 -'}${Math.abs(v.form)}（${v.label || '发帖'}，还剩 ${v.games} 场）`);
  }
  if (!items.length) return null;
  const box = el('div.soc-buffs');
  box.append(el('b', { text: '生效中' }));
  for (const t of items) box.append(el('span', { text: t }));
  return box;
}

/** 降薪谈判：社媒档位、主动报价、手动谈判 */
export function negotiationPanel(run, refresh) {
  const sec = el('section.soc-sec');
  sec.append(sectionTitle('球队谈判桌', '社媒档位决定最高降幅和每季名额；同一份合同只谈一次，谈崩扣默契。'));
  const info = salaryCutInfo(run);
  const candidates = (run.roster || []).filter((p) => salaryCutEligibility(run, p, { ignorePhase: true }).ok).length;
  const stats = el('div.soc-nego-status');
  const stat = (label, value) => {
    const cell = el('div.soc-nego-stat');
    cell.append(el('span', { text: label }), el('b', { text: value }));
    return cell;
  };
  stats.append(stat('本季名额', `${info.left}/${info.slots}`),
    stat('最高降幅', `${Math.round(info.capPct * 100)}%`),
    stat(run.phase === 'offseason' ? '可谈人数' : '休赛期候选', String(candidates)));
  sec.append(stats);
  const line = el('p.soc-rumor-note', {
    text: `当前：${info.tier.name} · 单名最高降薪 ${Math.round(info.capPct * 100)}%${info.special ? '（冠军核心上限 15%）' : ''} · 本季名额 ${info.left}/${info.slots}`,
  });
  sec.append(line);
  if (info.capPct <= 0) {
    sec.append(el('p.off-empty', { text: '当前社媒档位还不能降薪，先把粉丝做上去。' }));
    return sec;
  }
  if (run.phase !== 'offseason') {
    sec.append(el('p.off-empty', { text: '降薪谈判只在休赛期开放；现在可以查看潜力和下一档目标。' }));
  }
  const finish = (res) => {
    if (!res?.ok) { if (res?.msg) toast(res.msg, 'bad'); return; }
    toast(res.msg || '完成', 'good');
    recomputeCap(run);
    saveState(run);
    announceAchievements(run);
    refresh();
  };

  const offer = voluntarySalaryCutOffer(run);
  if (offer) {
    const box = el('div.soc-offer');
    box.append(el('b', { text: `主动降薪：${offer.cn}` }));
    box.append(el('p', {
      text: `${offer.cn} 愿意主动降薪 ${Math.round(offer.pct * 100)}% 留队，每季腾出 $${money(offer.saved)}M；本季只有一个主动报价，不占手动谈判名额。`,
    }));
    const accept = el('button.btn.btn-primary.btn-sm', { text: '接受降薪' });
    accept.disabled = run.phase !== 'offseason';
    accept.onclick = () => finish(resolveVoluntaryCut(run, true));
    const decline = el('button.btn.btn-outline.btn-sm', { text: '婉拒' });
    decline.disabled = run.phase !== 'offseason';
    decline.onclick = () => finish(resolveVoluntaryCut(run, false));
    box.append(accept, decline);
    sec.append(box);
  }

  const list = el('div.market-list');
  const roster = (run.roster || []).slice().sort((a, b) => (b.price || 0) - (a.price || 0));
  let eligibleCount = 0;
  for (const p of roster) {
    const elig = salaryCutEligibility(run, p);
    const cut = p.salaryCut;
    if (!elig.ok && !cut?.used) continue;
    eligibleCount += 1;
    const row = el('div.market-player');
    const bio = el('div.market-bio');
    bio.append(el('b', { text: p.cn }), el('span', { text: `${p.pos} · 年薪 $${money(p.price || 0)}M · 合同 ${p.contract} 年` }));
    row.append(bio);
    if (cut?.used) {
      bio.append(el('small', {
        text: cut.failed ? `本季谈崩，这份合同不能再谈` : `已降薪 ${Math.round((cut.pct || 0) * 100)}%${cut.voluntary ? '（主动）' : ''}`,
      }));
      list.append(row);
      continue;
    }
    const w = salaryWillingness(run, p);
    bio.append(el('small', { text: `降薪意愿：${w.label} · 最多可谈 ${Math.round(w.acceptPct * 100)}%` }));
    bio.append(el('small', { text: '谈崩代价：全队默契 -1，持续 2 场' }));
    const controls = el('div.soc-cut-controls');
    const maxPct = Math.max(1, Math.round(info.capPct * 100));
    const defaultPct = Math.max(1, Math.round(w.acceptPct * 100) || 1);
    const input = el('input.soc-cut-range', { type: 'range', min: '1', max: String(maxPct), value: String(defaultPct), 'aria-label': `${p.cn} 降薪比例` });
    const savedText = (pct) => `${pct}% · 省 $${money((p.price || 0) * pct / 100)}M`;
    const val = el('span.soc-cut-val', { text: savedText(defaultPct) });
    input.oninput = () => { val.textContent = savedText(Number(input.value)); };
    const talk = el('button.btn.btn-outline.btn-sm', { text: '谈降薪' });
    talk.disabled = run.phase !== 'offseason' || info.left <= 0;
    talk.onclick = () => {
      const res = negotiateSalaryCut(run, p.id, Number(input.value) / 100);
      if (!res.ok) {
        recomputeCap(run);
        saveState(run);
        toast(res.msg, 'bad');
        refresh();
        return;
      }
      finish(res);
    };
    controls.append(input, val, talk);
    row.append(controls);
    list.append(row);
  }
  if (!eligibleCount) list.append(el('p.off-empty', { text: '现在没有可谈的球员：只谈队内薪资前三或核心球员，合同年请走续约。' }));
  sec.append(list);
  return sec;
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
  host.append(el('p.soc-rumor-note', { text: subsidyBuffText(run,'回应后本季交易：对方承担 8% 薪资（新援按 92% 计入工资帽）。') }));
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
      meta.append(postButton('公开回应', gains.rumor[r.trust], () => respondRumor(run, r), 'btn-outline.btn-sm', subsidyBuffText(run,'本季交易 -8% 薪资')));
    }
    card.append(meta);
    host.append(card);
  }
}
