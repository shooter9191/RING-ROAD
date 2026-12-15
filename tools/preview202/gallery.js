import {POOL} from 'data/players.js';
import {playerSprite,ready} from 'ui/court-pixel.js';
const host=document.createElement('div');
host.style.cssText='position:fixed;inset:0;z-index:2147483646;background:#10151e;color:#f7f5ee;overflow:auto;color-scheme:dark';
document.body.append(host);
const root=host.attachShadow({mode:'open'});
root.innerHTML=`<style>
*{box-sizing:border-box}main{max-width:1240px;margin:auto;padding:0 30px 40px;font:15px "Microsoft YaHei",sans-serif}
header,nav,.tools,.row{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{height:64px;border-bottom:1px solid #303948;font-size:18px;font-weight:900}header span{color:#ffc654}
small,.slot i,.slot em,output{font:bold 13px Consolas,monospace;color:#aab7c9;letter-spacing:.05em}
h1,h2{margin:0}h1{font-size:30px}h2{font-size:20px;white-space:nowrap}
.row{padding:21px 0 16px}button,input{font:inherit;color:inherit;border:1px solid #374353;border-radius:7px;background:#1a2330;min-width:0}
button{cursor:pointer;transition:background .12s}button:hover{background:#29384b;border-color:#b7c3d4}nav button,input{height:44px;padding:0 18px}#play{font-weight:900;color:#151921;background:#ffc453;border:none;padding:0 26px}#play:hover{background:#ffdb88}
#five,#pool{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}
.slot{position:relative;padding:8px 0 12px;background:linear-gradient(#1b2332,#242f40);overflow:hidden}
.slot i,.slot em{position:absolute;top:12px;left:13px;font-size:15px;color:#bdcadc}
.slot em{left:auto;right:13px}
.slot[aria-pressed=true],.pick[aria-pressed=true]{border-color:#ffca5a;box-shadow:inset 0 0 0 1px #ffca5a;background:linear-gradient(#443522,#292624);color:#ffcf72}
.slot[aria-pressed=true] i{color:#ffcf72}
canvas{display:block;margin:auto;image-rendering:pixelated}
.slot canvas{width:100%!important;max-width:206px;height:auto!important;margin-bottom:6px}
strong{display:block;font-size:17px}strong,b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tools{position:sticky;top:0;z-index:2;background:#10151e;padding:22px 0 14px}
input{width:285px;margin-left:auto;background:#0a1018}#status{font-size:14px;color:#ffca5a}
#pool{grid-template-columns:repeat(auto-fill,minmax(102px,1fr));gap:8px}
.pick{padding:10px 4px;border-color:transparent}.pick b{display:block;margin:7px auto 3px;font-size:14px}.pick small{font-size:11px}
p{color:#abbacc}button:focus-visible,input:focus-visible{outline:2px solid #f9c351;outline-offset:2px}
@media(max-width:720px){
main{padding:0 10px 30px}header{height:46px;font-size:16px}header small{font-size:10px}h1,h2{font-size:18px}nav{gap:6px}nav button,#play{height:39px;padding:0 12px;font-size:13px}
.row{padding:14px 0 12px}#five{gap:4px}.slot{padding:6px 0 8px}.slot canvas{width:146%!important;margin:16px -23% 3px;max-width:none}.slot i,.slot em{top:6px;left:6px;font-size:10px}.slot em{left:auto;right:5px}strong{font-size:12px}
.tools{flex-wrap:wrap;gap:8px;padding:14px 0 10px}.tools h2{font-size:16px}#status{font-size:12px}input{width:100%;order:3;height:38px;font-size:16px;padding:0 10px}
#pool{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}.pick b{font-size:12px}.pick small{font-size:10px}.pick canvas{max-width:100%;height:auto!important}
}
</style>
<main>
<header><div>冠军<span>之路</span></div><small>ROAD TO THE RING　 /　试训馆</small></header>
<div class="row"><h1>首发五人</h1><nav><button id="shuffle">随机阵容</button><button id="play">进入比赛　▶</button></nav></div>
<div id="five"></div>
<div class="tools"><h2>球员库　<output></output></h2><span id="status" aria-live="polite"></span><input type="search" placeholder="搜索中文名、英文名或 ID" aria-label="搜索球员"></div>
<div id="pool"></div><p hidden>没有匹配的球员，试试姓氏或球员 ID。</p>
</main>`;
const $=s=>root.querySelector(s);
await ready;
const starters=['p127','p100','p099','p128','p118'];
let active=0;
const byId=id=>POOL.find(p=>p.id===id);
const label=p=>p.id==='p100'?'科比':p.cn.split('·').pop();
const positions=['PG','SG','SF','PF','C'];
const tiles=new Map();
function update(){
  $('#five').replaceChildren(...starters.map((id,i)=>{
    const p=byId(id),b=document.createElement('button');
    b.className='slot';b.title=p.cn+' / '+p.en;b.dataset.id=id;
    b.setAttribute('aria-pressed',i===active);
    b.innerHTML='<i>'+positions[i]+'</i><em>#'+p.num+'</em><strong>'+label(p)+'</strong>';
    b.prepend(playerSprite(p,{mode:'full',color:'#d9323e',box:250}));
    b.onclick=()=>{active=i;update();$('#five').children[i].focus({preventScroll:true})};
    return b;
  }));
  for(const [id,b] of tiles)b.setAttribute('aria-pressed',starters.includes(id));
  $('#status').textContent='点下方球员替换 '+positions[active]+' · '+label(byId(starters[active]));
}
const order=[...starters,'p105','p074','p132','p075','p135'];
for(const p of [...order.map(byId),...POOL.filter(p=>!order.includes(p.id))]){
  const b=document.createElement('button');b.className='pick';b.dataset.id=p.id;b.title=p.cn+' / '+p.en+' / '+p.id;
  b.innerHTML='<b>'+label(p)+'</b><small>'+p.id+' · '+p.pos+'</small>';
  b.prepend(playerSprite(p,{mode:'head',box:58}));
  b.onclick=()=>{
    const i=starters.indexOf(p.id);
    if(i>=0)active=i;
    else {starters[active]=p.id;active=(active+1)%5;}
    update();host.scrollTop=0;
  };
  tiles.set(p.id,b);$('#pool').append(b);
}
function filter(){
  const q=$('input').value.toLowerCase().trim();let count=0;
  for(const b of tiles.values()){b.hidden=!b.title.toLowerCase().includes(q);if(!b.hidden)count++}
  $('output').textContent=count+' / '+POOL.length;$('p').hidden=count>0;
}
$('input').oninput=filter;
$('#shuffle').onclick=()=>{
  positions.forEach((pos,i)=>{const list=POOL.filter(p=>p.pos===pos);starters[i]=list[Math.floor(Math.random()*list.length)].id});
  active=0;$('input').value='';filter();update();
};
$('#play').onclick=async()=>{
  window.demoFive=[...starters];
  host.remove();
  document.addEventListener('click',e=>{
    if(e.target.closest('button')?.textContent.trim()==='退出'){e.stopImmediatePropagation();location.reload()}
  },true);
  await import('main.js');
};
filter();update();
