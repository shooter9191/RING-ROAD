// 建队：城市 / 队名 / 配色，进盲选之前先把这支球队变成"你的"。
import { el } from '../ui/dom.js';
import { jerseySvg, lighten, darken } from '../ui/cards.js';
import { applyTeamTheme } from '../ui/theme.js';
import { CITIES, NICKNAMES, PALETTES } from '../data/league.js';
import { saveState, CAP, ROSTER_SIZE } from '../state.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }

  host.innerHTML = '';
  const wrap = el('div.teamsetup');

  const head = el('div.ts-head');
  head.append(el('p.eyebrow', { html: '<i></i>01 / 03　创建球队' }));
  head.append(el('h1', { text: '给这支队一个名字' }));
  head.append(el('p.sub', { text: `工资帽 $${run.baseCap || CAP}M，${ROSTER_SIZE} 个签约席位。选好主场、队名和球衣配色。` }));
  const back = el('button.btn.btn-ghost', { text: '← 返回首页' });
  back.onclick = () => { saveState(run); app.go('title'); };
  head.prepend(back);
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

  const length = el('section.ts-sec');
  length.append(el('h3', { text: '王朝长度' }));
  const choices = el('div.chips');
  const hint = el('p.ts-note');
  for (const [limit, label] of [[15, '15 季 · 标准'], [50, '50 季 · 长线']]) {
    const button = el('button.chip', { text: label });
    button.dataset.limit = limit;
    button.onclick = () => { run.dynastyLimit = limit; sync(); };
    choices.append(button);
  }
  length.append(choices, hint);
  form.append(length);

  const actions = el('div.ts-actions');
  const go = el('button.btn.btn-primary.btn-xl', { html: '定下队名 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>' });
  go.onclick = () => {
    run.phase = 'system';
    saveState(run);
    app.go('system');
  };
  actions.append(go);
  actions.append(el('p.ts-note', { text: '下一步，确定核心位置和打法。' }));
  form.append(actions);

  grid.append(form);
  wrap.append(grid);
  host.append(wrap);

  function sync() {
    const t = run.team;
    applyTeamTheme(run);
    stage.dataset.abbr = t.abbr;
    // 预览
    jerseyWrap.innerHTML = '';
    jerseyWrap.style.setProperty('--team', t.palette.primary);
    jerseyWrap.style.setProperty('--team-lt', lighten(t.palette.primary, 0.35));
    jerseyWrap.style.setProperty('--team-dk', darken(t.palette.primary, 0.45));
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
    for (const button of choices.children) {
      const selected = Number(button.dataset.limit) === (run.dynastyLimit ?? 50);
      button.classList.toggle('is-on', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    hint.textContent = run.dynastyLimit === 15
      ? '第 15 季休赛期收官，也可延长到 50 季。'
      : '挑战半世纪成就。每年休赛期都可以提前收官。';
    host.querySelectorAll('.palettes .palette').forEach((c) => c.classList.remove('is-on'));
    host.querySelector(`.chips .chip[data-id="${CITIES.find((c) => c.name === t.city)?.id}"]`)?.classList.add('is-on');
    host.querySelectorAll('.chips')[1]?.querySelector(`.chip[data-id="${NICKNAMES.find((n) => n.name === t.name)?.id}"]`)?.classList.add('is-on');
    host.querySelector(`.palette[data-id="${t.palette.id}"]`)?.classList.add('is-on');
  }

  sync();
}
