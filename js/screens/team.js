// 建队：城市 / 队名 / 配色，进盲选之前先把这支球队变成"你的"。
import { el } from '../ui/dom.js';
import { CUTS, playerUniform } from '../data/uniforms.js';
import { fittingView } from '../ui/kit-preview.js';
import { kitButton } from '../ui/kit-editor.js';
import { applyTeamTheme } from '../ui/theme.js';
import { CITIES, NICKNAMES, PALETTES } from '../data/league.js';
import { saveState, CAP, ROSTER_SIZE } from '../state.js';
import { runKind, runLabel } from '../data/challenges.js';
import { isExpandedSeason, regularSeasonLength, tradeWindowAfter } from '../sim/season-format.js';
import { paletteOf, dropActiveSkin, loadChain, activeSkin } from '../data/chain-rewards.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }

  host.innerHTML = '';
  const wrap = el('div.teamsetup');

  const head = el('div.ts-head');
  head.append(el('p.eyebrow', { html: '<i></i>01 / 03　创建球队' }));
  head.append(el('h1', { text: '给这支队一个名字' }));
  head.append(el('p.sub', { text: `工资帽 $${run.baseCap || CAP}M，${ROSTER_SIZE} 个签约席位。选好主场、队名和球衣。` }));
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
  const view = {};
  const fitting = fittingView(jerseyWrap, view);
  stage.append(jerseyWrap);
  preview.append(fitting.bar);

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
  colorSec.append(el('h3', { text: '球队配色' }));
  const colorRow = el('div.palettes');
  for (const p of PALETTES) {
    const b = el('button.palette');
    b.style.setProperty('--a', p.primary);
    b.style.setProperty('--b', p.secondary);
    b.append(el('i'));
    b.append(el('span', { text: p.name }));
    b.onclick = () => {
      run.team.palette = p;
      if (run.team.homeKit) {
        delete run.team.homeKit.special;
        delete run.team.homeKit.base;
        delete run.team.homeKit.trim;
      }
      dropActiveSkin();
      sync();
    };
    b.dataset.id = p.id;
    colorRow.append(b);
  }
  colorSec.append(colorRow);
  const skinNote = el('p.palette-skin-note', { hidden: true });
  colorSec.append(skinNote);
  form.append(colorSec);

  const kitSec = el('section.ts-sec');
  const cuts = el('div.ts-cuts');
  const kitHeading = el('div.kit-heading', {}, [el('div.kit-section-title',{},[
    el('small',{text:'UNIFORM SELECTION'}),el('h3', { text: '主场球衣' })]), kitButton(run, sync, view)]);
  const kitNote = el('p.ts-note');
  kitSec.append(kitHeading, cuts, kitNote);
  for (const [id, name] of CUTS) {
    const btn = el('button.chip', { text: name });
    btn.dataset.cut = id;
    btn.onclick = () => {
      if (run.team.homeKit) delete run.team.homeKit.special;
      run.team.uniform = id;
      sync();
    };
    cuts.append(btn);
  }
  form.append(kitSec);

  // 赛程长度：标准局固定 15 季；短赛程（自选/挑战/每日/每周）写清这局打多久、怎么算成功
  const shortMode = run.shortMode === true || !!run.period;
  const length = el('section.ts-sec');
  length.append(el('h3', { text: '赛程长度' }));
  if (shortMode) {
    const kind = runKind(run);
    const name = runLabel(run);
    length.append(el('p.ts-note', {
      text: run.period
        ? `${name}：盲选，${run.period.sprint === 1 ? '只打 1 季' : `打 ${run.period.sprint} 季`}，按种子榜计分，打完即结束。`
        : `${kind === 'casual' ? '娱乐局（自选）' : '挑战（盲选）'} · ${name}：单赛季，拿到总冠军才算通关（有专属成就和徽章），不计入王朝排行榜。`,
    }));
  } else if (isExpandedSeason(run)) {
    length.append(el('p.ts-note', { text: `实验王朝：每季 ${regularSeasonLength(run)} 场常规赛，打完第 ${tradeWindowAfter(run)} 场开放交易。王朝最多 15 季；战绩只留本机，不上正式榜。` }));
  } else {
    length.append(el('p.ts-note', { text: '标准局：每季十五场，最多十五季；每年休赛期都可以提前收官。按穹顶总分上同赛制王朝排行榜。' }));
  }
  form.append(length);

  const actions = el('div.ts-actions');
  const go = el('button.btn.btn-primary.btn-xl', { html: '定下队名 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>' });
  go.onclick = () => {
    run.phase = 'system';
    saveState(run);
    app.go('system');
  };
  // 手机上这是唯一的确认条。选项和预览照常保留，长页面里也能确认自己选中的队名。
  const chosenName = el('strong.ts-chosen-name');
  actions.append(go, el('p.ts-note', {}, [
    chosenName, el('span', { text: '下一步：选体系' }),
  ]));
  form.append(actions);

  grid.append(form);
  wrap.append(grid);
  host.append(wrap);

  function sync() {
    const t = run.team;
    chosenName.textContent = t.city + t.name;
    const pal = paletteOf(run);
    const skinNow = activeSkin(loadChain());
    skinNote.hidden = !skinNow;
    skinNote.textContent = skinNow ? `当前外观：链上皮肤「${skinNow.name}」——换下面的配色会卸下皮肤；想重新穿上，去链上陈列柜。` : '';
    applyTeamTheme(run);
    stage.dataset.abbr = t.abbr;
    // 预览
    const uniform = playerUniform(t, pal);
    kitNote.textContent = uniform.special ? '主场正在穿特别版。选择普通版型或更换球队配色会换回自定义。'
      : (t.awayKit ? '客场已单独设计。' : '客场跟随主场，可在「定制球衣」里单独设计。')
      + (t.homeKit?.base || t.homeKit?.trim ? '更换球队配色会重设主场底色和滚边。' : '');
    if (t.wearReserve && t.reserveKit) kitNote.textContent = '比赛已启用备用款，可在「定制球衣」恢复主客场。' + kitNote.textContent;
    fitting.update(uniform);
    for (const btn of cuts.children) {
      const id = btn.dataset.cut;
      const active = !uniform.special && uniform.id === id;
      btn.classList.toggle('is-on', active);
      btn.setAttribute('aria-pressed', String(active));
      fitting.sample(btn, playerUniform({ ...t, uniform: id, homeKit: { ...t.homeKit, special: null } }, pal));
    }
    const circle = el('div.ts-circle');
    circle.style.borderColor = pal.secondary + '44';
    stage.querySelector('.ts-circle')?.remove();
    stage.append(circle);

    badge.innerHTML = `<b>${t.city}</b><span>${t.name}</span>`;
    badge.style.setProperty('--a', pal.primary);
    badge.style.setProperty('--b', pal.secondary);
    meta.innerHTML = `<div><dt>队名</dt><dd>${t.city}${t.name}</dd></div>
      <div><dt>英文</dt><dd>${t.cityEn} ${t.nameEn}</dd></div>
      <div><dt>缩写</dt><dd>${t.abbr}</dd></div>`;

    for (const [row, id] of [
      [cityRow, CITIES.find((c) => c.name === t.city)?.id],
      [nameRow, NICKNAMES.find((n) => n.name === t.name)?.id],
      [colorRow, t.palette.id],
    ]) {
      for (const chip of row.children) {
        const on = chip.dataset.id === id;
        chip.classList.toggle('is-on', on);
        chip.setAttribute('aria-pressed', String(on));
      }
    }
  }

  sync();
}
