import { loadChain, clearedStages } from './chain-rewards.js';
// 单赛季局（挑战 / 娱乐局）的通关徽章：拿到总冠军才点亮，跨局累计。
// 每日/每周走种子榜，标准局走王朝排行榜，都不发徽章。
export const BADGES = [
  { id: 'free', name: '自由组队冠军', desc: '娱乐局「自由组队」单赛季夺冠', icon: '✦' },
  { id: 'tight-cap', name: '紧箍咒冠军', desc: '娱乐局「紧箍咒」单赛季夺冠', icon: '$' },
  { id: 'era-90s', name: '年代冠军', desc: '娱乐局「80–90 年代」单赛季夺冠', icon: '◈' },
  { id: 'no-superstar', name: '无超巨冠军', desc: '娱乐局「无超巨」单赛季夺冠', icon: '✧' },
  { id: 'chain-cap', name: '链一通关', desc: '挑战「链一 · 紧箍咒」通关', icon: 'Ⅰ' },
  { id: 'chain-nostar', name: '链二通关', desc: '挑战「链二 · 没有超巨」通关', icon: 'Ⅱ' },
  { id: 'chain-twin', name: '链三通关', desc: '挑战「链三 · 双塔到底」通关', icon: 'Ⅲ' },
  { id: 'chain-old', name: '链四通关', desc: '挑战「链四 · 上古时代」通关', icon: 'Ⅳ' },
];

const KEY = 'r2r.badges';

function storedBadges() {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

export function loadBadges() {
  return [...new Set([...storedBadges(), ...clearedStages(loadChain())])];
}

/** 记一枚徽章；新点亮返回 true */
export function markBadge(id) {
  const list = storedBadges();
  if (!id || list.includes(id)) return false;
  list.push(id);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { return false; }
  return true;
}

export function badgeById(id) {
  return BADGES.find((b) => b.id === id) || null;
}
