// 真 Chromium + 本地静态响应，拦截所有外部网络；完整走首页 → 历史实验档案 → 接手 → 交易桌 → 第8场 → 读档。
import assert from 'node:assert/strict';
import opening from '../js/data/rescue-opening.js';
const guard=opening.roster.find(p=>p.pos==='PG'&&p.injury>0),expire=opening.roster.filter(p=>p.contract===1).length;
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{for(const [w,h] of [[320,700],[390,844],[1440,1000]]){
 const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<500,hasTouch:w<500,reducedMotion:'reduce'}),errors=[],api=[],loads=[];
 await c.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.hostname!=='127.0.0.1')return r.abort();
  if(u.pathname.startsWith('/api/')){api.push([u.pathname,r.request().method()]);return r.fulfill({json:{top:[],records:[],entries:[]}});}
  const path=u.pathname==='/'?'index.html':u.pathname.slice(1);if(path.includes('..'))return r.abort();loads.push(path);
  try{const body=await readFile(new URL('../'+path,import.meta.url)),mime={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',jpg:'image/jpeg',png:'image/png',webp:'image/webp',woff2:'font/woff2'};
   return r.fulfill({body,contentType:mime[path.split('.').pop()]});}catch{return r.fulfill({status:404,body:''});}
 });
 const p=await c.newPage();p.setDefaultTimeout(7000);p.on('pageerror',e=>errors.push(e.message));await p.goto('http://127.0.0.1/');await p.waitForFunction(()=>!!window.APP);
 const btn=(label,scope=p)=>scope.getByRole('button',{name:label,exact:true});
 const formal=await p.evaluate(async()=>{
  const S=await import('/js/state.js'),{saveNick}=await import('/js/ui/player.js');
  saveNick('救火测试');const r=S.newRun({seed:8735});r.phase='team';S.reserveSaveSlot(r);S.saveState(r);return JSON.stringify(S.listSaveSlots());
 });
 assert(!loads.includes('js/data/rescue-opening.js'));await p.locator('#saveSlotsBtn').click();await btn('历史实验档案').click();await p.waitForURL('**/?experiment=15');await p.waitForFunction(()=>!!window.APP);
 assert.equal(await p.locator('[data-act=rescue-entry],[data-act=rescue-start]').count(),0);
 const exp=await p.evaluate(async()=>{const S=await import('/js/state.js');const r=S.newRun({seed:283,seasonFormat:'expanded15'});r.phase='team';S.reserveSaveSlot(r);S.saveState(r);return JSON.stringify(S.listSaveSlots());});
 await p.locator('[data-act=return-standard]').click();await p.waitForURL('**/');await p.waitForFunction(()=>!!window.APP);await p.locator('[data-act=mode-challenge]').click();await p.locator('[data-act=rescue-entry]').click();await p.waitForURL('**/?challenge=rescue');
 const open=p.getByRole('button',{name:/救火经理挑战/});await open.waitFor();assert(!loads.includes('js/data/rescue-opening.js'));api.length=0;
 await open.click();await btn('先不接手').click();assert.equal(await p.evaluate(async()=>(await import('/js/state.js')).listSaveSlots().length),0);
 await open.click();await btn('接手球队').waitFor();const brief=await p.locator('#modalRoot').innerText();assert(brief.includes('2 胜 5 负')&&brief.includes(guard.cn)&&brief.includes(expire+' 份合同'),brief);
 await btn('接手球队').click();await p.waitForFunction(()=>APP.screen==='season');
 assert.equal(await p.evaluate(()=>APP.state.season.idx),7);assert.equal(await p.evaluate(()=>APP.state.roster.find(p=>p.pos==='PG'&&p.injury>0)?.injury),1);
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.locator('#screen-season').getByRole('button',{name:'交易',exact:true}).click();
 await p.waitForFunction(()=>APP.screen==='trade');await p.evaluate(()=>APP.go('season'));
 await p.getByRole('button',{name:'快速模拟',exact:true}).click();await p.waitForFunction(()=>APP.state.season.idx===8);
 await p.reload();await p.waitForFunction(()=>!!window.APP);await p.locator('[data-act="resume"]').click();await p.waitForFunction(()=>APP.screen==='season'&&APP.state.season.idx===8);
 const info=await p.evaluate(async id=>{const r=(await import('/js/state.js')).loadState();return [r.season.record,r.stats.team.games,r.season.games.filter(f=>f.result).length,r.roster.find(p=>p.id===id).injury];},guard.id);
 assert.equal(info[1],8);assert.equal(info[2],8);assert.equal(info[3],guard.injury-1);
 await p.evaluate(()=>APP.go('title'));
 // Exercise the actual save-management controls and file chooser.
 await p.locator('#saveSlotsBtn').click();const downloadP=p.waitForEvent('download');
 await btn('导出存档').click();const dl=await downloadP;assert(dl.suggestedFilename().includes('rescue-manager'));
 const file=await readFile(await dl.path());const pack=JSON.parse(file.toString());assert.equal(pack.formatVersion,5);assert.equal(pack.slots[0].run.season.idx,8);
 const picker=p.waitForEvent('filechooser');await btn('导入存档').click();await (await picker).setFiles({name:'rescue.json',mimeType:'application/json',buffer:file});await btn('确认导入').click();
 await p.waitForFunction(()=>document.querySelector('#modalRoot')?.textContent?.includes('我的救火挑战存档'));
 // Retain the restored game, then simulate an old v0.34.0 save beside an ordinary experiment.
 await p.evaluate(()=>{const old={...JSON.parse(localStorage.getItem('r2r.rescue.saves')).slots[0].run,slotId:'s2',seasonFormat:'expanded15',saveInstanceId:'legacy-origin',saveRevision:'legacy-G8'};const key='r2r.expanded15.saves',entry=JSON.parse(localStorage.getItem(key));entry.slots.push({id:'s2',updatedAt:421,run:old});localStorage.setItem(key,JSON.stringify(entry));});
 await p.reload();await p.waitForFunction(()=>!!window.APP);assert(await p.getByText(/已将 1 份旧救火进度/).isVisible());const old=await p.evaluate(async()=>{const S=await import('/js/state.js');return S.listSaveSlots().map(e=>[e.id,e.run.season.idx,e.run.saveRevision,e.run.seasonFormat]);});assert.equal(old.length,2);assert.deepEqual(old[1],['s2',8,'legacy-G8','rescue15']);
 await p.locator('[data-act=return-standard]').click();await p.waitForURL('**/');await p.waitForFunction(()=>!!window.APP);await p.locator('#saveSlotsBtn').click();await btn('历史实验档案').click();await p.waitForURL('**/?experiment=15');await p.waitForFunction(()=>!!window.APP);
 assert.equal(await p.evaluate(async()=>JSON.stringify((await import('/js/state.js')).listSaveSlots())),exp);
 await p.locator('[data-act=return-standard]').click();await p.waitForFunction(()=>!!window.APP);
 assert.equal(await p.evaluate(async()=>JSON.stringify((await import('/js/state.js')).listSaveSlots())),formal);
 assert.deepEqual(api,[]);assert.deepEqual(errors,[]);console.log(w+'px：正常/实验档隔离，简报取消不占槽，真实签接、交易桌、第8场、刷新继续，无API请求',info);await c.close();
}}finally{await browser.close();}
