// 建队：城市 / 队名 / 配色，进盲选之前先把这支球队变成"你的"。
import { el, toast } from '../ui/dom.js';
import { jerseySvg } from '../ui/cards.js';
import { CITIES, NICKNAMES, PALETTES } from '../data/league.js';
import { saveState, CAP, ROSTER_SIZE } from '../state.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }

  host.innerHTML = '';
  const wrap = el('div.teamsetup');

  const head = el('div.ts-head');
  head.append(el('p.eyebrow', { html: '<i></i>EXPANSION FRANCHISE · 2026' }));
  head.append(el('h1', { text: '给这支队一个名字' }));
  head.append(el('p.sub', { text: `联盟批给你们一个名额、$${run.baseCap || CAP}M 工资帽和 ${ROSTER_SIZE} 个签约席位。剩下的事，从名字开始。` }));
  wrap.append(head);

  const grid = el('div.ts-grid');

  /* ---- 左侧预览 ---- */
  const preview = el('div.ts-preview');
  const stage = el('div.ts-stage');
  stage.append(el('div.ts-glow'));
  const jerseyWrap = el('div.ts-jersey');
  preview.append(stage);
  stage.append(jerseyWrap);

  const info = el('div.ts-info');
  const badge = el('div.ts-badge');
  info.append(badge);
  const meta = el('div.ts-meta');
  info.append(meta);
  preview.append(info);
  grid.append(preview);

  /* ---- 右侧选项 ---- */
  const form = el('div.ts-form');

  const citySec = el('section.ts-sec');
  citySec.append(el('h3', { text: '城市' }));
  const cityRow = el('div.chips');
  for (const c of CITIES) {
    const b = el('button.chip', { text: c.name });
    b.onclick = () => { run.team.city = c.name; run.team.cityEn = c.en; sync(); };
    b.dataset.id = c.id;
    cityRow.append(b);
  }
  citySec.append(cityRow);
  form.append(citySec);

  const nameSec = el('section.ts-sec');
  nameSec.append(el('h3', { text: '队名' }));
  const nameRow = el('div.chips');
  for (const n of NICKNAMES) {
    const b = el('button.chip', { text: n.name });
    b.onclick = () => {
      run.team.name = n.name; run.team.nameEn = n.en; run.team.abbr = n.abbr; sync();
    };
    b.dataset.id = n.id;
    nameRow.append(b);
  }
  nameSec.append(nameRow);
  form.append(nameSec);

  const colorSec = el('section.ts-sec');
  colorSec.append(el('h3', { text: '配色' }));
  const colorRow = el('div.palettes');
  for (const p of PALETTES) {
    const b = el('button.palette');
    b.style.setProperty('--a', p.primary);
    b.style.setProperty('--b', p.secondary);
    b.append(el('i'));
    b.append(el('span', { text: p.name }));
    b.onclick = () => { run.team.palette = p; sync(); };
    b.dataset.id = p.id;
    colorRow.append(b);
  }
  colorSec.append(colorRow);
  form.append(colorSec);

  const actions = el('div.ts-actions');
  const go = el('button.btn.btn-primary.btn-xl', { html: '定下队名 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>' });
  go.onclick = () => {
    saveState(run);
    app.go('system');
  };
  actions.append(go);
  actions.append(el('p.ts-note', { text: '下一步选体系。体系会决定选秀时的核心位置。' }));
  form.append(actions);

  grid.append(form);
  wrap.append(grid);
  host.append(wrap);

  function sync() {
    const t = run.team;
    // 预览
    jerseyWrap.innerHTML = '';
    jerseyWrap.style.setProperty('--team', t.palette.primary);
    jerseyWrap.style.setProperty('--team-lt', lightenHex(t.palette.primary, 0.35));
    jerseyWrap.style.setProperty('--team-dk', darkenHex(t.palette.primary, 0.45));
    jerseyWrap.style.setProperty('--team2', t.palette.secondary);
    const jw = el('div', { html: jerseySvg(t.abbr) });
    jerseyWrap.append(jw.firstElementChild);
    const circle = el('div.ts-circle');
    circle.style.borderColor = t.palette.secondary + '44';
    stage.querySelector('.ts-circle')?.remove();
    stage.append(circle);

    badge.innerHTML = `<b>${t.city}</b><span>${t.name}</span>`;
    badge.style.setProperty('--a', t.palette.primary);
    badge.style.setProperty('--b', t.palette.secondary);
    meta.innerHTML = `<div><dt>队名</dt><dd>${t.city}${t.name}</dd></div>
      <div><dt>英文</dt><dd>${t.cityEn} ${t.nameEn}</dd></div>
      <div><dt>缩写</dt><dd>${t.abbr}</dd></div>`;

    host.querySelectorAll('.chips .chip').forEach((c) => c.classList.remove('is-on'));
    host.querySelectorAll('.palettes .palette').forEach((c) => c.classList.remove('is-on'));
    host.querySelector(`.chips .chip[data-id="${CITIES.find((c) => c.name === t.city)?.id}"]`)?.classList.add('is-on');
    host.querySelectorAll('.chips')[1]?.querySelector(`.chip[data-id="${NICKNAMES.find((n) => n.name === t.name)?.id}"]`)?.classList.add('is-on');
    host.querySelector(`.palette[data-id="${t.palette.id}"]`)?.classList.add('is-on');
  }

  sync();
  toast('挑一个城市和队名，剩下的交给球探');
}

function lightenHex(hex, amt = 0.35) {
  const n = hex.replace('#', '');
  const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
  const m = (c) => Math.round(c + (255 - c) * amt);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}
function darkenHex(hex, amt = 0.4) {
  const n = hex.replace('#', '');
  const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
  const m = (c) => Math.round(c * (1 - amt));
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}
