import { themeSelect } from './theme-picker.js';
import { kitIcon, sideSwitch } from './kit-controls.js';
import { el, toast } from './dom.js';
import { fittingView, kitPreview } from './kit-preview.js';
import { CHAMPION_TEAMS } from '../data/champions.js';
import { historicalUniform, alternateUniform, matchUniforms, playerUniform } from '../data/uniforms.js';
import { SPECIAL_KITS, collectedKits, kitArchive, starKit } from '../data/kit-collection.js';
import { paletteOf } from '../data/chain-rewards.js';

function caption(team) {
  const y = team.year;
  switch (team.abbr) {
    case 'LAL':
      if (y < 1979) return '金色主场配白号码、紫色投影，短裤沿侧缝走双色条。';
      if (y < 2000) return '圆领短裤，金色主场换成紫号码，白色斜投影拉开层次。';
      if (y < 2019) return '分叉领、宽侧片、长球裤。' + (y >= 2003 ? '多了一套周日白，紫字配金边。' : '金色主场的白号码用紫边勾线。');
      return '回归圆领，号码下方加竖直投影，紫色款两侧拼黑。';
    case 'GSW':
      if (y < 1990) return '胸前一道宽横带，配复古短裤。';
      if (y >= 2020) return '圆框里的桥塔更细，缆索向两侧展开。黑金备用款在裤侧加入闪电。';
      return y === 2018 ? '圆领配湾桥，备用款用树枝线条致意奥克兰。' : '白底蓝桥、蓝底金桥，另有岩灰色备用款。';
    case 'CHI':
      if (y < 1995) return '前一次三连冠，弧形队名配菱形裤边，裤脚收得更高。';
      return y === 1998 ? '红白两款保留菱形裤边，黑色款去掉了细条纹。' : '后一次三连冠，裤腿加长。黑色备用款从上衣到球裤都有红色细条纹。';
    case 'MIA':
      return y === 2013 ? '白色主场写 HEAT，黑色客场改写 MIAMI。' : '黑白两款都写 HEAT，深红色款写 MIAMI。';
    case 'BOS':
      if (y <= 1965) return '早期绿白短裤，主场写 CELTICS，客场写 BOSTON，字母两端还带着衬线。';
      if (y < 1969) return '客场也换成了 CELTICS，保留早期的衬线字。';
      if (y === 2008) return '主客场都写 CELTICS，裤腿加长，备用绿衫用黑色 BOSTON 和黑边。';
      if (y === 2024) return '常规款腰间点缀三叶草，备用款两侧用交错的金线模拟篮筐编织纹。';
      return '绿白双线裤边，主客场都用弧形 CELTICS，字母改为无衬线体。';
    case 'SAS':
      if (y === 2014) return '银灰备用款把号码移到球员右胸，左胸用简化的马刺图案。';
      return y === 1999 ? '圆领配黑白胸字，银色条纹从腋下延伸到裤腿。' : 'V 领搭配宽松长裤，裤侧三道黑白银线与上衣呼应。';
    case 'DET':
      return y === 2004 ? '蓝色客场改写 DETROIT，红字描白边。领口变尖，裤腿加长。' : '圆领、短裤、红蓝滚边。白色和蓝色两款都写 PISTONS。';
    case 'HOU':
      return '两连冠沿用同款红黄滚边，斜排胸字主场写 ROCKETS，客场写 HOUSTON。';
    case 'PHI':
      return y === 1967 ? '胸前平排 PHILA，红色客场配蓝字白边。' : '胸前换成弧形 SIXERS，裤腿上的一圈小星围住球员号码。';
    case 'NYK': return '橙色 NEW YORK 沿胸前排成弧形，号码在白底上勾蓝边，在蓝底上勾白边。';
    case 'MIL': return y < 1990 ? '红绿滚边搭配斜体 Bucks，短裤沿用同样的双色条纹。' : '白色主场写 BUCKS，绿色客场写 MILWAUKEE。侧缝拼接奶油色、蓝、黑、绿四道色条。';
    case 'POR': return '一列小写 blazers 从胸前排到腰间，号码挪到旁边。客场穿红色。';
    case 'WAS': return '红白蓝横条横贯胸前，蓝色裤边嵌入白星。';
    case 'SEA': return '金边拱带里写着 SONICS，客场把白色和绿色对调。';
    case 'DAL': return '两款都写 DALLAS，银色弧线从腰侧延伸到宽松的长裤上。';
    case 'CLE': return '白底 CAVALIERS，酒红底 CLEVELAND。金黄备用款用短名 CAVS。';
    case 'TOR': return '常规款在黑色侧片里排入向上的小箭头。北境红把 NORTH 放在胸前的白色折带上。';
    case 'DEN': return '腰间用红金折线勾出山峰。高原蓝配金色号码和两道金色侧条。';
    case 'OKC': return '主场把 OKLAHOMA CITY 排成两行，客场改写 THUNDER，橙色款将 OKC 错落排列。';
    default: return '按夺冠年份展示球队配色和版型。年份以总决赛为准。';
  }
}

function sample(kit, title, sub, back) {
  const tile = el('button.kg-sample', { type:'button', 'aria-pressed':'false', 'aria-label':'放大查看' + title });
  tile.append(el('small', { text:sub }), kitPreview(kit,false,'wing',true,23,800,back && 'PLAYER'), el('b', { text:title }));
  tile.onclick = () => {
    const zoom = tile.getAttribute('aria-pressed') !== 'true';
    tile.setAttribute('aria-pressed',String(zoom));
    tile.setAttribute('aria-label',zoom ? '返回并排对照' : '放大查看' + title);
    for (const sibling of tile.parentElement.children) sibling.hidden = zoom && sibling !== tile;
  };
  return tile;
}

// 赛前和试衣间共用只读图册。预览只绘制所选一季，不改动正在编辑的球衣。
export function guideButton(match = null) {
  const button = el('button.kg-open', { type:'button', 'aria-haspopup':'dialog' }, [match ? '本场球衣' : '查看历届球衣', kitIcon('next')]);
  button.onclick = () => openGuide(match);
  return button;
}

const teams = [...CHAMPION_TEAMS].sort((a,b) => b.year - a.year);
const names = new Map(teams.map(t => [t.abbr,t.name.replace(/^\d+\s*/, '')]));

function teamFilter() {
  const filter = themeSelect('select.kg-filter', { 'aria-label':'筛选球队' });
  filter.append(el('option', { value:'', text:'全部球队' }));
  for (const [code,name] of names) filter.append(el('option', { value:code, text:name }));
  return filter;
}

// 精选页每个赛季挑一件，连续夺冠的队伍也可以看到不同款式。
const featuredAlts = new Set([1996,2008,2013,2014,2018,2019,2022,2023,2025]);
const featuredHome = new Set([1960,1964,1967,1969,1977,1979,1984,1989,1992,1997,2003,2007,2012,2015]);
function featuredStyle(team) {
  if (featuredAlts.has(team.year)) return '备用';
  return team.abbr === 'LAL' || featuredHome.has(team.year) ? '主场' : '客场';
}

function trySpecial(kit, u, unlocked) {
  const dialog = el('dialog.kit-room.kg-try', { 'aria-label':kit.name + '试穿' });
  const close = el('button.kr-close', { text:'×', 'aria-label':'结束试穿' });
  close.onclick = () => dialog.close();
  const model = el('div.kr-model');
  const fitting = fittingView(model,{});
  fitting.update(u);
  dialog.append(el('div.kr-head',{},[el('h2',{text:kit.name}),close]),
    el('div.kr-stage',{},[model,fitting.bar]),
    el('p.kg-note',{text:unlocked ? '已解锁，可在阵容的「定制球衣」里穿上。' : kit.goal + '后解锁。试穿不会更改球队。'}));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

export function kitGallery(initialTeam = '',run) {
  const filter = teamFilter();
  if (names.has(initialTeam)) filter.value = initialTeam;
  const count = el('span', { 'aria-live':'polite' });
  const modes = el('div.kg-modes', { role:'group', 'aria-label':'球衣款式' });
  const grid = el('div.kg-grid');
  const hint = el('p');
  const title = el('h1');
  const gallery = el('div.kg-gallery', {}, [
    el('div.kg-heading', {}, [title,count]), hint,
    el('div.kg-tools', {}, [filter,modes]),grid,
  ]);
  let activeMode = '精选';
  let archive = kitArchive();
  function historyCard(team,style) {
    const id = team.year + '-' + style;
    const starred = archive.has(id);
    if (activeMode === '星标' && !starred) return;
    const u = style === '备用' ? alternateUniform(team) : historicalUniform(team,style === '主场');
    if (!u) return;
    const name = names.get(team.abbr);
    const label = team.year + ' ' + name + ' ' + (u.label || style);
    const card = el('button.kg-card', { type:'button', 'aria-haspopup':'dialog', 'aria-label':label }, [
      kitPreview(u,true,'wing',true), el('b', { text:name }), el('small',{ text:u.label || style }),
      el('strong',{ text:team.year }),
    ]);
    card.onclick = () => openGuide(null,team.year,filter.value);
    const star = el('button.kg-star',{ type:'button', 'aria-label':'星标 '+label, 'aria-pressed':String(starred), text:starred?'★':'☆' });
    star.onclick = () => {
      const on = !archive.has(id);
      if (!starKit(id,on)) { toast('星标保存失败，请检查浏览器存储。','bad'); return; }
      archive = kitArchive();
      if (activeMode === '星标') { draw(activeMode); return; }
      star.setAttribute('aria-pressed',String(on));
      star.textContent = on ? '★' : '☆';
    };
    grid.append(el('div.kg-entry',{},[card,star]));
  }
  function draw(mode) {
    activeMode = mode;
    const special = mode === '特别版';
    const stars = mode === '星标';
    title.textContent = special ? '特别版球衣' : stars ? '星标球衣' : '冠军球衣';
    filter.hidden = special;
    for (const button of modes.children) button.setAttribute('aria-pressed',String(button.textContent === mode));
    grid.replaceChildren();
    if (special) {
      const owned = collectedKits(archive);
      count.textContent = '已解锁 ' + owned.size + ' / ' + SPECIAL_KITS.length;
      hint.textContent = '点任意球衣试穿。解锁后，在阵容的「定制球衣」里穿上。';
      for (const k of SPECIAL_KITS) {
        const u = playerUniform({ abbr:run?.team?.abbr, homeKit:{ special:k.id } });
        const unlocked = owned.has(k.id);
        const tile = el('button.kg-card.kg-special', { type:'button', 'aria-haspopup':'dialog' }, [
          kitPreview(u,true,'wing',true),el('strong',{text:unlocked?'已解锁':'试穿'}),
          el('b',{ text:k.name }),el('small',{ text:k.goal })]);
        tile.onclick = () => trySpecial(k,u,unlocked);
        grid.append(tile);
      }
      return;
    }
    hint.textContent = stars ? '按总决赛年份排列，点亮的星星可以再次点击取消。' : '点球衣对照同年款式，点右上角的星星收藏这一款。';
    for (const team of teams) {
      if (filter.value && filter.value !== team.abbr) continue;
      if (stars) for (const style of ['主场','客场','备用']) historyCard(team,style);
      else historyCard(team,mode === '精选' ? featuredStyle(team) : mode);
    }
    count.textContent = (names.get(filter.value) || (stars ? '全部球队' : names.size + ' 支球队')) + ' · ' + grid.childElementCount + (stars ? ' 款' : ' 个赛季');
    if (!grid.childElementCount) grid.append(el('p',{ text:stars ?
      (filter.value ? '这支球队还没有星标，切换到全部球队看看。' : '还没有星标。去「精选」点球衣右上角的星星。') :
      '这支球队还未收录备用款，可切换到主场或客场。' }));
  }
  for (const mode of ['精选','主场','客场','备用','星标','特别版']) {
    const button = el('button', { type:'button', text:mode });
    button.onclick = () => { if (activeMode !== mode) draw(mode); };
    modes.append(button);
  }
  filter.onchange = () => draw(activeMode);
  draw(activeMode);
  return gallery;
}

function openGuide(match, initialYear, code = '') {
  const dialog = el('dialog.kit-room.kg-guide', { 'aria-label':'球衣对照', 'data-theme':'paper' });
  const close = el('button.kr-close', { text:'×', 'aria-label':'关闭球衣对照' });
  close.onclick = () => dialog.close();
  let back = false;
  const sides = sideSwitch(value => {
    back = value;
    sides.sync(back);
    const zoom = [...kits.children].findIndex(tile => tile.getAttribute('aria-pressed') === 'true');
    render();
    if (zoom >= 0) kits.children[zoom].click();
  });
  const head = el('div.kr-head', {}, [el('div.ks-mast',{},[
    el('small',{text:'RING ROAD  /  UNIFORM ARCHIVE'}),el('h2',{text:match?'本场球衣':'历届球衣图录'})]),close]);
  const folioTitle=el('h3'), folioYear=el('b.kg-folio-year');
  const folio=el('div.kg-folio',{},[el('div',{},[folioYear,folioTitle]),sides.group]);
  const content = el('div.kg-content');
  const filter = teamFilter();
  filter.value = code;
  const picker = themeSelect('select', { 'aria-label':'选择冠军赛季' });

  function listSeasons(preferred) {
    picker.replaceChildren();
    if (match && !filter.value) picker.append(el('option', { value:'match', text:'本场对阵' }));
    for (const t of teams) {
      if (filter.value && filter.value !== t.abbr) continue;
      const text = filter.value ? t.year + ' 年' : t.year + ' ' + names.get(t.abbr);
      picker.append(el('option', { value:t.year, text }));
    }
    if ([...picker.options].some(o => o.value === preferred)) picker.value = preferred;
    render();
  }
  const prev = el('button', { text:'‹', 'aria-label':'上一项' });
  const next = el('button', { text:'›', 'aria-label':'下一项' });
  const nav = el('div.kg-nav', {}, [prev,filter,picker,next]);
  const quick = el('div.kg-quick');
  const jumps = initialYear ? [] : [['2010','湖人'],['2018','勇士'],['1996','公牛'],['2013','热火'],
    ['2024','凯尔特人'],['2014','马刺'],['2004','活塞'],['1995','火箭'],['1983','76人']];
  if (match) jumps.unshift(['match','本场']);
  for (const [key,label] of jumps) {
    const code = teams.find(t => t.year === Number(key))?.abbr || '';
    const jump = el('button', { text:label, 'data-year':key, 'data-team':code });
    jump.onclick = () => {
      filter.value = code;
      listSeasons(key);
    };
    quick.append(jump);
  }
  const kits = el('div.kg-kits');
  const note = el('p.kg-note', { 'aria-live':'polite' });
  content.append(nav);
  content.append(folio,kits,note,el('p.kg-credit',{text:'轻点球衣放大　/　背名及号码仅作示意'}));
  if (!initialYear) content.append(el('details.kg-directory',{},[el('summary',{text:'快速跳转球队'}),quick]));
  dialog.append(head, content);
  function render() {
    const id = picker.value;
    prev.disabled = picker.selectedIndex === 0;
    next.disabled = picker.selectedIndex === picker.length-1;
    const team = teams.find(t => t.year === Number(id));
    folioYear.textContent=id==='match'?'MATCHDAY':String(team.year)+'  /  '+team.abbr;
    folioTitle.textContent=id==='match'?'双方套装':names.get(team.abbr);
    for (const b of quick.children) {
      const selected = id === 'match' ? b.dataset.year === id : b.dataset.team === team.abbr;
      b.setAttribute('aria-pressed',String(selected));
    }
    if (id === 'match') {
      const { run, team, home } = match;
      const { us, them, change } = matchUniforms(run,paletteOf(run),team,home);
      const reserve = run.team.wearReserve && run.team.reserveKit;
      kits.replaceChildren(sample(us,run.team.city+run.team.name,reserve?'备用':home?'主场':'客场',back),
        sample(them,team.name,change || (home?'客场':'主场'),back));
      note.textContent = change ? '两队颜色接近，' + team.name + ' 本场改穿' + change + '。' : reserve ? '本场我方穿备用款。' : '本场双方按主客场穿着。';
      return;
    }
    const alt = alternateUniform(team);
    kits.replaceChildren(sample(historicalUniform(team),'主场','01',back),sample(historicalUniform(team,false),'客场','02',back));
    if (alt) kits.append(sample(alt,alt.label,'03　备用',back));
    note.textContent = caption(team);
  }
  prev.onclick = () => { picker.selectedIndex--; render(); };
  next.onclick = () => { picker.selectedIndex++; render(); };
  picker.onchange = render;
  filter.onchange = () => listSeasons(picker.value);
  listSeasons(match ? 'match' : String(initialYear || 2024));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
