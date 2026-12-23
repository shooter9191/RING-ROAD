import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)('playwright'),origin='http://localhost:5531',root=new URL('../',import.meta.url);
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [390,1440]){
 const ctx=await b.newContext({viewport:{width,height:width===390?844:1000},isMobile:width===390,hasTouch:width===390});const errors=[],posts=[];
 await ctx.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();if(u.pathname.startsWith('/api/')){if(route.request().method()!=='GET')posts.push(u.pathname);return route.fulfill({json:{top:[],records:[]}});}const f=new URL('.'+(u.pathname==='/'?'/index.html':u.pathname),root);if(!f.href.startsWith(root.href))return route.abort();try{return await route.fulfill({body:readFileSync(f),contentType:f.pathname.endsWith('.js')?'text/javascript':f.pathname.endsWith('.css')?'text/css':f.pathname.endsWith('.html')?'text/html':'application/octet-stream'});}catch{return route.abort();}});
 await ctx.addInitScript(()=>{localStorage.setItem('r2r.nick','复核');localStorage.setItem('r2r.onboarded','1');});
 const p=await ctx.newPage();p.setDefaultTimeout(25000);p.on('pageerror',e=>errors.push(e.message));
 await p.goto(origin,{waitUntil:'domcontentloaded'});await p.locator('[data-act=mode-standard]').click();await p.waitForFunction(()=>APP.state?.phase==='team');
 assert.equal(await p.evaluate(()=>APP.state.seasonFormat),'unified15');assert.equal(await p.evaluate(()=>APP.state.rosterLedgerEnrollment),1);
 await p.evaluate(async()=>{const s=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),r=APP.state;r.system='twin-towers';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));s.autoLineup(r);r.phase='lineup';r.revealDone=true;r.trainingPoints=6;r.training.off=6;if(!s.saveState(r))throw Error('fixture');APP.go('lineup');});
 await p.getByRole('button',{name:/出征常规赛/}).click();await p.waitForFunction(()=>APP.state?.phase==='season');assert.equal(await p.evaluate(()=>APP.state.season.games.length),15);
 assert.equal(await p.evaluate(async()=> (await import('/js/ui/rank-format.js')).rankFormat(APP.state)),'unified15');
 await p.getByRole('button',{name:'看联盟实力前瞻'}).click();await p.getByRole('heading',{name:'联盟实力前瞻'}).waitFor();assert.equal(await p.locator('.ln-team').count(),15);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.reload({waitUntil:'domcontentloaded'});await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.state?.phase==='season');assert.equal(await p.evaluate(()=>APP.state.season.games.length),15);
 const fixture=JSON.parse(readFileSync(process.env.SUMMER_FIXTURE));
 const original=await p.evaluate(async r=>{const s=await import('/js/state.js');delete r.slotId;delete r.saveInstanceId;delete r.saveRevision;if(!s.reserveSaveSlot(r)||!s.saveState(r))throw Error('old fixture');APP.state=r;APP.go('offseason');return JSON.stringify(s.loadState());},fixture);
 await p.locator('button.off-step').filter({hasText:'开赛'}).click();await p.getByRole('button',{name:'开始第 2 季',exact:true}).click();
 const warn=p.getByRole('button',{name:/放弃本届 .* 签并开赛/});if(await warn.isVisible())await warn.click();
 await p.waitForFunction(()=>APP.state?.seasonNo===2&&APP.state?.phase==='season');
 const read=await p.evaluate(async()=>{const s=await import('/js/state.js'),r=s.loadState(),backup=s.rosterOriginals()[0],old=s.loadRosterOriginal(backup?.key);return [r.season.games.length,r.seasonFormatHistory,JSON.stringify(r.league.officialCourtSeasons[1]),old?.season?.games?.length,old?.phase,old?.league?.picks,(await import('/js/ui/rank-format.js')).rankFormat(r)];});
 assert.equal(read[0],15);assert.equal(read[2],JSON.stringify(fixture.league.officialCourtSeasons[1]));assert.equal(read[3],10);assert.equal(read[4],'offseason');assert.deepEqual(read[5],fixture.league.picks);assert.equal(read[6],null);
 await p.reload({waitUntil:'domcontentloaded'});await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.state?.phase==='season'&&APP.state?.seasonNo===2);
 assert.deepEqual(posts,[]);assert.deepEqual(errors,[]);console.log('new formal15 + existing official10 old snapshot/backup→mixed15 on genuine UI',width);await ctx.close();
}}finally{await b.close();}
