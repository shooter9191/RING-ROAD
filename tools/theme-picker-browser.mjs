// 本地 Chromium 实测，不连接生产或上传赛果。
// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=... SCREENSHOTS=... node tools/theme-picker-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const out=process.env.SCREENSHOTS;if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try {
 for(const [w,h] of [[320,700],[390,844],[1440,1000]]){
  const mobile=w<600,ctx=await browser.newContext({viewport:{width:w,height:h},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?2:1});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5000);
  await ctx.route('**/*',r=>new URL(r.request().url()).origin!==url.origin?r.abort():r.continue());
  await page.goto(url.href);await page.waitForFunction(()=>!!window.APP);
  const tap=async l=>mobile?await l.tap():await l.click();
  const b=(r,n)=>r.getByRole('button',{name:n,exact:true});
  const dlg=(n)=>page.locator('dialog.game-picker-dialog[open]').and(page.getByRole('dialog',{name:n,exact:true}));
  const close=async d=>{await page.keyboard.press('Escape');await d.waitFor({state:'detached'});};
  const snap=async n=>{if(out&&w===390)await page.screenshot({path:join(out,n+'.png')});};
  const bounds=async d=>assert(await d.evaluate(n=>[n,...n.querySelectorAll('.gp-list,.gp-option')].every(x=>x.scrollWidth<=x.clientWidth+1)&&n.getBoundingClientRect().right<=innerWidth+1&&n.getBoundingClientRect().bottom<=innerHeight+1));
  await page.evaluate(async()=>(await import('/js/ui/player.js')).saveNick('球衣经理'));
  await tap(page.locator('[data-act=mode-standard]'));await tap(page.locator('button.palette[data-id=crimson]'));
  await tap(b(page.locator('#screen-team'),'定制球衣'));const editor=page.locator('dialog.kr-editor,dialog.kit-room').first();
  const shape=editor.getByRole('combobox',{name:'版型',exact:true});await tap(shape);
  const chooser=dlg('版型');await chooser.waitFor();await bounds(chooser);
  assert.equal(await chooser.getByRole('option').count(),6);
  assert.equal(await chooser.locator('[aria-selected=true]').count(),1);
  await snap('01-kit-shape-list');const current=await shape.inputValue();
  await close(chooser);assert.equal(await shape.inputValue(),current);assert(await shape.evaluate(n=>n===document.activeElement));
  await page.keyboard.press('Space');await chooser.waitFor();await tap(chooser.getByRole('option',{name:'菱形裤边'}));await chooser.waitFor({state:'detached'});
  assert.equal(await shape.evaluate(n=>n.selectedOptions[0].label),'菱形裤边');
  await tap(b(editor,'查看历届球衣'));const archive=page.locator('dialog.kg-guide');
  await tap(archive.getByRole('combobox',{name:'选择冠军赛季'}));const seasons=dlg('选择冠军赛季');await seasons.waitFor();await bounds(seasons);
  assert.equal(await seasons.getAttribute('data-surface'),'paper');const search=seasons.getByRole('searchbox');
  assert(await search.isVisible());await search.fill('凯尔特人');assert(await seasons.getByRole('option').count()>1);
  await search.fill('1996');await search.press('ArrowDown');await page.keyboard.press('Enter');await seasons.waitFor({state:'detached'});
  assert.equal(await archive.getByRole('combobox',{name:'选择冠军赛季'}).inputValue(),'1996');
  await page.keyboard.press('Escape');await tap(b(editor,'取消'));
  await page.evaluate(async()=>{
    const S=await import('/js/state.js'),D=await import('/js/dynasty.js'),{POOL}=await import('/js/data/players.js');
    const r=S.newRun({seed:9601});r.system='twin-towers';S.dealHand(r,POOL);
   for(let i=0;i<8;i++){const pick=S.pickCard(r,POOL,0);if(!pick.ok)throw Error(pick.msg);}
   r.phase='season';r.revealDone=true;
    S.autoLineup(r);D.initLeague(r);D.seedContracts(r);S.buildSchedule(r);r.season.goal={id:'wins'};if(!S.saveState(r))throw Error('fixture save');APP.state=r;APP.go('lineup');
  });
  const lineup=page.locator('#screen-lineup');
  await tap(b(lineup,'轮流带替补'));const core=lineup.getByRole('combobox',{name:'第一核心',exact:true});
  await tap(core);const roster=dlg('第一核心');await roster.waitFor();await bounds(roster);
  await snap('02-lineup-core-list');await tap(roster.getByRole('option').last());await roster.waitFor({state:'detached'});
  assert.equal(await core.evaluate(n=>n.selectedIndex),await core.locator('option').count()-1);
  // 动态/禁用及空结果：与真实表单同一组件，检测无输入事件的程序静默设值及父层焦点。
  await page.evaluate(async()=>{
    const {el,modal}=await import('/js/ui/dom.js'),{themeSelect}=await import('/js/ui/theme-picker.js');
    const sel=themeSelect('select',{'aria-label':'测试选项',name:'item'});
    const group=el('optgroup',{label:'禁选分组',disabled:true},[el('option',{text:'禁选子项',value:'blocked'})]);
    sel.append(group,...Array.from({length:60},(_,i)=>el('option',{value:String(i),text:'长列表 '+i,disabled:i===9})));
    const other=el('select',{'aria-label':'不接管的对照'},[el('option',{text:'原生'})]);
    sel.value='5';window.pickerEvents=[];for(const ev of ['input','change'])sel.addEventListener(ev,()=>window.pickerEvents.push(ev));
    const form=el('form',{},[sel,other]);modal({title:'下拉测试',body:form,trapFocus:true,actions:[{label:'关闭'}]});
  });
  const ctl=page.getByRole('combobox',{name:'测试选项'}),extra=dlg('测试选项');
  assert.equal(await page.getByRole('combobox',{name:'不接管的对照'}).getAttribute('data-game-picker'),null);
  await tap(ctl);await extra.waitFor();assert.equal(await extra.getByRole('option',{name:'禁选子项'}).getAttribute('aria-disabled'),'true');
  await extra.getByRole('option',{name:'禁选子项'}).click({force:true});assert(await extra.isVisible());assert.deepEqual(await page.evaluate(()=>window.pickerEvents),[]);
  await ctl.evaluate(s=>s.value='52');await page.waitForFunction(()=>document.querySelector('.gp-option[aria-selected=true]')?.textContent.includes('长列表 52'));
  await ctl.evaluate(s=>s.append(new Option('新增项目','new')));await extra.getByRole('searchbox').fill('新增');assert.equal(await extra.getByRole('option').count(),1);
  await extra.getByRole('searchbox').fill('没有这项');assert.equal(await extra.getByRole('option').count(),0);
  await close(extra);assert.equal(await ctl.inputValue(),'52');assert(await ctl.evaluate(n=>n===document.activeElement));
  await ctl.focus();await page.keyboard.press('Enter');await extra.waitFor();await page.keyboard.press('End');await page.keyboard.press('Enter');await extra.waitFor({state:'detached'});
  assert.equal(await ctl.inputValue(),'new');assert.deepEqual(await page.evaluate(()=>window.pickerEvents),['input','change']);
  assert.equal(await ctl.evaluate(n=>new FormData(n.form).get('item')),'new');
  await ctl.focus();await page.keyboard.press('Home');assert.equal(await ctl.inputValue(),'0');
  await ctl.evaluate(s=>s.value='8');await page.keyboard.press('ArrowDown');assert.equal(await ctl.inputValue(),'10'); // 跳过禁用 9
  await page.keyboard.press('Alt+ArrowDown');await extra.waitFor();await close(extra);assert.equal(await ctl.inputValue(),'10');
  await page.keyboard.press('End');assert.equal(await ctl.inputValue(),'new');
  await tap(ctl);await extra.waitFor();await page.mouse.click(2,2);await extra.waitFor({state:'detached'});assert.equal(await ctl.inputValue(),'new');
  await tap(ctl);await extra.waitFor();await ctl.evaluate(n=>n.disabled=true);await extra.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);await ctx.close();console.log(w+': 版型/图录搜索/阵容双核/嵌套焦点/键盘/表单/禁用/动态/取消均通过');
 }
}finally {await browser.close();}
