import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {enterOfficialSummer,officialHealth} from '../js/sim/official-activation.js';import {usesOfficialTrade} from '../js/sim/official-trade.js';
import {usesOfficialCourt} from '../js/sim/official-court.js';import {allowsOnlineForFormat} from '../js/sim/season-format.js';
import {runOffseason} from '../js/dynasty.js';
const src=JSON.parse(readFileSync(process.env.FIXTURE_DIR+'/result15.json'));assert.equal(officialHealth(src),null);
const cases=[
 r=>r.league.contractLedger.year=1,r=>delete r.league.officialCourtSeasons[15],
 r=>r.league.officialCourtSeasons[15].rounds.pop(),
 r=>{delete r.officialDynasty;delete r.league.officialActivation;},
 r=>{delete r.officialDynasty;delete r.league.officialActivation;delete r.rosterLedgerEnrollment;},
 r=>delete r.league.officialCourtSeasons[15].fixtures.r5,
 r=>r.season.games[3].result={us:1,them:1},r=>r.league.officialSummers[15].endSequence=null
,
 r=>r.league.officialSummers[15].before=[],
 r=>r.league.officialSummers[15].after[0].players=[],
 r=>r.league.officialSummers[15].before[0].players[0].salary10++,
 r=>r.league.officialSummers[15].after[0].strength++,
 ...(src.champion?[
 r=>delete r.bracket,r=>{for(const k of Object.keys(r.league.officialCourtSeasons[15].fixtures))if(k.startsWith('p'))delete r.league.officialCourtSeasons[15].fixtures[k];},
 r=>delete r.league.officialCourtSeasons[15].fixtures.p2g1,r=>r.bracket.champion='other',
 r=>r.champion=false]:[])
];
for(const corrupt of cases){
 const d=structuredClone(src);corrupt(d);const unchanged=JSON.stringify(d);assert.ok(officialHealth(d));assert.equal(usesOfficialTrade(d),true);assert.equal(usesOfficialCourt(d),true);
 assert.equal(allowsOnlineForFormat(d),false);assert.equal(enterOfficialSummer(d).ok,false);assert.equal(runOffseason(d),null);assert.equal(JSON.stringify(d),unchanged);
}console.log(`✓ ${cases.length} damaged genuine S15 saves fail closed; no reclassification, ranking or terminal writes`);
