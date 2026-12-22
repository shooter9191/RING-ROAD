import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readingRouter } from '../js/ui/reading-router.js';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const main = read('js/main.js'), html = read('index.html');
for (const name of ['changelog','codex','almanac','social','stats','chain']) {
  assert.ok(main.includes(`import('./screens/${name}.js')`), name + ' 必须初次进入才取模块');
  assert.ok(!new RegExp("from './screens/" + name + "\\.js'").test(main), name + ' 不能在首屏静态引入');
}
for (const name of ['codex','almanac']) assert.ok(html.includes(`<link data-screen-style="${name}" href="css/${name}.css">`));
const deferred = () => { let ok, fail; const p=new Promise((r,j)=>{ok=r;fail=j}); return {p,ok,fail}; };
const a=deferred(), b=deferred(), screens={ title:{}, a:()=>a.p, b:()=>b.p };
let starts=0; const load=screens.a; screens.a=()=>{starts++;return load()};
const styles={};
function placeholder(name) {
  const link=()=>({sheet:null,cloneNode:link,replaceWith(next){styles[name]=next;}});
  return (styles[name]=link());
}
placeholder('a');
const go=readingRouter(screens,name=>styles[name]), shown=[], errors=[];
const call=name=>go(name,()=>shown.push(name),()=>errors.push(name));
const ra=call('a'), again=call('a'), rb=call('b');
assert.equal(starts,1,'只发起一次模块请求');
a.ok({render(){}}); b.ok({render(){}}); await rb;
assert.deepEqual(shown,['b']);
styles.a.sheet={};styles.a.onload();await Promise.all([ra,again]);
assert.deepEqual(shown,['b'],'慢页不能抢回前台');
assert.equal(call('a'),null,'已经加载走同步渲染');
const slow=deferred(); screens.c=()=>slow.p;const rc=call('c');assert.equal(call('title'),null);
slow.ok({render(){}});await rc;assert.deepEqual(shown,['b'],'返回标题后迟到模块静默');
const retry=placeholder('d');screens.d=async()=>({render(){}});
const rd=call('d'),failedNode=styles.d;failedNode.onerror();await rd;assert.deepEqual(errors,['d']);assert.equal(styles.d,retry);
const rd2=call('d');assert.notEqual(styles.d,failedNode);styles.d.sheet={};styles.d.onload();await rd2;assert.deepEqual(shown,['b','d']);
const e=deferred(), fallback=deferred(), attempts=[];const refs={log:()=>e.p}, errlog=[];
const moduleGo=readingRouter(refs,()=>null,(name,count)=>{attempts.push([name,count]);return fallback.p});
const initial=moduleGo('log',()=>errlog.push('opened'),()=>errlog.push('failed'));
e.fail(Error('offline'));await initial;assert.deepEqual(errlog,['failed']);
const next=moduleGo('log',()=>errlog.push('opened'),()=>errlog.push('failed'));
assert.deepEqual(attempts,[['log',1]]);fallback.ok({render(){}});await next;assert.deepEqual(errlog,['failed','opened']);
console.log('✓ 阅读页按需：并发去重、竞态取消、CSS 就绪后渲染、失败保留当前页并可重试');
