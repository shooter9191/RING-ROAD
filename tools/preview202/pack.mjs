import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {posix} from 'node:path';
import assert from 'node:assert/strict';
const dir='dist/';
// 单文件预览自行内嵌脚本和样式，使用未插入网络缓存版本号的入口。
const read=f=>readFileSync(f==='index.html' ? f : dir+f,'utf8');
const media=f=>{const mime={woff2:'font/woff2',jpg:'image/jpeg',mp3:'audio/mpeg',wav:'audio/wav',png:'image/png',webp:'image/webp'}[f.split('.').pop()];assert.ok(mime,f);return 'data:'+mime+';base64,'+readFileSync(dir+f).toString('base64');};
const files=d=>Object.fromEntries(readdirSync(dir+'assets/'+d).map(f=>[f.split('.')[0],media('assets/'+d+'/'+f)]));
const imports={};
function pack(key){
  if(key in imports)return;
  imports[key]='';
  let js=read('js/'+key);
  js=js.replace(/from (['"])(\.[^'"]+)\1/g,(_,q,path)=>{
    const child=posix.join(posix.dirname(key),path);pack(child);return "from '"+child+"'";
  });
  js=js.replaceAll('localStorage','previewStore');
  if(key==='main.js')js=js.replace("new URLSearchParams(location.search)","new URLSearchParams('dev=1&reveal=0&fill=1&screen=game')").replace('        autoLineup(run);',
     'const cast=[...window.demoFive,null,null,null];const others=run.roster.filter(p=>!cast.includes(p.id));run.roster=cast.map((id,i)=>({...run.roster[i],...(id?POOL.find(p=>p.id===id):others.shift()),slotIndex:i}));autoLineup(run);');
  if(key==='ui/court-pixel.js'){
    js=js.replace("new URL('../../assets/court/floor.webp', import.meta.url).href",JSON.stringify(media('assets/court/floor.webp')))
     .replace("new URL('../../assets/stars/' + name + '.png', import.meta.url).href",'('+JSON.stringify(files('stars'))+')[name]');
    js+='\nexport const ready=Promise.all([...new Set(Object.values(faces).map(f=>f.img))].map(i=>i.decode()));';
  }
  if(key==='ui/audio.js'){
    js=js.replace(/let base;[\s\S]*?catch \(e\) \{ return; \}/,'const base='+JSON.stringify(files('sfx'))+';')
      .replace(/fetch\(new URL\(name === 'dunk'.*?base\)\)/,'fetch(base[name])');
  }
  if(key==='data/player-photos.js')js='export const PLAYER_PHOTOS=window.photoData';
  imports[key]='data:text/javascript;base64,'+Buffer.from(js).toString('base64');
}
pack('main.js');
let html=read('index.html').replace(/<link rel="stylesheet" href="(css\/.*?\.css)">/g,(_,file)=>'<style>'+read(file).replace(/url\(\.\.\/(assets\/fonts\/[^)]+)\)/g,(_,f)=>'url('+media(f)+')')+'</style>')
  .replace('src="assets/tipoff.jpg"','src="'+media('assets/tipoff.jpg')+'"')
  .replace('<script type="module" src="js/main.js"></script>',()=>'<script>const db=new Map();window.previewStore={getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,String(v)),removeItem:k=>db.delete(k),clear:()=>db.clear()};const nativeFetch=window.fetch.bind(window);window.fetch=(url,o)=>String(url).startsWith("data:")?nativeFetch(url,o):Promise.reject(Error("offline"));window.photoData='+JSON.stringify(files('players'))+'</script><script type="importmap">'+JSON.stringify({imports})+'</script><script type="module">'+readFileSync('tools/preview202/gallery.js','utf8')+'</script>');
assert.ok(imports['ui/court-pixel.js'] && html.includes('importmap'));
writeFileSync('Ring-Road-202.html',html);
