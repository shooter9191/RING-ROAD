// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=... node tools/dynasty-duel-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');assert.equal(root.hostname,'127.0.0.1');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{for(const [w,h] of [[390,844],[1440,1000]]){
 const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<500,hasTouch:w<500,reducedMotion:'reduce'}),errors=[],posts=[];
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==root.origin)return r.abort();if(u.pathname.startsWith('/api/')){if(r.request().method()!=='GET')posts.push(u.pathname);return r.fulfill({json:{top:[],records:[],entries:[]}});}const path=u.pathname==='/'?'index.html':u.pathname.slice(1);if(path.includes('..'))return r.abort();try{const body=await readFile(new URL('../'+path,import.meta.url)),ext=path.split('.').pop(),mime={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',jpg:'image/jpeg',png:'image/png',webp:'image/webp',woff2:'font/woff2'};return r.fulfill({body,contentType:mime[ext]});}catch{return r.fulfill({status:404,body:''});}});
 const p=await c.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));await p.goto(root.href);await p.waitForFunction(()=>!!window.APP);
 const btn=(label,scope=p)=>scope.getByRole('button',{name:label,exact:true});
 await p.evaluate(async()=>{
  const [S,D,{POOL},{quickSim},{findTeam},{saveNick}]=await Promise.all(['/js/state.js','/js/dynasty.js','/js/data/players.js','/js/screens/season.js','/js/data/teams.js','/js/ui/player.js'].map(m=>import(m)));
  saveNick('跨代测试');const r=S.newRun({seed:35});r.system='system';r.revealDone=true;r.phase='season';
  r.roster=['p135','p132','p084','p101','p075','p106','p142','p118'].map(id=>({...structuredClone(POOL.find(p=>p.id===id)),price:12}));S.autoLineup(r);S.buildSchedule(r);D.seedContracts(r);
  for(const f of r.season.games)quickSim(r,findTeam(f.oppId),f);
  r.phase='result';r.social.firstLossPrompted=true;r.savedLineups=[{seasonNo:99,paper:99,players:[]}];
  S.saveState(r);APP.state=r;APP.go('result');
 });
 await btn('封存这一季').click();assert(await btn('这一季已封存').isDisabled());
 await p.evaluate(async()=>{
  const S=await import('/js/state.js'),D=await import('/js/dynasty.js');const r=S.loadState();
  if(r.sealedSeason.players.length!==8||r.savedLineups[0].seasonNo!==99)throw Error('人工位不独立');
  const off=D.runOffseason(r);for(const id of [...off.expiring])D.resign(r,id,3,{overCap:true});
  for(let guard=0;r.roster.length<8;guard++){if(guard>=8)throw Error('休赛期无法组成八人名单');const {makeWalkOn}=await import('/js/data/rookies.js');const a=D.signPlayer(r,makeWalkOn(r,'SF'));if(!a.ok)throw Error('补位失败：'+JSON.stringify(a));}
  D.startNextSeason(r);S.saveState(r);APP.state=r;APP.go('season');
 });
 await p.reload();await p.locator('[data-act="resume"]').click();
 const frozen=()=>p.evaluate(async()=>{const S=await import('/js/state.js');return JSON.stringify(S.loadState());});
 const before=await frozen();
 await btn('迎战封存阵容').click();const ctl=p.locator('.cp-ctl'),panel=p.locator('#gamePanel .panel-card');
 await btn('换人',ctl).click();const subs=p.locator('#modalRoot .subs-col');
 await subs.nth(0).locator('.sub-row').first().click();await subs.nth(1).locator('.sub-row').first().click();await btn('完成').click();
 const final=p.locator('#gamePanel .final'), foul=p.getByRole('dialog',{name:'四犯提醒'});
 for(let i=0;i<44 && !await final.isVisible();i++){
  if(await foul.isVisible())await btn('继续留场',foul).click();
  else if(await btn('跳过本节',ctl).isVisible() && !await panel.isVisible()) {
    const skip=btn('跳过本节',ctl);if(await skip.isEnabled())await skip.click({timeout:2500}).catch(()=>{});
  } else {const next=panel.locator('.pc-actions .btn-primary,.clutch-actions .btn-primary').first();if(await next.isVisible())await next.click();}
  await p.waitForTimeout(230);
 }
 if(!await final.isVisible())throw Error('表演赛未终场：'+(await p.locator('body').innerText()).slice(-1200));
 const score=(await final.locator('.pc-title span').innerText()).split(' - ').map(Number);
 const sums=[];for(const tab of await final.locator('.bs-tabs button').all()){await tab.click();const rows=final.locator('.bs-row:not(.bs-head)');assert.equal(await rows.count(),8);sums.push((await rows.evaluateAll(a=>a.map(r=>Number(r.children[1].innerText)))).reduce((a,b)=>a+b,0));}assert.deepEqual(sums,score);
 await btn('继续',final).click();await btn('回到赛季').click();await btn('迎战封存阵容').waitFor();assert.equal(await frozen(),before);
 // 单槽替换先取消；写入被拒绝的第二次替换，必须等恢复写盘后才允许报成功。
 await p.evaluate(async()=>{
  const S=await import('/js/state.js'),{quickSim}=await import('/js/screens/season.js'),{findTeam}=await import('/js/data/teams.js');
  const r=APP.state;
  for(let guard=0;r.season.idx<r.season.games.length;guard++){if(guard>=r.season.games.length)throw Error('常规赛未推进');const f=r.season.games[r.season.idx],before=r.season.idx,res=quickSim(r,findTeam(f.oppId),f);if(!res.g||r.season.idx!==before+1)throw Error('常规赛第'+(before+1)+'场未结算：'+res.text);}
  const B=await import('/js/screens/bracket.js'),{teamProfile}=await import('/js/sim/ratings.js');
  for(let guard=0;r.phase==='playoffs';guard++){if(guard>=24)throw Error('季后赛未推进');const info=B.currentSeries(r);if(!info)throw Error('缺少季后赛对手');const g=B.quickPlayoffGame(r,findTeam(info.oppId),info,teamProfile(r));if(!B.settleQuickPlayoffGame(r,g,info))throw Error('季后赛未结算');
    if(r.rewardPending){B.simOthers(r);if(B.advanceRound(r)){r.champion=r.bracket.champion==='me';r.phase='result';break;}B.applyReward(r,'off');}}
  S.saveState(r);APP.go('result');
 });
 const savedSeason=()=>p.evaluate(async()=>(await import('/js/state.js')).loadState().sealedSeason.seasonNo);
 await btn('封存这一季').click();await btn('保留旧阵容').click();assert.equal(await savedSeason(),1);
 await p.evaluate(async()=>{const key=(await import('/js/state.js')).SAVE_KEY;const put=Storage.prototype.setItem;window.denySeal=true;
  Storage.prototype.setItem=function(k,v){if(window.denySeal&&String(k).startsWith(key))throw new DOMException('quota','QuotaExceededError');return put.call(this,k,v);};
 });
 await btn('封存这一季').click();await btn('替换封存').click();await btn('重试保存').waitFor();
 assert.equal(await savedSeason(),1);assert(!(await p.locator('#toastRoot').innerText()).includes('已封存第 2'));
 await p.evaluate(()=>{window.denySeal=false;});await btn('重试保存').click();await btn('这一季已封存').waitFor();
 assert.equal(await savedSeason(),2);
 assert.deepEqual(posts,[]);assert.deepEqual(errors,[]);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log(w+'px：封存、读档、跨代同卡、实际换人、双队逐人计分、终场返回，不改档/不上榜',score);await c.close();
}}finally{await browser.close();}
