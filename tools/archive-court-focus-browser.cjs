// 离线 Chromium 自检 B17-B22。npm run build；CHROMIUM_EXECUTABLE=… node tools/archive-court-focus-browser.cjs [dist]
// QA_BASELINE=1 记录修前可复现症状；EVIDENCE_DIR 可保存每种尺寸的测量。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const root=path.resolve(process.argv[2]||'dist'),before=process.env.QA_BASELINE==='1',out=process.env.EVIDENCE_DIR;
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.jpg':'image/jpeg'};
if(out)fs.mkdirSync(out,{recursive:true});
const dims=(process.env.UI_SIZES||'320x700,390x844,1440x1000').split(',').map(s=>s.split('x').map(Number));
async function test(br,w,h,fixture) {
 const mobile=w<600,c=await br.newContext({viewport:{width:w,height:h},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,locale:'zh-CN'}),p=await c.newPage();
 try{
  p.setDefaultTimeout(12000);const errors=[],r={width:w,height:h};p.on('pageerror',e=>errors.push(e.message));
  await c.route('**/*',rt=>{const u=new URL(rt.request().url());if(u.hostname!=='127.0.0.1')return rt.abort();if(u.pathname.startsWith('/api/'))return rt.fulfill({json:{entries:[]}});
   const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return rt.fulfill({status:404,body:''});return rt.fulfill({path:f,contentType:types[path.extname(f)]});});
  const btn=(name,fr=p)=>fr.getByRole('button',{name,exact:true}),click=loc=>mobile?loc.tap():loc.click(),go=()=>p.goto('http://127.0.0.1/'),waitApp=()=>p.waitForFunction(()=>!!window.APP);
  const shot=async name=>{if(out)await p.screenshot({path:path.join(out,w+'-'+name+'.png'),animations:'disabled'});};
  await go();await waitApp();await click(p.locator('[data-act=codex]'));const dlg=p.locator('.pd-panel'),search=p.getByRole('searchbox',{name:'搜索球员姓名'}),cards=p.locator('.cx-grid .cx-card');
  await search.fill('拉塞尔');const bill=cards.locator('b.cx-name').getByText('比尔·拉塞尔',{exact:true});const result=cards.filter({hasText:'比尔·拉塞尔'}).first();await click(result);await dlg.waitFor();
  r.B19=await dlg.locator('.pd-side .pd-blurb').allTextContents();if(!before){assert(r.B19.some(s=>s.includes('11 冠中锋')));await dlg.locator('.pd-side .pd-blurb').first().scrollIntoViewIfNeeded();assert(await dlg.locator('.pd-side .pd-blurb').first().isVisible());}await p.keyboard.press('Escape');
  const chip=btn('50 年代');r.B18={has50:await chip.count()>0};
  if(r.B18.has50){await click(chip);await click(result);r.B18.label=await dlg.locator('.pd-era-tab.is-on').innerText();r.B18.file=await dlg.locator('.pd-eyebrow').innerText();r.B18.season=await dlg.locator('.pd-chips').innerText();await shot('era');await p.keyboard.press('Escape');}
  if(!before){assert(r.B18.has50);assert.match(r.B18.label,/新秀/);assert.match(r.B18.file,/50 年代/);assert.match(r.B18.season,/1956-57/);}
  if(w>=1000 && !before){
   await search.fill('');await click(btn('全部',p.locator('.cx-row').last()));
   r.archiveAll=await p.evaluate(async()=>{
    const url=performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/js/data/player-editions.js')).name;
    const {ALL_BY_ID,PERSON_EDITIONS,archiveEra,editionStatLine}=await import(url);
    const row=document.querySelectorAll('.cx-row')[1],eras=[...row.querySelectorAll('button')];let seen=0,filtered=0;
    for(const card of [...document.querySelectorAll('.cx-grid .cx-card')]){
      const person=ALL_BY_ID[card.dataset.playerId];if(person.edition?.label!=='经典')continue;
      card.click();const dialog=document.querySelector('.pd-panel');
      const hits=[...dialog.querySelectorAll('.pd-side .pd-blurb')].filter(n=>n.textContent===person.blurb && n.getClientRects().length).length;
      if(hits!==1)throw Error(person.id+' 生涯小传渲染 '+hits+' 次');seen++;
      dialog.querySelector('.pd-close').click();
    }
    for(const [i,btn] of eras.slice(1).entries()){
      btn.click();const actual=[...document.querySelectorAll('.cx-grid .cx-card')].map(n=>[n.dataset.playerId,n.dataset.editionId]);
      const expected=1950+i*10+'s',people=Object.entries(PERSON_EDITIONS).filter(([,v])=>v.some(c=>archiveEra(c)===expected)).map(([id])=>id);
      if(!actual.length || actual.length!==people.length || actual.some(([id,edition])=>!people.includes(id)||archiveEra(ALL_BY_ID[edition])!==expected))throw Error('时期网格 '+expected);
      const first=document.querySelector('.cx-grid .cx-card');first.click();const dialog=document.querySelector('.pd-panel');
      if(!dialog.querySelector('.pd-chips').textContent.includes(editionStatLine(ALL_BY_ID[actual[0][1]]).season))throw Error('默认时期');
      dialog.querySelector('.pd-close').click();filtered+=actual.length;
    }
    return {renderedClassicBios:seen,displayedPersonDecadeRows:filtered,decades:eras.length-1};
   });assert.equal(r.archiveAll.renderedClassicBios,196);assert.equal(r.archiveAll.decades,8);
  }
  async function seed(screen,archive=false){
   await go();await waitApp();await p.evaluate(async({screen,archive})=>{
    const src=f=>performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/js/'+f))?.name||new URL('/js/'+f,location.href).href;
    const [S,{ALL_BY_ID},{initLeague,recomputeCap},{selectGoal},{saveNick}]=await Promise.all(['state.js','data/player-editions.js','dynasty.js','sim/season-goals.js','ui/player.js'].map(f=>import(src(f))));
    saveNick('本地核查');const v=S.newRun({seed:870001});v.phase=screen;v.system='system';v.revealDone=true;
    const ids=['p135','p132','p084','p101','p075',archive?'p008-veteran':'p106','p142','p118'];v.roster=ids.map(id=>({...structuredClone(ALL_BY_ID[id]),price:12}));
    if(archive){const old=v.roster[5]; old.blurb='生涯末站：GSW';old.edition={...old.edition,intro:old.blurb,highlights:[old.blurb]};}
    v.lineup={starters:ids.slice(0,5),bench:ids.slice(5)};initLeague(v);S.buildSchedule(v);recomputeCap(v);selectGoal(v,'attack');v.social={...v.social,firstLossPrompted:true};S.saveState(v);APP.state=v;APP.go(screen);
   },{screen,archive});
  }
  await seed('lineup',true);await click(p.locator('.bench-chip').filter({hasText:'里克·巴里'}));const modal=p.locator('#modalRoot .modal');
  await shot('lineup');r.B17=await modal.locator('.pd-blurb,.pd-era-list,.pd-archive-season').allTextContents();if(!before){assert.match(r.B17.join(' '),/HOU/);assert.doesNotMatch(r.B17.join(' '),/末站.*GSW/);}
  await click(btn('关闭',modal));
  await go();await waitApp();await p.evaluate(async v=>{localStorage.clear();localStorage.setItem('r2r.nick','焦点验收');localStorage.setItem('r2r.onboarded','1');const {saveState}=await import('/js/state.js');saveState(v);},fixture);
  await p.reload();await click(p.locator('[data-act=resume]'));const start=btn('开始第 2 季');await click(start);const unused=p.getByRole('dialog',{name:'本届还有 3 枚签未用'});await unused.waitFor();
  const model=()=>p.evaluate(()=>JSON.stringify([APP.state.seasonNo,APP.state.phase,APP.state.league.picks,Object.keys(localStorage).filter(k=>k.startsWith('r2r.save')).sort().map(k=>localStorage.getItem(k))]));
  await shot('forfeit');const snap=await model();const tgt=btn('提前结束王朝');r.B21={exits:[]};
  for(const k of ['Shift+Tab','Tab','Tab','Tab','Tab','Shift+Tab','Shift+Tab','Shift+Tab']){await p.keyboard.press(k);r.B21.exits.push(await unused.evaluate(e=>e.contains(document.activeElement)?'inside':document.activeElement?.innerText?.slice(0,22)||'outside'));}
  if(before){await tgt.focus();await p.keyboard.press('Enter');r.B21.unrelated=await modal.locator('h3').innerText();await p.keyboard.press('Escape');}
  else{assert(r.B21.exits.every(x=>x==='inside'));await tgt.focus();assert(await unused.evaluate(e=>e.contains(document.activeElement)));await p.keyboard.press('Escape');assert(await start.evaluate(e=>e===document.activeElement));assert.equal(await model(),snap);}
  await seed('season');await click(btn('临场指挥'));const ctl=p.locator('.cp-ctl'),card=p.locator('#gamePanel .panel-card'),canvas=p.locator('#screen-game canvas.court-pixel');await canvas.waitFor();await click(btn('暂停',ctl));
  const axes=()=>canvas.evaluate(n=>{const v=n.getBoundingClientRect(),s=document.createElement('canvas');s.width=16;s.height=12;const ctx=s.getContext('2d');ctx.drawImage(n,0,0,16,12);const data=ctx.getImageData(0,0,16,12).data,colours=new Set();for(let i=0;i<data.length;i+=4)colours.add(data.slice(i,i+3).join());return {colours:colours.size,frame:__COURT__.state.lastFrame,source:[n.width,n.height],css:[v.width,v.height],ratio:(v.width/n.width)/(v.height/n.height),score:[__GAME__.q,__GAME__.clock,__GAME__.posCount,__GAME__.score.us,__GAME__.score.them]};});
  r.B22=[];const views=mobile?[[w,h],[h,w],[740,390],[681,390],[w,h]]:[[w,h],[740,390],[390,844],[w,h]];
  for(const [x,y] of views){await p.setViewportSize({width:x,height:y});await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));r.B22.push({view:[x,y],...await axes()});if(mobile&&x===h&&y===w)await shot('landscape');}
  if(!before)for(const a of r.B22){assert(Math.abs(a.ratio-1)<.008,JSON.stringify(a));assert.deepEqual(a.source,[1280,a.view[0]<=680&&a.view[0]<a.view[1]?960:720]);assert(a.colours>8,JSON.stringify(a));assert.equal(a.frame,r.B22[0].frame);assert.deepEqual(a.score,r.B22[0].score);}
  if(!before && mobile){
   const frame=r.B22[0].frame;await click(btn('继续',ctl));await p.setViewportSize({width:h,height:w});await p.waitForFunction(t=>__COURT__.state.lastFrame>t,frame);
   await p.waitForFunction(()=>document.querySelector('#screen-game canvas.court-pixel').height===720);
   r.liveLandscape=await axes();assert(r.liveLandscape.colours>8 && Math.abs(r.liveLandscape.ratio-1)<.008);
   await p.setViewportSize({width:w,height:h});await p.waitForFunction(()=>document.querySelector('#screen-game canvas.court-pixel').height===960);
   await click(btn('暂停',ctl));
  }
  await click(ctl.getByRole('button',{name:/^叫暂停 \d/}));await card.waitFor();const extra=card.locator('.break-extra');if(!await extra.evaluate(e=>e.open))await click(extra.locator(':scope > summary'));
  const focus=extra.locator('.focus-row').filter({has:extra.page().locator('.focus-label',{hasText:'接下来主打'})}),def=extra.locator('.break-matchup-row');
  const beforeNames=await focus.locator('button b').allTextContents(),old=beforeNames[0];await click(focus.locator('button').filter({hasText:old}));await click(def.locator('button').filter({hasText:old}));
  r.subEntry=w>=1000?'主控换人':'抽屉调整轮换';await click(w>=1000?btn('换人',ctl):btn('调整轮换',card));const cols=modal.locator('.subs-col');const replacement=await cols.nth(1).locator('.sub-row b').first().innerText();await click(cols.first().locator('.sub-row').filter({hasText:old}));await click(cols.nth(1).locator('.sub-row').filter({hasText:replacement}));await click(btn('完成',modal));
  await shot('rotation');r.B20={old,replacement,focus:await focus.locator('button b').allTextContents(),def:await def.locator('button b').allTextContents(),picked:await focus.locator('button.is-on b').allTextContents()};
  if(!before){for(const options of [r.B20.focus,r.B20.def]){assert(options.includes(replacement));assert(!options.includes(old));}assert.deepEqual(r.B20.picked,[]);await click(focus.locator('button').filter({hasText:replacement}));await click(def.locator('button').filter({hasText:replacement}));await click(btn('继续比赛',card));assert.deepEqual(await p.evaluate(()=>[__GAME__.focus,__GAME__.matchup.usId]),['p106','p106']);}
  assert.deepEqual(errors,[]);if(out)fs.writeFileSync(path.join(out,w+'.json'),JSON.stringify(r,null,2));console.log(w,JSON.stringify(r));
 }finally{await c.close();}
}
(async()=>{const {marketFixture}=await import(pathToFileURL(path.resolve(__dirname,'pick-value-and-free-market-check.mjs')));const fixture=marketFixture('trade',0).run;fixture.offseason.step='ready';
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--disable-dev-shm-usage','--disable-background-networking']});
 try{for(const [w,h] of dims)await test(browser,w,h,fixture);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
