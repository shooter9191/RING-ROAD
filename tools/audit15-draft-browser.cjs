// Local-only browser regression. NODE_PATH=... CHROMIUM_EXECUTABLE=... node tools/audit15-draft-browser.cjs [dist]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(process.argv[2]||'.');
const mime={'.js':'application/javascript','.html':'text/html','.css':'text/css','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.jpg':'image/jpeg'};
const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
  if(!['GET','HEAD'].includes(req.method)||!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile())return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  try {for(const [width,height] of [[390,844],[1440,1000]]){
    const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--disable-dev-shm-usage']});
    try{
      const context=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce',locale:'zh-CN'}),errors=[];
      await context.route('**/*',r=>new URL(r.request().url()).origin!==origin?r.abort():new URL(r.request().url()).pathname.startsWith('/api/')?r.fulfill({status:200,json:{ok:true,entries:[]}}):r.continue());
      const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
      const btn=(s,reg=false)=>p.locator('.screen.is-active').getByRole('button',{name:s,exact:!reg});
      const resume=async()=>{await p.reload();await p.locator('[data-act=resume]').click();};
      await p.goto(origin);await p.waitForFunction(()=>window.APP);
      for(const [seed,idx,legacy] of [[32,2,true],[3,3,false]]){
        const before=await p.evaluate(async({seed,idx,legacy})=>{
          const S=await import('/js/state.js'),{ALL_PLAYERS}=await import('/js/data/player-editions.js'),{saveNick}=await import('/js/ui/player.js');saveNick('选秀验收');
          const r=S.newRun({seed});r.phase='draft';r.system='twin-towers';S.dealHand(r,ALL_PLAYERS);
          const card=r.draft.hand[idx];
          if(legacy){if(card.pid!=='p127-warriors22'||card.clue!=='GSW')throw Error('wrong Curry fixture');Object.assign(card,{clueFake:true,clueTruth:'#30'});}
          if(!S.saveState(r))throw Error('fixture save failed');return {tokens:r.draft.rerolls,initial:card.clue,truth:card.clueTruth};
        },{seed,idx,legacy});
        await resume();const select=()=>p.locator('.screen.is-active .hand .bcard').nth(idx).click();
        await select();await btn(/^核实线索/,true).click();
        const status=await p.locator('.screen.is-active .clue-result').innerText();
        assert.match(status,legacy?/属实/:/识破烟雾弹/);
        await resume();await select();assert.equal(await btn(/^核实线索/,true).count(),0);
        assert.equal(await p.evaluate(()=>APP.state.draft.rerolls),before.tokens-1);
        await btn(/^签下 · /,true).click();const ticket=await p.evaluate(()=>APP.state.draft.used[0].receipt);
        assert.deepEqual([ticket.result,ticket.original,ticket.atSigning],legacy?['true','GSW','GSW']:['fake',before.initial,before.truth]);
      }
      await p.evaluate(async()=>{
        const S=await import('/js/state.js'),D=await import('/js/dynasty.js'),{ensureSocial}=await import('/js/sim/social.js');
        const r=S.newRun({seed:25});r.phase='season';r.system='twin-towers';D.initLeague(r);D.seedContracts(r);ensureSocial(r).guideSeen=true;
        r.season.standings=S.simulateStandings(r);const off=D.runOffseason(r);off.step='draft';
        if(!off.draft.log.some(p=>p.cn==='安东尼·爱德华兹'))throw Error('seed25 must auto-pick Edwards');
        if(!S.saveState(r))throw Error('offseason fixture failed');
      });
      await resume();
      async function view(){
        await btn('球队社媒').click();await btn('选秀风向').click();
        const panel=p.locator('.screen.is-active .soc-draft-intel');await panel.waitFor();
        const names=await panel.locator('.soc-intel-cards h3').allTextContents();
        await p.locator('.screen.is-active .media-nav button').first().click();return names;
      }
      const pre=await view();assert.ok(pre.includes('安东尼·爱德华兹'));await btn('揭晓第 4 顺位').click();assert.deepEqual(await view(),pre);
      await resume();assert.deepEqual(await view(),pre);await btn('跳过，直接看结果').click();assert.deepEqual(await view(),pre);
      await btn('进入选秀').click();const post=await view();assert.ok(!post.includes('安东尼·爱德华兹'));await resume();assert.deepEqual(await view(),post);
      // A recorded, user-lost final with a traded original pick; expose only the public lottery ceremony cells.
      const champName=await p.evaluate(async()=>{
        const S=await import('/js/state.js'),D=await import('/js/dynasty.js'),{teamNameOf}=await import('/js/sim/draft-assets.js');
        const r=S.newRun({seed:116});r.phase='result';r.system='twin-towers';D.initLeague(r);D.seedContracts(r);r.season.standings=S.simulateStandings(r);
        const c=r.season.standings.slice(1,8).find(t=>t.id!=='me').id;r.bracket={round:2,champion:null,rounds:[{series:[]},{series:[]},{bestOf:7,series:[{a:'me',b:c,w:{a:3,b:4},done:true,winner:c}]}]};r.champion=false;
        r.league.picks.find(q=>q.year===2&&q.round===1&&q.orig===c).owner='me';
        D.runOffseason(r).step='draft';if(!S.saveState(r))throw Error('finals save failed');return teamNameOf(r,c);
      });
      await resume();await btn('跳过，直接看结果').click();const last=p.locator('.screen.is-active [aria-label="其余首轮顺位"] li').last();
      assert.equal(await last.locator('b').innerText(),'#16');assert.equal(await last.locator('strong').innerText(),champName);
      assert.match(await last.locator('small').innerText(),/现归.*（你）/);assert.deepEqual(errors,[]);
      console.log('Chromium '+width+'×'+height+': legacy Curry GSW verified, genuine decoy corrected, exactly one token/receipt/reload; seed25: '+pre.join('/')+' → '+post.join('/')+' only on entry; traded AI champion original at #16.');
    }finally{await browser.close();}
  }}finally{server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
