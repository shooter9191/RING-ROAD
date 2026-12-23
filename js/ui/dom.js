// 一些到处都要用的小工具。不引框架，够用就行。

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** 建元素：el('div.cls', {attr}, [children]) */
export function el(tag, attrs = {}, children = []) {
  const [name, ...classes] = tag.split('.');
  const node = document.createElement(name || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  const kids = Array.isArray(children) ? children : [children];
  for (const c of kids) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 稳定字符串哈希，用来在没有随机源时取色/取号 */
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 可复现随机数（mulberry32）：一局一个种子，读档后仍然一致 */
export function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const randInt = (r, lo, hi) => Math.floor(r() * (hi - lo + 1)) + lo;
export const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
export const shuffle = (r, arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export const fmtMoney = (m) => (m >= 1 ? `${Math.round(m * 10) / 10}` : `${m}`);
export const pad2 = (n) => String(n).padStart(2, '0');
export const pct = (w, l) => (w + l === 0 ? '.000' : (w / (w + l)).toFixed(3).replace(/^0/, ''));

let toastTimer = 0;
export function toast(msg, kind = '') {
  const root = $('#toastRoot');
  if (!root) return;
  const t = el('div.toast' + (kind ? '.' + kind : ''), { text: msg });
  root.replaceChildren(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 280);
  }, 2500 + Math.min(1800, Math.max(0, msg.length - 20) * 45));
}

let activeModalClose = null;

/** 关掉当前弹窗（ESC、点遮罩、按钮都走这里） */
export function closeModal() {
  if (activeModalClose) {
    const fn = activeModalClose;
    activeModalClose = null;
    fn();
  }
}

// 自绘回放和普通弹窗共用一套键盘边界。上层回放打开时，下层弹窗暂停抢焦点。
const focusScopes = [];
export function containDialogFocus(box, { onEscape = null } = {}) {
  focusScopes.push(box);
  box.tabIndex = -1;
  const active = () => focusScopes.at(-1) === box;
  const focusable = () => Array.from(box.querySelectorAll('button,a[href],input,select,textarea,summary,[tabindex]'))
    .filter(n => n.tabIndex >= 0 && !n.disabled && !n.closest('[hidden],[inert]') && n.getClientRects().length);
  const focusFirst = () => (focusable()[0] || box).focus({ preventScroll:true });
  const onFocus = e => { if (active() && !box.contains(e.target)) focusFirst(); };
  const onKey = e => {
    if (!active()) return;
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation(); onEscape?.();
    } else if (e.key === 'Tab') {
      const nodes = focusable(), current = document.activeElement;
      const edge = e.shiftKey ? nodes[0] : nodes[nodes.length - 1];
      if (current === edge || !nodes.includes(current)) {
        e.preventDefault();
        (nodes[e.shiftKey ? nodes.length - 1 : 0] || box).focus({ preventScroll:true });
      }
    } else if ((e.key === 'Enter' || e.key === ' ') && !box.contains(e.target)) {
      e.preventDefault(); e.stopImmediatePropagation(); focusFirst();
    }
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('focusin', onFocus, true);
  focusFirst();
  return () => {
    const i = focusScopes.lastIndexOf(box);
    if (i >= 0) focusScopes.splice(i, 1);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocus, true);
  };
}

export function modal({ title, body, actions = [], wide = false, dismissible = true, onClose = null, trapFocus = false }) {
  const root = $('#modalRoot');
  if (!root) return { close() {}, box: null, root: null };
  if (activeModalClose) closeModal();

  const opener = trapFocus ? document.activeElement : null;
  let releaseFocus;
  const onKey = e => {
    if (dismissible && e.key === 'Escape' && !focusScopes.length) { e.preventDefault(); close(); }
  };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    root.classList.remove('is-open');
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
    if (releaseFocus) releaseFocus();
    else document.removeEventListener('keydown', onKey);
    if (activeModalClose === close) activeModalClose = null;
    if (onClose) { try { onClose(); } catch (e) { /* 关闭回调出错不该影响弹窗 */ } }
    else if (opener?.isConnected) opener.focus({ preventScroll:true });
  };

  const box = el('div.modal' + (wide ? '.modal-wide' : ''));
  box.append(el('h3', { text: title }));
  if (typeof body === 'string') box.append(el('p', { html: body }));
  else if (body) box.append(body);
  const bar = el('div.modal-actions');
  for (const a of actions) {
    bar.append(el('button.btn.' + (a.kind || 'btn-outline'), {
      text: a.label,
      onclick: () => { if (a.onClick) a.onClick(); if (a.keepOpen !== true) close(); },
    }));
  }
  if (actions.length) box.append(bar);
  root.innerHTML = '';
  root.append(box);
  root.classList.add('is-open');
  document.body.classList.add('modal-open');
  if (trapFocus) {
    box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true'); box.setAttribute('aria-label',title);
    releaseFocus = containDialogFocus(box, { onEscape: dismissible ? close : null });
  } else document.addEventListener('keydown', onKey);
  root.onclick = (e) => { if (dismissible && e.target === root) close(); };
  activeModalClose = close;
  return { close, box, root };
}

export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
