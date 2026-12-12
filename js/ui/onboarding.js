// 新手引导：第一次进来时自动弹一次，之后可以从「玩法说明」里再打开。
// 四步：建队 → 选人看什么 → 一场比赛怎么指挥 → 长期怎么玩。
import { el, modal, closeModal } from './dom.js';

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
      '工资帽 $140M 要分给 8 个人：把钱压在核心上，替补就靠新秀（$0 落选秀永远能签）。',
      '位置契合很重要——把人放在不熟的位置，他的所有能力都会按比例打折。',
    ],
  },
  {
    icon: '⏱',
    title: '一场比赛怎么指挥',
    lines: [
      '**赛前侦察**：看对方五人、打法，选一条赛前部署（夹击核心 / 收缩护框 / 提速对攻）。',
      '比赛中分节指挥，节间可以换战术、换人、指定「这一节主打谁」。',
      '**最后两分钟**是明牌博弈：看对面防守，挑打法（每种打法对那套防守的加成会写在卡上）、指定谁操刀。',
    ],
  },
  {
    icon: '🏆',
    title: '长期怎么玩',
    lines: [
      '10 场常规赛 → 前八进季后赛 → 休赛期处理老化 / 续约 / 选秀 / 交易。',
      '一个王朝最多 50 季。退役的球衣会挂上穹顶，最后按**穹顶总分**结算，上传到联网排行榜。',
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

  const m = modal({ title: '新手引导', body, actions: [], wide: true, dismissible: true });
  const head = m.box.querySelector('h3');
  if (head) head.textContent = '60 秒上手';

  function paint() {
    const s = STEPS[step];
    card.innerHTML = '';
    card.append(el('div.ob-icon', { text: s.icon }));
    card.append(el('h4', { text: s.title }));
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
        markOnboarded();
        closeModal();
        const start = document.querySelector('[data-act="start"]');
        if (start) start.click();
        return;
      }
      step += 1;
      paint();
    };
    nav.append(next);
    const skip = el('button.btn.btn-ghost.btn-sm', { text: '跳过，直接玩' });
    skip.onclick = () => { markOnboarded(); closeModal(); };
    nav.append(skip);
  }

  paint();
  return m;
}

/** 首页首次进入时自动弹一次（晚一点，等首屏画完） */
export function maybeOnboard() {
  if (isOnboarded()) return;
  setTimeout(() => showOnboarding(), 900);
}
