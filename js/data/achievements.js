// 成就：收在 localStorage 里，跨局累计。
// 判定放在结算时统一做，少写一堆散落在各处的事件钩子。
import { isExpandedSeason } from '../sim/season-format.js';
import { overallOf } from '../sim/ratings.js';

export const ACHIEVEMENTS = [
  { id: 'first-win', name: '开门红', desc: '赢下第一场正式比赛', icon: '★' },
  { id: 'playoffs', name: '拿到门票', desc: '打进季后赛', icon: '◆' },
  { id: 'sweep', name: '横扫', desc: '一个系列赛里一场没输', icon: '▲' },
  { id: 'comeback', name: '逆风局', desc: '落后 12 分以上还能翻盘', icon: '↺' },
  { id: 'shootout', name: '打疯了', desc: '单场拿到 130 分以上', icon: '⚡' },
  { id: 'bargain', name: '抄底大师', desc: '签到一个真实身价比实付高 8M 的人', icon: '$' },
  { id: 'iron-run', name: '铁人', desc: '整届比赛没有做过一笔交易（含买断）', icon: '◍' },
  { id: 'no-star', name: '平民冠军', desc: '阵容里没有 90 分以上的球员还夺冠', icon: '✧' },
  { id: 'cinderella', name: '灰姑娘', desc: '以第 7 或第 8 种子夺冠', icon: '☾' },
  { id: 'champion', name: '冠军', desc: '捧起总冠军奖杯', icon: '♛' },
  { id: 'free-champ', name: '自选之王', desc: '在娱乐局「自由组队」里夺冠', icon: '✦' },
  { id: 'tight-champ', name: '紧箍咒之王', desc: '在娱乐局「紧箍咒」里夺冠', icon: '$' },
  { id: 'era-champ', name: '年代之王', desc: '在娱乐局「80–90 年代」里夺冠', icon: '◈' },
  { id: 'nostar-champ', name: '无超巨之王', desc: '在娱乐局「无超巨」里夺冠', icon: '✧' },
  { id: 'chain-4', name: '链式通关', desc: '通关挑战最后一关「上古时代」', icon: 'Ⅳ' },
  { id: 'forty', name: '得分机器', desc: '有球员单场拿到 40 分', icon: '✸' },
  { id: 'triple-double', name: '三双', desc: '有球员单场打出三双', icon: '❖' },
  { id: 'buzzer', name: '压哨绝杀', desc: '终场前 1 秒内投进制胜球', icon: '⌛' },
  { id: 'social-first', name: '开门营业', desc: '发出第一条球队社媒', icon: '✎' },
  { id: 'social-100k', name: '十万球迷', desc: '球队社媒粉丝达到 10 万', icon: '◉' },
  { id: 'social-1m', name: '百万流量', desc: '球队社媒粉丝达到 100 万', icon: '✦' },
  { id: 'market-big', name: '大球市', desc: '把球队经营到 250 万粉丝，成为大球市', icon: '⌂' },
  { id: 'social-10m', name: '顶流豪门', desc: '球队社媒粉丝达到 1000 万', icon: '♕' },
  { id: 'dynasty-10', name: '十年树木', desc: '带队打满 10 个赛季', icon: 'Ⅹ' },
];

const KEY = 'r2r.ach';

export function loadUnlocked() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

export function saveUnlocked(list) {
  try { localStorage.setItem(KEY, JSON.stringify(Array.from(new Set(list)))); } catch (e) { /* ignore */ }
}

/** 依据一局的结果算出「现在满足哪些」，返回新解锁的 id 数组 */
export function checkAchievements(run) {
  const local = isExpandedSeason(run);
  const have = new Set(local ? run.achievements || [] : loadUnlocked());
  const hit = [];
  const add = (id) => { if (!have.has(id)) { have.add(id); hit.push(id); } };

  const stats = run.stats || {};
  if (stats.wins > 0) add('first-win');
  if (run.season && run.season.seed && run.season.seed <= 8) add('playoffs');
  if (stats.sweep) add('sweep');
  if (stats.comeback) add('comeback');
  if ((stats.bestScore || 0) >= 130) add('shootout');
  if (stats.forty > 0 || stats.fifty > 0) add('forty');
  if (stats['triple-double'] > 0) add('triple-double');
  if (stats.buzzer > 0) add('buzzer');
  if ((run.roster || []).some((p) => (p.discount || 0) >= 8)) add('bargain');
  if (!run.trades || !(run.trades.count ?? (run.trades.done ? 1 : 0))) {
    if (run.phase === 'result' || run.champion) add('iron-run');
  }
  if (run.champion) {
    add('champion');
    const maxOvr = Math.max(0, ...(run.roster || []).map((p) => overallOf(p.r)));
    if (maxOvr < 90) add('no-star');
    if (run.season.seed >= 7) add('cinderella');
    // 单赛季挑战：每个挑战/自选模式夺冠都有专属成就
    const cid = run.challenge?.id;
    if (run.mode === 'free' && (!cid || cid === 'standard' || cid === 'free')) add('free-champ');
    if (cid === 'tight-cap') add('tight-champ');
    if (cid === 'era-90s') add('era-champ');
    if (cid === 'no-superstar') add('nostar-champ');
    if (cid === 'chain-old') add('chain-4');
  }
  const social = run.social || {};
  const followers = Number(social.followers) || 0;
  if ((social.posts || 0) > 0) add('social-first');
  if (followers >= 100000) add('social-100k');
  if (followers >= 1000000) add('social-1m');
  if (followers >= 2500000) add('market-big');
  if (followers >= 10000000) add('social-10m');
  const seasonsDone = Math.max(run.career?.seasons || 0, run.phase === 'result' ? (run.seasonNo || 1) : 0);
  if (seasonsDone >= 10) add('dynasty-10');
  if (local) run.achievements = [...have];
  else saveUnlocked([...have]);
  return hit.map((id) => ACHIEVEMENTS.find((a) => a.id === id)).filter(Boolean);
}
