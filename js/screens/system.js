// 体系先行：先定这支球队怎么打，再按位置一个个选人。
// 体系决定「核心位置」——那几个签位会开更高一档的牌。
import { el, toast } from '../ui/dom.js';
import { formation } from '../ui/formation.js';
import { SYSTEMS } from '../data/systems.js';
import { POS_CN } from '../sim/ratings.js';
import { saveState, CAP, DRAFT_SLOTS, slotRole } from '../state.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (run.phase === 'draft' || run.phase === 'lineup') { app.go(run.phase); return; }
  // 条件链里锁死体系的挑战：跳过这一页，直接用指定的体系
  if (run.forcedSystem) {
    run.system = run.forcedSystem;
    run.phase = 'draft';
    saveState(run);
    toast(`这一局体系锁定：${(SYSTEMS.find((s) => s.id === run.forcedSystem) || {}).name || run.forcedSystem}`, '');
    app.go('draft');
    return;
  }
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  host.innerHTML = '';

  const wrap = el('div.sys-pick');

  const head = el('div.sp-head');
  head.append(el('p.eyebrow', { html: '<i></i>02 / 03　选择体系' }));
  head.append(el('h1', { text: '这支队，准备怎么打？' }));
  head.append(el('p.sub', {
    html: `亮点标出<b>核心位置</b>。这些签位更容易抽到强将，也更贵。工资帽 $${run.baseCap || CAP}M。门槛达成吃满额，差一点按达成比例生效（最低 50%）。`,
  }));
  const back = el('button.btn.btn-ghost', { text: '← 修改球队' });
  back.onclick = () => { run.phase = 'team'; saveState(run); app.go('team'); };
  head.prepend(back);
  wrap.append(head);

  const grid = el('div.sp-grid');
  SYSTEMS.forEach((sys) => {
    const on = run.system === sys.id;
    const card = el('button.sys-card.sp-card' + (on ? '.is-on' : ''));
    const top = el('div.sys-top');
    top.append(el('b', { text: sys.name }));
    top.append(el('span.tag', { text: sys.tag }));
    card.setAttribute('aria-pressed', String(on));
    card.append(top, formation(sys));
    card.append(el('p.sys-desc', { text: sys.desc }));

    const core = el('div.sp-core');
    core.append(el('span', { text: '核心位置' }));
    for (const pos of sys.core || []) core.append(el('em', { text: POS_CN[pos] || pos }));
    card.append(core);

    const eff = el('div.sys-effect');
    for (const [k, v] of Object.entries(sys.effect)) {
      if (!v) continue;
      const label = { off: '进攻', def: '防守', play: '组织', reb: '篮板', phys: '体能', clutch: '关键', pace: '节奏', chem: '默契' }[k] || k;
      eff.append(el('span' + (v > 0 ? '.up' : '.down'), { text: `${v > 0 ? '+' : ''}${v} ${label}` }));
    }
    card.append(eff);

    const req = el('div.sys-req');
    req.textContent = sys.req
      ? `门槛：${sys.req.label}（未达按比例，最低 ${Math.round((sys.partial ?? 0.5) * 100)}%）`
      : '门槛：无（稳定全额）';
    card.append(req);

    card.onclick = () => {
      run.system = sys.id;
      saveState(run);
      const keyboard = card.matches(':focus-visible');
      paint(host, app);
      if (keyboard) host.querySelector('.sp-card.is-on')?.focus({ preventScroll: true });
    };
    grid.append(card);
  });
  wrap.append(grid);
  wrap.append(el('p.sp-note', {
    text: '效果都会作用到比赛：进攻/防守→命中率，篮板→前场篮板，组织→失误/助攻/出手质量，关键→最后三分钟（分差不超过 9 分），体能→体力消耗，默契→失误/助攻，节奏→回合数（双方同加）。',
  }));

  // 选秀顺序预览
  const order = el('div.sp-order');
  order.append(el('span.sp-order-label', { text: '选秀顺序' }));
  DRAFT_SLOTS.forEach((s, i) => {
    const role = slotRole(run, i);
    const chip = el('span.sp-slot.' + role);
    chip.append(el('em', { text: String(i + 1) }));
    chip.append(el('b', { text: s.label }));
    order.append(chip);
  });
  wrap.append(order);

  const bar = el('div.sp-bar');
  const info = el('div.sp-info');
  if (run.system) {
    const sys = SYSTEMS.find((s) => s.id === run.system);
    info.innerHTML = `已选：<b>${sys.name}</b>　核心位置 <b>${(sys.core || []).map((p) => POS_CN[p]).join(' / ')}</b>`;
  } else {
    info.innerHTML = '还没选体系';
  }
  bar.append(info);
  const go = el('button.btn.btn-primary.btn-xl', { html: '进入选秀 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>' });
  go.disabled = !run.system;
  go.onclick = () => {
    if (!run.system) { toast('先选一套体系', 'bad'); return; }
    run.systemLocked = true;
    run.phase = 'draft';
    saveState(run);
    app.go('draft');
  };
  bar.append(go);
  wrap.append(bar);

  host.append(wrap);
}
