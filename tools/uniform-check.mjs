import assert from 'node:assert/strict';
import { CUTS, historicalUniform, playerUniform, matchUniforms, distinct } from '../js/data/uniforms.js';
import { CHAMPION_TEAMS } from '../js/data/champions.js';
import { PALETTES, LEGEND_TEAMS } from '../js/data/league.js';
import { SKIN_LIST } from '../js/data/chain-rewards.js';
import { collectKits, kitProgress, SPECIAL_KITS } from '../js/data/kit-collection.js';

const palettes = [...PALETTES, ...SKIN_LIST.map(s => s.palette)];
const teams = [...CHAMPION_TEAMS, ...LEGEND_TEAMS];
const sample = (year,home=true) => historicalUniform(CHAMPION_TEAMS.find(t=>t.year===year),home);
assert.equal(CHAMPION_TEAMS.length,66);
assert.equal(sample(1987).id,'show');
assert.equal(sample(2017).id,'bay');
assert.equal(sample(2001).id,'west');
assert.ok(sample(2001).length > sample(1987).length);
assert.notEqual(sample(1987).trim,sample(2017).trim);
assert.equal(sample(1996,false).id,'wind');
assert.equal(sample(1986,false).id,'east');
assert.equal(sample(2013,false).id,'fire');
assert.equal(sample(2013,false).trim,'#cf1536');
assert.equal(sample(1987).trim,sample(2001).trim);
assert.equal(matchUniforms({}, {primary:'#ffcb31'}, {id:'lal87',abbr:'LAL'},false).them.base, '#552583');
assert.equal(playerUniform({},palettes[0]).id,'wind');
assert.equal(playerUniform({uniform:'old-style'},palettes[0]).id,'wind');
const custom = {
  team: {
    uniform: 'show', homeKit: { base: '#ffbd28', trim: '#552583', neck: 'v', print: 'solid' },
    awayKit: { cut: 'bay', base: '#164797', trim: '#ffbd28', pants: 'long', neck: 'split', print: 'shadow' },
  },
};
const visitor = matchUniforms(custom,palettes[0],teams[0],false).us;
assert.equal(visitor.id,'bay');
assert.equal(visitor.base,'#164797');
assert.equal(visitor.neck,'split');
assert.equal(visitor.length,1.02);
assert.equal(visitor.print,'shadow');
const host = matchUniforms(custom,palettes[0],teams[0],true).us;
assert.equal(host.id,'show');
assert.equal(host.base,'#ffbd28');
assert.equal(host.neck,'v');
delete custom.team.awayKit;
assert.deepEqual(playerUniform(custom.team,palettes[0],false),host);
assert.equal(playerUniform({homeKit:{base:'#fffafa',num:'#fffafa'}},palettes[0]).print,'border');
assert.equal(playerUniform({homeKit:{base:'invalid'}},palettes[0]).base,palettes[0].primary);
let checks = 0;
for (const team of teams) {
  assert.notEqual(historicalUniform(team,true).base, historicalUniform(team,false).base);
  for (const home of [true,false]) {
    const preferred = historicalUniform(team,!home);
    for (const palette of palettes) {
      for (const [uniform] of CUTS) {
        const run = { team:{uniform,abbr:'MAM'} };
        const {us,them} = matchUniforms(run,palette,team,home);
        assert.equal(us.id,uniform);
        assert.equal(us.base,palette.primary);
        assert.equal(them.id,preferred.id);
        assert.ok(distinct(us.base,them.base),team.id+' '+us.base+' '+them.base);
        if (distinct(us.base,preferred.base)) assert.deepEqual(them,preferred);
        for (const key of ['base','trim','edge','num','outline']) {
          assert.match(them[key],/^#[0-9a-f]{6}$/i);
        }
        checks++;
      }
    }
  }
}
console.log('✓ 球衣主客场、撞色、年代差异、旧档默认款',checks,'组');

// 仅使用隔离的内存收藏，不读写玩家浏览器数据。
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key,value) => storage.set(key,value),
};
const wins = (...seasons) => seasons.map(seasonNo => ({ seasonNo, champion:true }));
assert.equal(kitProgress({ history:wins(1,2),champion:true,seasonNo:2 }).trio,false);
assert.equal(kitProgress({ history:wins(1,2,4) }).trio,false);
assert.equal(kitProgress({ history:wins(1,3,2) }).trio,true);
assert.equal(kitProgress({ career:{titles:3} }).trio,false);
assert.equal(kitProgress({ season:{record:{w:9,l:0}} }).perfect,false);
assert.equal(kitProgress({ season:{record:{w:10,l:1}} }).perfect,false);
assert.equal(kitProgress({ history:[{w:10,l:0}] }).perfect,true);
assert.equal(kitProgress({ rivalries:{ch1996:{w:0,l:2}} }).stripe,false);
assert.equal(kitProgress({ rivalries:{chi96:{w:1}} }).stripe,true);
assert.equal(kitProgress({ season:{games:[{oppId:'ch1996',result:{win:true}}]} }).stripe,true);
assert.equal(kitProgress({ season:{games:[{oppId:'ch1997',result:{win:true}}]} }).stripe,false);
assert.equal(collectKits([{}]).have.size,0);
assert.deepEqual(collectKits([{ history:wins(1,2) },{ history:wins(3) }]).fresh.map(k=>k.id),['crown']);
assert.equal(collectKits([{ champion:true }]).fresh.length,0);
assert.deepEqual(collectKits([{ history:wins(1,2), seasonNo:3, champion:true }]).fresh.map(k=>k.id),['trio']);
assert.equal(collectKits([{ rivalries:{ch1996:{w:1}} }],[{wins:10,losses:0}]).have.size,4);
assert.equal(collectKits([{}]).have.size,4);
storage.clear();
assert.equal(collectKits([],[],['champion']).have.has('crown'),true);
storage.clear();
globalThis.localStorage.setItem = () => { throw new Error('full'); };
assert.equal(collectKits([{champion:true}]).stored,false);
for (const kit of SPECIAL_KITS) {
  const run = { team: {uniform:'bay',awayKit:{special:kit.id,cut:'fire',base:'#009988'}} };
  assert.equal(matchUniforms(run,palettes[0],teams[0],true).us.id,'bay');
  for (const team of teams) {
    const {us,them} = matchUniforms(run,palettes[0],team,false);
    assert.equal(us.special,kit.id);
    assert.equal(us.base,kit.base);
    assert.ok(distinct(us.base,them.base));
  }
  delete run.team.awayKit.special;
  assert.equal(playerUniform(run.team,palettes[0],false).base,'#009988');
}
console.log('✓ 四款收藏、同档且连续的三冠、读档补发、去重、切换与存储失败');
