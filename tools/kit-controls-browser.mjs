// 启动本地 npm run dev 后，LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/usr/bin/chromium node tools/kit-controls-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
const out=process.env.SCREENSHOTS;if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
 for(const [width,height] of [[320,700],[390,844],[1440,1000]]){
  const mobile=width<600,ctx=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin!==url.origin?r.abort():r.continue());
  const p=await ctx.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(6000);
  // 手机 tap 的 click 在 touchend 之后派发；等待真实 click 后再读 aria 和绘制。
  const hit=async l=>{
   await l.evaluate(n=>{window.kitTapped=new Promise(resolve=>n.addEventListener('click',()=>resolve(true),{once:true}));});
   if(mobile)await l.tap();else await l.click();
   await p.evaluate(()=>window.kitTapped);await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  },b=(root,name)=>root.getByRole('button',{name,exact:true});
  const snap=async label=>{if(out&&width===390){await p.waitForTimeout(450);await p.screenshot({path:join(out,label+'.png')});}};
  // 从玩家看到的入口开关真实列表，不用 selectOption 伪装触摸成功。
  const openPicker=async(root,label)=>{
   const select=root.locator('select[aria-label="'+label+'"]');
   if(mobile) await select.tap(); else await select.click();
   const dialog=p.locator('dialog.game-picker-dialog[open]').last();await dialog.waitFor();
   const expected=await select.evaluate(n=>n.selectedOptions[0]?.textContent?.trim());
   if(expected){
    const row=dialog.locator('[role=option][aria-selected=true]');
    assert((await row.textContent()).includes(expected),label+' 未跟随实际值 '+expected);
   }
   return {select,dialog,rows:dialog.locator('[role=option]')};
  };
  const choose=async(root,label,option)=>{
   const {select,dialog,rows}=await openPicker(root,label);
   const row=rows.filter({hasText:option});assert.equal(await row.count(),1);
   if(mobile)await row.tap();else await row.click();await dialog.waitFor({state:'hidden'});
   assert.equal(await select.evaluate(n=>n.selectedOptions[0].textContent.trim()),option);
  };
  const escapePicker=async({select,dialog})=>{
   const old=await select.inputValue();await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   assert.equal(await select.inputValue(),old);assert(await select.evaluate(n=>n===document.activeElement));
  };
  const metrics=async l=>l.evaluate(n=>{
   const style=getComputedStyle(n),r=n.getBoundingClientRect(),canvas=document.createElement('canvas').getContext('2d');
   const bgStack=[];for(let a=n;a;a=a.parentElement)bgStack.unshift(getComputedStyle(a).backgroundColor);
   const lum=c=>{canvas.fillStyle=c;canvas.fillRect(0,0,1,1);const rgb=[...canvas.getImageData(0,0,1,1).data].slice(0,3).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
   canvas.fillStyle='#04161d';canvas.fillRect(0,0,1,1);for(const c of bgStack){canvas.fillStyle=c;canvas.fillRect(0,0,1,1);}
   const [red,green,blue]=canvas.getImageData(0,0,1,1).data;const fg=lum(style.color),bg=lum('rgb('+red+','+green+','+blue+')');return {bg:style.backgroundColor,accent:style.boxShadow,contrast:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05),w:r.width,h:r.height,left:r.left,right:r.right,inside:r.left>=-.5&&r.right<=innerWidth+.5};
  });
  const check=async l=>{const m=await metrics(l);assert(m.w>=44&&m.h>=44&&m.inside,JSON.stringify(m));return m;};
  const noOverflow=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('dialog[open],dialog[open] .kr-body,dialog[open] .kg-content')].every(n=>n.scrollWidth<=n.clientWidth+1));
  await p.goto(url.href);await p.waitForFunction(()=>!!window.APP);
  await p.evaluate(async()=>{(await import('/js/ui/player.js')).saveNick('试衣经理');});
  await hit(p.locator('[data-act=mode-standard]'));const team=p.locator('#screen-team'),pal=team.locator('button.palette'),entry=b(team,'定制球衣');
  await entry.waitFor();await p.evaluate(()=>document.fonts.ready);assert.equal(await pal.count(),10);
  let minContrast=100;const colors=new Set();
  for(let i=0;i<10;i++){
   await hit(pal.nth(i));await p.waitForFunction(i=>document.querySelectorAll('button.palette')[i].getAttribute('aria-pressed')==='true',i);
   await entry.evaluate(n=>Promise.all(n.getAnimations().map(a=>a.finished)));const m=await check(entry);assert(m.contrast>=4.5);colors.add(m.bg);minContrast=Math.min(minContrast,m.contrast);
   await hit(entry);const editor=p.getByRole('dialog',{name:'定制球衣',exact:true}),history=b(editor,'查看历届球衣');
   const h=await check(history);assert(h.contrast>=4.5);minContrast=Math.min(minContrast,h.contrast);
   for(const name of ['正面','背面','看细节','主场','客场','备用'])await check(b(editor,name));
   await check(editor.getByLabel('试穿体型',{exact:true}));
   const openCut=await openPicker(editor,'版型');
   assert.equal(await openCut.rows.count(),6);assert.equal(await openCut.rows.locator('canvas').count(),6);
   await check(openCut.rows.first());
   if(i===1)await snap('01-crimson-cut-open');
   await escapePicker(openCut);
   const sel=await metrics(b(editor,'正面'));assert.notEqual(sel.bg,(await metrics(b(editor,'背面'))).bg);assert(sel.contrast>=4.5);assert(await noOverflow());
   await hit(history);const guide=p.getByRole('dialog',{name:'球衣对照'});await hit(b(guide,'背面'));
   const rev=await check(b(guide,'背面'));assert.notEqual(rev.bg,(await metrics(b(guide,'正面'))).bg);assert(rev.contrast>=4.5);assert(await noOverflow());
   if(i===1){
    const years=await openPicker(guide,'选择冠军赛季');
    assert(await years.rows.count()>20);const last=years.rows.last();await last.scrollIntoViewIfNeeded();
    assert(await last.evaluate(n=>{const a=n.getBoundingClientRect();return a.top>=0&&a.bottom<=innerHeight+1;}));
    await escapePicker(years);
    const teams=await openPicker(guide,'筛选球队');await escapePicker(teams);
    await snap('03-crimson-archive-back');
    const sample=guide.locator('.kg-sample').first(),rear=await sample.locator('canvas').evaluate(c=>c.toDataURL());await hit(sample);
    await hit(b(guide,'正面'));assert.equal(await sample.getAttribute('aria-pressed'),'true');assert.notEqual(await sample.locator('canvas').evaluate(c=>c.toDataURL()),rear);
    await p.keyboard.press('Escape');assert(!await guide.count());assert(await history.evaluate(n=>n===document.activeElement));
    await choose(editor,'试穿体型','后卫');await hit(b(editor,'背面'));assert.equal(await b(editor,'背面').getAttribute('aria-pressed'),'true');
    await hit(b(editor,'看全身'));assert.equal(await b(editor,'正面').getAttribute('aria-pressed'),'true');await snap('02-crimson-editor');
    const old=await p.evaluate(()=>JSON.stringify(APP.state.team));const cut=editor.locator('select[aria-label="版型"]');
    await choose(editor,'版型','宽松长裤');await hit(b(editor,'客场'));await escapePicker(await openPicker(editor,'版型'));
    await choose(editor,'版型','双线滚边');await hit(b(editor,'主场'));assert.equal(await cut.inputValue(),'west');
    await escapePicker(await openPicker(editor,'版型'));await hit(b(editor,'客场'));assert.equal(await cut.inputValue(),'east');
    await hit(b(editor,'跟随主场'));assert.equal(await cut.inputValue(),'west');await escapePicker(await openPicker(editor,'版型'));
    await hit(b(editor,'备用'));await escapePicker(await openPicker(editor,'版型'));
    await hit(b(editor,'主场'));await hit(b(editor,'恢复球队默认'));assert.equal(await cut.inputValue(),'wind');
    for(const field of ['版型','领口','号码','裤长'])await escapePicker(await openPicker(editor,field));
    await hit(b(editor,'字样与配饰'));await escapePicker(await openPicker(editor,'号码字体'));
    await hit(b(editor,'取消'));assert.equal(await p.evaluate(()=>JSON.stringify(APP.state.team)),old);
    await entry.scrollIntoViewIfNeeded();await snap('01-crimson-entry');await hit(entry);await choose(editor,'版型','宽松长裤');const selected=await cut.inputValue();await hit(b(editor,'保存球衣'));assert.equal(await p.evaluate(()=>APP.state.team.uniform),selected);
   }else{await hit(b(guide,'关闭球衣对照'));await hit(b(editor,'取消'));}
   assert(!await editor.count());assert(await noOverflow());
  }
  assert.equal(colors.size,10);await entry.focus();await p.keyboard.press('Enter');const editor=p.getByRole('dialog',{name:'定制球衣',exact:true});
  await b(editor,'背面').focus();await p.keyboard.press('Space');assert.equal(await b(editor,'背面').getAttribute('aria-pressed'),'true');await p.keyboard.press('Escape');
  assert(await entry.evaluate(n=>n===document.activeElement));
  // 阵容与赛前共用按钮，使用真实八人名单验证，赛前套装对照仍可直接打开。
  await p.evaluate(async()=>{
   const S=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),D=await import('/js/dynasty.js');
   const r=S.newRun({seed:9601});r.system='twin-towers';S.dealHand(r,POOL);
   for(let i=0;i<8;i++){const pick=S.pickCard(r,POOL,0);if(!pick.ok)throw Error(pick.msg);}
   r.phase='season';r.revealDone=true;
   S.autoLineup(r);D.initLeague(r);D.seedContracts(r);S.buildSchedule(r);r.season.goal={id:'wins'};assertSave(S.saveState(r));APP.state=r;APP.go('season');
   function assertSave(ok){if(!ok)throw Error('fixture');}
  });
  const match=b(p,'本场球衣');await check(match);await hit(match);const pre=p.getByRole('dialog',{name:'球衣对照'});
  await hit(b(pre,'背面'));assert.equal(await pre.locator('select[aria-label="选择冠军赛季"]').inputValue(),'match');assert(await noOverflow());await hit(b(pre,'关闭球衣对照'));
  await p.evaluate(()=>APP.go('lineup'));const change=b(p.locator('#screen-lineup'),'定制球衣');await check(change);await hit(change);
  const model=editor.getByLabel('试穿球员');assert.equal(await model.locator('option').count(),8);await choose(editor,'试穿球员',await model.locator('option').nth(3).textContent());await hit(b(editor,'背面'));assert(await noOverflow());await hit(b(editor,'取消'));
  assert.deepEqual(errs,[]);console.log(width,': 10主题/20个弹层，色彩随动，最小文字对比',minContrast.toFixed(2),'；44px、保存、取消及键盘通过');await ctx.close();
 }
}finally{await browser.close();}
