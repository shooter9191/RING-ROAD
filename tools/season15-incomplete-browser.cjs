// G13 赛果丢失后重载，走真实 G15、结算/休赛期导航和存档恢复入口。只读本地静态文件。
const {chromium}=require('playwright'), fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'.'), origin='http://127.0.0.1';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml'};
(async()=>{
  for(const width of [390,1440]){const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:process.env.RR_SERVERLESS_CHROMIUM==='1'?['--single-process','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader']:[]});
  try{
    const ctx=await b.newContext({viewport:{width,height:width===390?844:1000},hasTouch:width===390,reducedMotion:'reduce'});
    await ctx.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin || u.pathname.startsWith('/api/'))return route.abort();
      const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
      if(!f.startsWith(root+path.sep)||!fs.statSync(f,{throwIfNoEntry:false})?.isFile())return route.fulfill({status:404,body:''});
      return route.fulfill({path:f,contentType:mime[path.extname(f)]});
    });
    const p=await ctx.newPage(),errors=[];p.on('pageerror',err=>errors.push(err.message));
    await p.goto(origin+'/?experiment=15');await p.waitForFunction(()=>!!window.APP);
    await p.evaluate(async(width)=>{
      const [S,D,E,Y,T,screen,G]=await Promise.all(['/js/state.js','/js/dynasty.js','/js/data/player-editions.js','/js/data/systems.js','/js/data/teams.js','/js/screens/season.js','/js/sim/season-goals.js'].map(x=>import(x)));
      localStorage.setItem('r2r.nick','测试教练');localStorage.setItem('r2r.onboarded','1');
      const r=S.newRun({seed:870001,seasonFormat:'expanded15'});r.system=Y.SYSTEMS[0].id;
      for(let n=0;n<8;n++){S.dealHand(r,E.ALL_PLAYERS);const c=r.draft.hand.map((c,i)=>({...c,i})).filter(c=>r.cap-c.price>=(7-n)*4).sort((a,b)=>b.price-a.price)[0];if(!S.pickCard(r,E.ALL_PLAYERS,c.i).ok)throw Error('盲选失败');}
      S.autoLineup(r);D.seedContracts(r);S.buildSchedule(r);r.phase='season';G.selectGoal(r,'wins');S.reserveSaveSlot(r);
      for(let n=0;n<14;n++){const f=r.season.games[n];screen.quickSim(r,T.findTeam(f.oppId),f);}
      r.season.games[12].result=width===390?null:{us:96,them:96,win:false};if(!S.saveState(r))throw Error('保存失败');
    },width);
    await p.reload();await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.screen==='season'&&APP.state.season.idx===14);
    await p.locator('#screen-season').getByRole('button',{name:'快速模拟',exact:true}).click();
    await p.getByRole('button',{name:'直接结算',exact:true}).click();
    await p.waitForFunction(()=>APP.state.season.idx===15&&!document.querySelector('#screen-season').inert);
    const season=p.locator('#screen-season');
    assert.doesNotMatch(await season.innerText(),/排名不够|看看结算/,'没有最终排位不能宣告出局');
    assert.match(await season.innerText(),/备份/);
    const initial=await p.evaluate(()=>{const r=APP.state;return [r.phase,r.season.seed??null,r.history.length,r.career.seasons,!!r.offseason,!!r.experimentArchivedSeason,r.season.games[12].result,!!r.season.games[14].result];});
    assert.deepEqual(initial,['season',null,0,0,false,false,width===390?null:{us:96,them:96,win:false},true]);
    assert.equal(await p.evaluate(()=>APP.state.season.regularAwards??null),null,'赛季未结算也不能冻结常规赛奖项');
    const snapshot=()=>p.evaluate(()=>JSON.stringify([APP.state.phase,APP.state.season,APP.state.history,APP.state.career,APP.state.offseason,APP.state.experimentArchivedSeason]));
    const baseline=await snapshot();
    for(const screen of ['result','offseason','bracket']){
      await p.evaluate(screen=>APP.go(screen),screen);
      assert.equal(await p.evaluate(()=>APP.screen),'season',screen+'不能绕过赛果校验');
      assert.equal(await snapshot(),baseline);
    }
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await season.getByRole('button',{name:/回标题/}).click();await p.waitForFunction(()=>APP.screen==='title');
    await p.locator('[data-act=slots]').click();await p.getByRole('button',{name:'导入存档',exact:true}).waitFor({state:'visible'});
    await p.reload();await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.screen==='season');
    assert.equal(await snapshot(),baseline,'重载后应保留第15场且第13场原样不动');assert.deepEqual(errors,[]);
    console.log(width+'px: G13缺失或无效→读档→实打G15；没有淘汰/归档/签位；直接导航三项被拦；进度保留，可从备份恢复。');
    await ctx.close();
  }finally{await b.close();}}
})().catch(e=>{console.error(e);process.exitCode=1;});
