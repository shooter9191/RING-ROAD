// 可选本地浏览器验收。node tools/save-entry-browser-check.mjs dist (源码目录也可)；不会访问预览或正式站。
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import{createRequire}from'node:module';
const root=path.resolve(process.argv[2]||'dist'),{chromium}=createRequire(import.meta.url)('playwright');
const srv=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost'),rel=decodeURIComponent(u.pathname==='/'?'/index.html':u.pathname),file=path.resolve(root,'.'+rel);
  if(!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':({'.js':'application/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+srv.address().port,browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
try{for(const [w,h] of [[390,844],[1440,1000]]){
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:w<500,hasTouch:w<500,acceptDownloads:true});await ctx.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 const p=await ctx.newPage();p.setDefaultTimeout(10000);await p.goto(origin);await p.waitForFunction(()=>window.APP);
 const key=await p.evaluate(async()=>{
   const load=async path=>{const name=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/js/'+path)?.name;return import(name||'/js/'+path);};
   const S=await load('state.js'),D=await load('data/challenges.js'),P=await load('data/players.js'),N=await load('ui/player.js');window.S=S;N.saveNick('测试经理');
   const today=D.dailyChallenge().dailyKey,d=S.newRun({seed:901});d.period={type:'daily',key:today};d.team.name='今日老虎';d.phase='system';d.heavy='x'.repeat(215000);S.reserveSaveSlot(d);S.saveState(d);
   const v=S.newRun({seed:902});v.team.name='普通海星';v.roster=structuredClone(P.POOL.slice(0,8));S.autoLineup(v);S.reserveSaveSlot(v);S.saveState(v);localStorage.setItem('r2r.daily.'+today,JSON.stringify({used:3,best:100}));return today;
 });
 await p.reload();await p.waitForFunction(()=>window.APP);
 const init=async()=>{await p.evaluate(async()=>{const name=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/js/state.js')?.name;window.S=await import(name||'/js/state.js');});};await init();
 const before=await p.evaluate(k=>[S.loadState().slotId,localStorage.getItem('r2r.daily.'+k)],key);assert.equal(before[0],'s2');
 await p.locator('[data-act="mode-period"]').first().click();const resume=p.getByRole('button',{name:/继续今日存档.*槽 1.*今日老虎/});await resume.waitFor();
 assert.ok(await p.locator('button[data-act=daily]').isDisabled());await resume.click();await p.waitForFunction(()=>APP.state?.seed===901);
 assert.equal(await p.evaluate(k=>localStorage.getItem('r2r.daily.'+k),key),before[1],'续玩不扣次数');assert.equal(await p.evaluate(()=>S.loadState().slotId),'s1');
 // 菜单打开后另一个标签替换了今日槽：不能恢复成另一场、也不能切当前游标。
 await p.evaluate(()=>{S.activateSaveSlot('s2');APP.state=null;APP.go('title');});await p.locator('[data-act="mode-period"]').first().click();
 await p.evaluate(()=>{const r=S.listSaveSlots().find(e=>e.id==='s1').run;r.team.tag='另一窗口推进';if(!S.saveState(r,{activate:false}))throw Error();});
 await resume.click();assert.equal(await p.evaluate(()=>S.loadState().slotId),'s2');assert.equal(await p.evaluate(()=>APP.state),null);
 // 直接从冷启动进入真实殿堂；模拟离线榜单，不捏造任何对手记录。
 await p.reload();await p.waitForFunction(()=>window.APP);await init();assert.equal(await p.evaluate(()=>APP.state),null);await p.evaluate(()=>APP.go('challenge'));await p.locator('.ch-lineups .cl-chip').waitFor();assert.equal(await p.getByText('先得有一支球队',{exact:true}).count(),0);assert.equal(await p.evaluate(()=>APP.state.seed),902);
 // 当前槽是刚开局，不能偷偷换到另一个已组队的槽；指给玩家手动切换入口。
 const empty=await p.evaluate(()=>{const r=S.newRun({seed:903});S.reserveSaveSlot(r);S.saveState(r);return r.slotId;});
 await p.reload();await p.waitForFunction(()=>window.APP);await init();await p.evaluate(()=>APP.go('challenge'));
 await p.getByText('当前存档还没有可出战的阵容',{exact:true}).waitFor();assert.equal(await p.evaluate(()=>S.loadState().slotId),empty);
 await p.getByRole('button',{name:'回首页选存档'}).click();await p.evaluate(id=>{const r=S.listSaveSlots().find(x=>x.id===id);S.deleteSaveSlot(id,r.run.saveRevision);S.activateSaveSlot('s2');},empty);
 // 健康备份与损坏的 s1，本机健康 s2 已领先备份。点击实际文件选择与确认，不在测试里替换公开UI。
 const snap=await p.evaluate(()=>{const backup=S.exportSaveData(),r=S.loadState();r.team.name='更新海星';S.saveState(r);
   const head=JSON.parse(localStorage.getItem(S.SAVE_KEY)),one=head.slots.find(e=>e.id==='s1'),two=head.slots.find(e=>e.id==='s2');
   const bad=S.SAVE_KEY+'.body.s1.'+one.body,good=S.SAVE_KEY+'.body.s2.'+two.body;localStorage.setItem(bad,'{原始损坏}');
   APP.go('title');return {backup:JSON.stringify(backup),good,bytes:localStorage.getItem(good)};});
 const open=()=>p.locator('[data-act="slots"],[data-act="save-slots"],button[title="管理存档"]').first();let slotBtn=open();if(!await slotBtn.count())slotBtn=p.getByRole('button',{name:/我的存档/}).first();await slotBtn.click();
 const file=async()=>{const f=p.waitForEvent('filechooser');await p.getByRole('button',{name:'从备份救援'}).click();await (await f).setFiles({name:'healthy.json',mimeType:'application/json',buffer:Buffer.from(snap.backup)});};
 await file();await p.getByRole('heading',{name:'只救援这些槽位？'}).waitFor();assert.ok((await p.locator('#modalRoot .modal').innerText()).includes('本机完好槽（s2）不会被覆盖'));
 await p.getByRole('button',{name:'先不导入'}).click();await p.getByRole('button',{name:'从备份救援'}).waitFor();assert.equal(await p.evaluate(q=>localStorage.getItem(q),snap.good),snap.bytes);
 await file();await p.getByRole('button',{name:'确认救援'}).click();await p.getByRole('button',{name:'下载上次救援的损坏原件'}).waitFor();
 const out=await p.evaluate(q=>[S.listSaveSlots().map(e=>[e.id,e.run.team.name]),localStorage.getItem(q)],snap.good);assert.deepEqual(out[0],[['s1','今日老虎'],['s2','更新海星']]);assert.equal(out[1],snap.bytes);
 const dl=p.waitForEvent('download');await p.getByRole('button',{name:'下载上次救援的损坏原件'}).click();const download=await dl,artifact=JSON.parse(fs.readFileSync(await download.path(),'utf8'));assert.equal(artifact.slots[0].raw,'{原始损坏}');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));console.log('✓ '+w+'×'+h+'：真实种子续玩不扣、陈旧按钮不切槽、冷启动正确球队、备份救援可取消/确认、健康正文原字节与下载损坏原件。');await ctx.close();
}}finally{await browser.close();srv.close();}
