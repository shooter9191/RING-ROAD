// 新手引导：从首页或玩法说明里主动打开。
// 先打一回合或看原有四步指南。只有明确选“开始标准局”才交给正常开档流程。
import { el, modal, closeModal } from './dom.js';
import { showDrill } from './coach-drill.js';

const KEY = 'r2r.onboarded';

export function isOnboarded() {
  try { return localStorage.getItem(KEY) === '1'; } catch (e) { return true; }
}

function markOnboarded() {
  try { localStorage.setItem(KEY, '1'); } catch (e) { /* 忽略 */ }
}

const STEPS = [
  {
    icon: '🏀',
    title: '先建队',
    lines: [
      '起个城市和队名，挑一套配色——这支队就是你的。',
      '然后选一套**体系**：它会决定你的「核心位置」，那几个签位开出来的牌会更强。',
      '最后按 1 到 5 号位**依次盲选 8 个人**。前两签是核心，中间是绿叶，最后三签是板凳。',
    ],
  },
  {
    icon: '🃏',
    title: '选人看什么',
    lines: [
      '每张暗牌只公开：**位置、身价、球探区间、一条身份线索**。',
      '工资帽 $140M 要分给 8 个人：每个空位至少预留 $4M。选中候选人，就能看到签后还剩多少。',
      '位置契合很重要——把人放在不熟的位置，他的所有能力都会按比例打折。',
    ],
  },
  {
    icon: '⏱',
    title: '一场比赛怎么指挥',
    lines: [
      '**赛前侦察**：看对方五人和教练组解读，选一条赛前部署（夹击核心 / 收缩护框 / 提速对攻）。',
      '比赛中分节指挥，节间可以换战术、换人、指定「这一节主打谁」。',
      '**第四节最后三分钟内，分差不超过 9 分**时进入关键回合：参考教练组对防守的估计，挑打法、定操刀球员。对手的隐藏计划赛后才揭晓。',
    ],
  },
  {
    icon: '🏆',
    title: '长期怎么玩',
    lines: [
      '普通王朝每季 10 场，独立实验每季 15 场且不上正式榜。前八进季后赛，休赛期再续约、选秀、交易。',
      '标准局一个王朝最多 15 季，每年休赛期都可以提前收官。只计算已挂上穹顶的退役球衣，按**穹顶总分**参与排行。',
      '挑战（条件链，只能盲选）和娱乐局（自由组队 / 紧箍咒 / 年代 / 无超巨，只能自选）都是**单赛季**：拿总冠军才算通关，有专属成就和徽章，不上排行榜。每日 1 季、每周 5 季上种子榜；这些短局起步球市 9 万粉、发帖涨粉翻倍。',
      '球探每年会标一个「天选之子」——可能是十年一遇，也可能看走眼；花 $3M 买报告才看得到体测。',
    ],
  },
];

export function showOnboarding({ force = false } = {}) {
  if (!force && isOnboarded()) return;
  let step = 0;
  const body = el('div.ob-body');
  const card = el('div.ob-card');
  const dots = el('div.ob-dots');
  const nav = el('div.ob-nav');
  body.append(card, dots, nav);

  const trigger = document.activeElement;
  const m = modal({ title: '60 秒上手', body, actions: [], wide: true, dismissible: true,
    onClose: () => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }); } });
  if (!m.box) return m;
  m.box.setAttribute('role', 'dialog');
  m.box.setAttribute('aria-modal', 'true');
  m.box.setAttribute('aria-label', '60 秒上手');
  // 弹窗里只移动本地焦点，不让 Tab 误触后面的继续存档或开新局。
  m.box.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const tabs = [...m.box.querySelectorAll('button:not(:disabled)')];
    const first = tabs[0], last = tabs.at(-1);
    if (tabs.length && e.shiftKey && (document.activeElement === first || !tabs.includes(document.activeElement))) {
      e.preventDefault(); last.focus();
    } else if (tabs.length && !e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  });
  const start = () => {
    markOnboarded();
    closeModal();
    document.querySelector('[data-act="mode-standard"]')?.click();
  };
  const drill = () => {
    body.dataset.mode = 'drill';
    dots.hidden = true;
    showDrill({ card, nav, guide: () => { step = 0; paint(); }, start, leave: closeModal });
  };

  function paint() {
    body.dataset.mode = 'guide';
    dots.hidden = false;
    const s = STEPS[step];
    card.innerHTML = '';
    card.append(el('div.ob-icon', { text: s.icon }));
    const heading = el('h4', { text: s.title, tabindex: '-1' });
    card.append(heading);
    const ul = el('ul.ob-lines');
    for (const line of s.lines) {
      const li = el('li');
      li.innerHTML = line.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      ul.append(li);
    }
    card.append(ul);

    dots.innerHTML = '';
    STEPS.forEach((_, i) => dots.append(el('i' + (i === step ? '.is-on' : ''))));

    nav.innerHTML = '';
    if (step > 0) {
      const prev = el('button.btn.btn-ghost', { text: '上一步' });
      prev.onclick = () => { step -= 1; paint(); };
      nav.append(prev);
    }
    const next = el('button.btn.btn-primary', {
      text: step === STEPS.length - 1 ? '开始一局' : '下一步',
    });
    next.onclick = () => {
      if (step === STEPS.length - 1) {
        start();
        return;
      }
      step += 1;
      paint();
    };
    nav.append(next);
    const skip = el('button.btn.btn-ghost.btn-sm', { text: '跳过，直接玩' });
    skip.onclick = () => { markOnboarded(); closeModal(); };
    nav.append(skip);
    heading.focus({ preventScroll: true });
  }

  drill();
  return m;
}
