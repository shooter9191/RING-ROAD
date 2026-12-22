// 使用真实 title→team 路由。仅请求内存中的本地静态文件，不碰线上应用。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(process.argv[2]||'.'), origin='http://127.0.0.1';
const mime={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const args=process.env.RR_SERVERLESS_CHROMIUM==='1'?['--single-process','--no-zygote','--font-render-hinting=none','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader']:[];
async function main(){
  const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||process.env.CHROMIUM||undefined,args});
  try{
    const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});
    await ctx.route('**/*',async rt=>{
      const u=new URL(rt.request().url());
      if(u.origin!==origin)return rt.abort();
      if(u.pathname.startsWith('/api/'))return rt.fulfill({status:403,json:{error:'offline'}});
      const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
      if(!f.startsWith(root+path.sep)||!fs.statSync(f,{throwIfNoEntry:false})?.isFile())return rt.fulfill({status:404,body:''});
      return rt.fulfill({path:f,contentType:mime[path.extname(f)]});
    });
    const p=await ctx.newPage();p.setDefaultTimeout(10000);
    await p.goto(origin);await p.waitForFunction(()=>window.APP?.screen==='title');
    const select=async mode=>{
      await p.locator('[data-act=mode-'+mode+']').tap();
      const name=p.locator('#modalRoot input');if(await name.isVisible()) {await name.fill('本机验收');await name.press('Enter');}
      await p.waitForFunction(()=>APP.screen==='team');
      const note=await p.locator('#screen-team .ts-sec').filter({has:p.getByRole('heading',{name:'赛程长度',exact:true})}).locator('.ts-note').innerText();
      return note;
    };
    const exp=await select('expanded15');
    assert.match(exp,/15 场/,'实验建队要按每季场数说明，不是只写15季');
    assert.match(exp,/第 7 场开放交易/);
    assert.match(exp,/不上正式榜|不进入正式榜|不计入王朝排行榜/,'实验不能向玩家承诺上传');
    assert.doesNotMatch(exp,/按穹顶总分上王朝排行榜/);
    await p.getByRole('button',{name:'← 返回首页'}).tap();
    assert.equal(await select('standard'),'标准局：一个王朝最多 15 季，每年休赛期都可以提前收官；按穹顶总分上王朝排行榜。','标准局提醒保持原样');
    console.log('390×844：新档实际触摸入口（实验/标准）建队提示正确。');
  }finally{await b.close();}
}main().catch(e=>{console.error(e);process.exitCode=1;});
