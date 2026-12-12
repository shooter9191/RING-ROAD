// 体系先行：先定这支球队怎么打，再按位置一个个选人。
// 体系决定「核心位置」——那几个签位会开更高一档的牌。
import { el, toast } from '../ui/dom.js';
import { SYSTEMS, checkSystem } from '../data/systems.js';
import { POS_CN } from '../sim/ratings.js';
import { saveState, CAP, DRAFT_SLOTS } from '../state.js';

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
  head.append(el('p.eyebrow', { html: '<i></i>PICK YOUR IDENTITY · 先定体系' }));
  head.append(el('h1', { text: '这支队，准备怎么打？' }));
  head.append(el('p.sub', {
    html: `先选一套体系，它会决定你的<b>核心位置</b>——那几个签位开出来的牌会更贵、更强。<br>
           然后按 1 到 5 号位依次选人，最后补三个替补（内线 / 锋线 / 后卫）。工资帽 $${run.baseCap || CAP}M。`,
  }));
  wrap.append(head);

  const grid = el('div.sp-grid');
  SYSTEMS.forEach((sys) => {
    const on = run.system === sys.id;
    const card = el('button.sys-card.sp-card' + (on ? '.is-on' : ''));
    const top = el('div.sys-top');
    top.append(el('b', { text: sys.name }));
    top.append(el('span.tag', { text: sys.tag }));
    card.append(top);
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
    req.textContent = sys.req ? `门槛：${sys.req.label}` : '门槛：无';
    card.append(req);

    card.onclick = () => {
      run.system = sys.id;
      saveState(run);
      paint(host, app);
    };
    grid.append(card);
  });
  wrap.append(grid);

  // 选秀顺序预览
  const order = el('div.sp-order');
  order.append(el('span.sp-order-label', { text: '选秀顺序' }));
  DRAFT_SLOTS.forEach((s, i) => {
    const role = i <= 1 ? 'core' : i >= 5 ? 'bench' : ((SYSTEM_OF(run)?.core || []).includes(s.pos) ? 'core' : 'green');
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
  void checkSystem;
}

function SYSTEM_OF(run) {
  return SYSTEMS.find((s) => s.id === run.system) || null;
}
