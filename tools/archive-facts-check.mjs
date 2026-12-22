// B17–19：只依据仓库既有赛季表；不把游戏球队、能力或档案缺失当作历史证据。
import assert from 'node:assert/strict';
import { ALL_PLAYERS, ALL_BY_ID, archiveEra, archiveProse, editionStatLine } from '../js/data/player-editions.js';
import { EDITION_HISTORY } from '../js/data/edition-history.js';
const counts={cards:0,recorded:0,unknown:0,estimatedWithRecords:0,multi:0,classic:0};
const decade=y=>Math.floor(Number(y)/10)*10+'s';
for (const p of ALL_PLAYERS) {
  counts.cards++;
  const row=EDITION_HISTORY[p.id], story=archiveProse(p), era=archiveEra(p);
  if(row){
    counts.recorded++; assert.equal(era,decade(row[1].slice(0,4)),p.id);
    if(p.edition.estimated){
      counts.estimatedWithRecords++;
      for(const fact of [row[1],row[2],...row[4]])assert.ok(story.bio.includes(fact),p.id+': '+fact);
      assert.ok(story.bio.includes('推演值'));assert.equal(story.highlights.length,0);
      if(row[4].length>1){counts.multi++;assert.ok(story.bio.includes('多队合计'),p.id);}
    }
  } else {
    counts.unknown++;assert.equal(era,'',p.id);assert.ok(story.bio.includes('未核实') && story.bio.includes('推演'),p.id);
    assert.ok(!editionStatLine(p).teams && !story.intro && !story.highlights.length);
  }
  if(p.edition?.label==='经典'){
    counts.classic++;assert.ok(p.blurb.trim());assert.equal(story.bio,p.blurb,p.id);assert.notEqual(story.intro,p.blurb,p.id);
  }
  if(p.edition.estimated){
    const saved={...p,blurb:'旧档不可信',edition:{...p.edition,intro:'旧首站',highlights:['旧末站']}};
    assert.deepEqual(archiveProse(saved),story,p.id);assert.equal(saved.blurb,'旧档不可信');
  }
}
assert.deepEqual(counts,{cards:606,recorded:532,unknown:74,estimatedWithRecords:323,multi:5,classic:196});
assert.ok(archiveProse(ALL_BY_ID['p008-veteran']).bio.includes('1979-80 · NBA · HOU'));
assert.equal(archiveEra(ALL_BY_ID['p001-rookie']),'1950s');
console.log('✓ 全卡资料核对：',counts);
