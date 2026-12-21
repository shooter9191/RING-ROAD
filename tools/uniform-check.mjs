import assert from 'node:assert/strict';
import { editionKits } from '../js/data/edition-kits.js';
import { ALL_PLAYERS, ALL_BY_ID } from '../js/data/player-editions.js';
import { homeUniform, retiredUniform, scoutUniform, reserveUniform } from '../js/data/uniforms.js';
import { jerseyName } from '../js/ui/kit-preview.js';
import { maybeRetireJersey, dynastyScore } from '../js/dynasty.js';
import { CUTS, alternateUniform, historicalUniform, playerUniform, matchUniforms, distinct } from '../js/data/uniforms.js';
import { CHAMPION_TEAMS } from '../js/data/champions.js';
import { PALETTES, LEGEND_TEAMS } from '../js/data/league.js';
import { SKIN_LIST } from '../js/data/chain-rewards.js';
import { collectKits, kitProgress, kitArchive, starKit, SPECIAL_KITS } from '../js/data/kit-collection.js';

const palettes = [...PALETTES, ...SKIN_LIST.map(s => s.palette)];
for (const special of [undefined,...SPECIAL_KITS.map(k => k.id)]) {
  const run = { seasonNo:5, team:{ abbr:'SEA', uniform:'bay', palette:palettes[0],
    homeKit:{ special, neck:'split', print:'shadow', pants:'short', chest:'城市 23', font:'slim',
      shorts:'#761022', band:'#ffe022', sleeve:'#019988', shoe:'#a04153', sock:'#121212' } } };
  const worn = homeUniform(run);
  const scout = scoutUniform(worn,'#397bc5');
  assert.equal(scout.base,'#397bc5');
  assert.equal(scout.id,worn.id);
  const p = { ...ALL_BY_ID.p074, teamSeasons:5, teamTitles:2, teamPts:3000 };
  const retired = maybeRetireJersey(run,p);
  const saved = JSON.parse(JSON.stringify(retired));
  run.team.homeKit.base = '#112233';
  run.team.abbr = 'NYC';
  run.team.uniform = 'east';
  assert.deepEqual(retiredUniform(saved,run),worn);
  assert.deepEqual(retiredUniform({num:p.num},run),homeUniform(run));
  assert.equal(maybeRetireJersey(run,p),null);
  assert.equal(dynastyScore(run),retired.score);
}
console.log('✓ 盲选分色、退役款式存取、换装后保留原款和旧档兼容');
const teams = [...CHAMPION_TEAMS, ...LEGEND_TEAMS];
const third = {team:{homeKit:{base:'#ffffff'},awayKit:{base:'#111111'},reserveKit:{
  chest:'ring-路 3<>',font:'college',base:'#005a48',shorts:'#416382',shoe:'#fed46a',sock:'not-color',
}}};
assert.equal(jerseyName({en:'Tim Hardaway Jr.'}),'HARDAWAY');
assert.equal(jerseyName({en:'Yao Ming'}),'YAO');
assert.equal(jerseyName(null),'PLAYER');
assert.ok(ALL_PLAYERS.every(p => jerseyName(p).length));
const spare = reserveUniform(third.team,palettes[0]);
assert.equal(spare.word,'RING-路 3');
assert.equal(spare.shorts,'#416382');
assert.equal(spare.shoe,'#fed46a');
assert.equal(spare.font,'college');
assert.equal(spare.sock,undefined);
for (const home of [true,false]) {
  third.team.wearReserve = true;
  const { us, them } = matchUniforms(third,palettes[0],teams[0],home);
  assert.deepEqual(us,spare);
  assert.ok(distinct(us.base,them.base));
  delete third.team.wearReserve;
  assert.equal(matchUniforms(third,palettes[0],teams[0],home).us.base,home?'#ffffff':'#111111');
}
console.log('✓ 背名、胸字、字体、配饰与备用款切换');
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
const champion = y => CHAMPION_TEAMS.find(t=>t.year===y);
const alternate = y => alternateUniform(champion(y));
const archive = id => editionKits(ALL_BY_ID[id]);
for (const p of ALL_PLAYERS) {
  const { options, number, initial, champion } = editionKits(p);
  assert.ok(options[initial] && number != null, p.id);
  assert.notEqual(options[0].kit.base,options[1].kit.base,p.id);
  if (!champion) assert.equal(options.length,2,p.id);
}
assert.equal(archive('p100').number,8);
assert.equal(archive('p100-lakers09').number,24);
assert.equal(archive('p099-heat13').number,6);
assert.equal(archive('p099-lakers20').options[0].kit.pattern,'modern');
assert.equal(archive('p074-bulls96').options[2].kit.pattern,'pinstripe');
assert.notEqual(archive('p074-veteran').options[0].kit.pattern,'stars');
assert.deepEqual(archive('p127-warriors22').options[2].kit,alternate(2022));
console.log('✓ 图鉴球衣、号码与时期切换，覆盖 ' + ALL_PLAYERS.length + ' 张卡');
assert.notEqual(sample(1972).num,sample(1987).num);
assert.equal(sample(1987).print,'shadow');
assert.equal(sample(2001).print,'border');
assert.deepEqual(sample(2001),sample(2010));
assert.equal(alternate(2001),null);
assert.equal(alternate(2010).label,'周日白');
assert.equal(sample(2020,false).panel,'#151924');
assert.equal(sample(1991,false).word,'BULLS');
assert.ok(sample(1991).length < sample(1996).length);
assert.equal(alternate(1993),null);
assert.equal(alternate(1996).pattern,'pinstripe');
assert.equal(alternate(1997).pattern,'pinstripe');
assert.equal(alternate(1998).pattern,'bullBlack');
assert.equal(sample(2012,false).word,'HEAT');
assert.equal(sample(2013,false).word,'MIAMI');
assert.equal(sample(2013).word,'HEAT');
assert.equal(sample(2017).base,'#fffaf0');
assert.notEqual(sample(2017).neck,sample(2018).neck);
assert.notEqual(sample(2018).pattern,sample(2022).pattern);
assert.equal(alternate(2018).pattern,'oak');
assert.equal(alternate(2022).pattern,'bolt');
assert.equal(sample(1965,false).word,'BOSTON');
assert.equal(sample(1966,false).word,'CELTICS');
assert.equal(sample(1968).pattern,'serif');
assert.equal(sample(1969).pattern,'clover');
assert.equal(sample(1986,false).word,'CELTICS');
assert.equal(sample(2024,false).word,'BOSTON');
assert.equal(sample(2024).shamrock,true);
assert.equal(alternate(2008).pattern,'blackTrim');
assert.equal(alternate(2024).pattern,'weave');
assert.equal(sample(1999).neck,'round');
assert.equal(sample(2003).neck,'v');
assert.deepEqual(sample(2003),sample(2007));
assert.equal(alternate(2014).pattern,'offset');
assert.equal(alternate(2007),null);
assert.equal(sample(1990,false).word,'PISTONS');
assert.equal(sample(2004,false).word,'DETROIT');
assert.ok(sample(1989).length < sample(2004).length);
assert.deepEqual(sample(1994,false),sample(1995,false));
assert.equal(sample(1994,false).word.toUpperCase(),'HOUSTON');
assert.equal(sample(1995).word.toUpperCase(),'ROCKETS');
assert.equal(sample(1967).word,'PHILA');
assert.equal(sample(1983).word,'SIXERS');
assert.equal(sample(1983).pattern,'starRing');
for (const y of [1967,1983]) assert.equal(sample(y,false).base,'#ce1538');
assert.equal(new Set(CHAMPION_TEAMS.map(t=>t.abbr)).size,19);
assert.deepEqual(sample(1970),sample(1973));
assert.equal(sample(1973,false).pattern,'knicks');
assert.equal(sample(1971).word,'Bucks');
assert.equal(sample(2021,false).word,'MILWAUKEE');
assert.equal(sample(2021).pattern,'rainbow');
assert.equal(sample(1977).word,'blazers');
assert.equal(sample(1977,false).base,'#cf2034');
assert.equal(sample(1978).pattern,'stars');
assert.equal(sample(1979).pattern,'arch');
assert.equal(sample(2011).pattern,'sweep');
assert.equal(sample(2016,false).word,'CLEVELAND');
assert.equal(sample(2019).pattern,'arrows');
assert.equal(sample(2023).word,'NUGGETS');
assert.equal(sample(2025).word,'OKLAHOMA CITY');
assert.equal(sample(2025,false).word,'THUNDER');
for (const [year,word] of [[2016,'CAVS'],[2019,'NORTH'],[2023,'MILE HIGH CITY'],[2025,'OKC']]) {
  assert.equal(alternate(year).word,word);
}
assert.equal(CHAMPION_TEAMS.filter(alternateUniform).length,20);
for (const [year,home] of [[2008,false],[2024,true],[2014,true]]) {
  const clash = matchUniforms({}, {primary:sample(year,!home).base}, champion(year),home);
  assert.deepEqual(clash.them,alternate(year));
}
for (const legend of LEGEND_TEAMS) {
  const year = Number(legend.id.slice(-2));
  const t = champion(year > 50 ? 1900 + year : 2000 + year);
  if (t?.abbr !== legend.abbr) continue;
  assert.deepEqual(historicalUniform(legend),historicalUniform(t));
  assert.deepEqual(alternateUniform(legend),alternateUniform(t));
}
console.log('✓ 19 队胸字、号码、裤长和备用球衣，覆盖 20 个备用款赛季');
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
        const {us,them,change} = matchUniforms(run,palette,team,home);
        assert.equal(us.id,uniform);
        assert.equal(us.base,palette.primary);
        assert.ok(distinct(us.base,them.base),team.id+' '+us.base+' '+them.base);
        const alt = alternateUniform(team);
        const other = historicalUniform(team,home);
        if (distinct(us.base,preferred.base)) {
          assert.deepEqual(them,preferred);
          assert.equal(change,'');
        } else if (alt && distinct(us.base,alt.base)) {
          assert.deepEqual(them,alt);
          assert.equal(change,alt.label);
        } else if (distinct(us.base,other.base)) {
          assert.deepEqual(them,other);
          assert.equal(change, home ? '主场款' : '客场款');
        } else {
          assert.equal(them.id,preferred.id);
          assert.equal(change,'高对比配色');
        }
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
assert.equal(starKit('dawn',true),false);
assert.equal(starKit('1996-主场',true),true);
assert.equal(starKit('1996-客场',true),true);
assert.equal(starKit('1996-主场',false),true);
assert.deepEqual(collectKits([{ rivalries:{ch1996:{w:1}} }],[{wins:10,losses:0}]).fresh.map(k=>k.id),['perfect','stripe','dawn']);
assert.equal(kitProgress({season:{record:{w:0,l:1}}}).dawn,false);
assert.equal(kitProgress({season:{record:{w:1,l:1}}}).dawn,true);
assert.equal(kitProgress({rivalries:{gsw17:{w:0}}}).tide,false);
assert.equal(kitProgress({season:{games:[{oppId:'ch2017',result:{win:true}}]}}).tide,true);
assert.equal(kitProgress({history:wins(1,2,3,4,4)}).pine,false);
assert.equal(kitProgress({retiredJerseys:[]}).orbit,false);
assert.deepEqual(collectKits([{rivalries:{gsw17:{w:1}},retiredJerseys:[{num:8}],career:{seasons:5}}]).fresh.map(k=>k.id),['tide','pine','orbit']);
assert.equal(collectKits([{}]).have.size,8);
assert.equal(kitArchive().has('1996-主场'),false);
assert.equal(kitArchive().has('1996-客场'),true);
storage.clear();
assert.equal(collectKits([],[],['champion']).have.has('crown'),true);
storage.clear();
globalThis.localStorage.setItem = () => { throw new Error('full'); };
assert.equal(collectKits([{champion:true}]).stored,false);
assert.equal(starKit('2025-客场',true),false);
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
console.log('✓ 八款收藏、分款星标、连冠、旧档补发、去重、切换与存储失败');
