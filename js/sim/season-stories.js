// 支线不消费比赛随机数。渲染只做预览；确认时再次校验时点、对象、旧数值，整笔记账。
import { STORIES } from '../data/stories.js';
import { editionsOf, personIdOf } from '../data/player-editions.js';

export const STORY_GAMES = [1, 4, 7]; // 第 2、5、8 场前
const TRAIN = { def: '防守', chem: '默契', off: '进攻', phys: '体能' };
const money = (n) => `$${n.toFixed(1)}M`;
const round1 = (x) => Math.round(x * 10) / 10;

function isActiveRookie(run, p, year) {
  if (!p?.rookie || p.injury || !p.cn) return false;
  if (p.realRookie) {
    // 真人的 rookie 标记会保留终身；选秀认的是同一人所有时期中最早的登场年。
    const forms = editionsOf(personIdOf(p));
    const debut = run.league?.debut;
    return !!debut && forms.some((f) => Number.isInteger(debut[f.id])) &&
      Math.min(...forms.map((f) => debut[f.id] ?? 1)) === year;
  }
  const cohort = /^rk(\d+)-/.exec(p.id);
  return !!cohort && Number(cohort[1]) + 1 === year;
}

function factsOf(run, year, idx) {
  const roster = run.roster || [];
  const result = run.season.games[idx - 1]?.result;
  const last = Number.isFinite(result?.us) && Number.isFinite(result?.them)
    ? { us: result.us, them: result.them, win: result.us > result.them, loss: result.us < result.them } : null;
  const next = run.season.games[idx];
  const record = run.rivalries?.[next.oppId];
  const rival = record?.meetings >= 2 && Number.isInteger(record.w) && record.l > 0
    ? { ...record, name: next.oppName || record.name || '老对手' } : null;
  const hurt = roster.reduce((best, p) => p?.cn && Number.isInteger(p.injury) && p.injury > (best?.injury || 0) ? p : best, null);
  return { last, hurt, rival, rookie: roster.find((p) => isActiveRookie(run, p, year)) };
}

function optionFor(run, facts, opt) {
  let change;
  if (opt.cap && Number.isFinite(run.cap)) {
    const before = run.cap, after = round1(before + opt.cap);
    change = { kind: 'cap', amount: opt.cap, before, after, text: `本季可用预算 ${money(before)} → ${money(after)}` };
  } else if (opt.heal && facts.hurt) {
    const { id, cn, injury: before } = facts.hurt;
    const after = Math.max(0, before - opt.heal);
    change = { kind: 'heal', playerId: id, before, after, text: `${cn} · 伤停 ${before} → ${after} 场` };
  } else if (opt.train && run.training) {
    const before = run.training[opt.train] ?? 0;
    if (!Number.isInteger(before) || before < 0 || before >= 3) return null;
    change = { kind: 'train', skill: opt.train, before, after: before + 1, text: `全队${TRAIN[opt.train]}训练 ${before} → ${before + 1} 级` };
  }
  if (!change) return null;
  // stale DOM（例如签人后预算变化）不能把新数值/新对象当作旧选项结算。
  const key = JSON.stringify([change.kind, change.playerId || change.skill || null, change.before, change.after]);
  return { key, label: opt.label, change };
}

/** 只返回有事实依据、至少能兑现一个结果的故事。旧档里不合条件的待选故事会被重选。 */
export function seasonStory(run) {
  const idx = run?.season?.idx;
  if (run?.phase !== 'season' || !STORY_GAMES.includes(idx) || !run.season.games?.[idx] || run.season.games[idx].result) return null;
  const seasonNo = run.seasonNo || 1;
  const key = `${seasonNo}:${idx}`;
  const log = run.storyLog || [];
  if (log.some((s) => s.key === key)) return null;
  const facts = factsOf(run, seasonNo, idx);
  const applies = { owner: facts.hurt, media: facts.last?.loss, locker: facts.last?.loss, rookie: facts.rookie, fans: true, rival: facts.rival };
  const available = STORIES.filter((s) => applies[s.id]).map((s) => ({
    key, idx, seasonNo, id: s.id, tag: s.tag, title: s.title, body: s.body(facts),
    options: s.options.map((opt) => optionFor(run, facts, opt)).filter(Boolean),
  })).filter((s) => s.options.length);
  if (!available.length) return null;
  const pending = run.storyPending?.key === key && available.find((s) => s.id === run.storyPending.id);
  const fresh = available.filter((s) => !log.some((e) => e.seasonNo === seasonNo && e.id === s.id));
  const pool = fresh.length ? fresh : available;
  const specific = pool.filter((s) => s.id !== 'fans');
  const choices = specific.length ? specific : pool;
  const seed = ((run.seed || 1) ^ Math.imul(idx, 2654435761) ^ Math.imul(seasonNo, 97)) >>> 0;
  const selected = pending || choices[seed % choices.length];
  if (selected.options.length === 1) {
    selected.options.push({ key: 'pass', label: '照常训练', change: { kind: 'pass', text: '保留原安排，不领额外奖励' } });
  }
  return selected;
}

/** 按赛季 + 场次记账；同一存档重绘、双击及读档后都不能重复领取。 */
export function resolveStory(run, expected, optionKey) {
  const live = seasonStory(run);
  if (!live || !expected || live.key !== expected.key || live.id !== expected.id ||
      run.storyPending?.key !== live.key || run.storyPending.id !== live.id) return null;
  const opt = live.options.find((o) => o.key === optionKey);
  if (!opt) return null;
  const delta = opt.change;
  if (delta.kind === 'cap') {
    const old = run.season.storyCapBonus;
    run.season.storyCapBonus = round1((Number.isFinite(old) ? old : 0) + delta.amount);
    run.cap = delta.after;
  } else if (delta.kind === 'heal') {
    const p = run.roster.find((x) => x.id === delta.playerId);
    if (!p || p.injury !== delta.before) return null;
    p.injury = delta.after;
    if (!p.injury) p.playHurt = false;
  } else if (delta.kind === 'train') {
    run.training[delta.skill] = delta.after;
  }
  const receipt = { key: live.key, idx: live.idx, seasonNo: live.seasonNo, id: live.id, title: live.title, option: opt.label, change: delta };
  (run.storyLog ||= []).push(receipt);
  run.storyPending = null;
  return receipt;
}
