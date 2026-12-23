// 转播名牌只拆本游戏的时期后缀；不根据号码、头像、球队猜名字。
import assert from 'node:assert/strict';
import { ALL_PLAYERS, playerName } from '../js/data/player-editions.js';
import { courtNameParts } from '../js/ui/court-names.js';

for (const p of ALL_PLAYERS) {
  const title=playerName(p), parts=courtNameParts(title);
  assert.equal(parts.name,p.cn,p.id);
  for (const label of [parts.full, parts.short]) assert.ok(parts.name.includes(label.replace(/…$/,'')),title+' / '+label);
}
for (const [cn,full,short] of [
  ['里克·巴里（新秀·推演）','里克·巴里','巴里'],['里克·巴里（暮年·推演）','里克·巴里','巴里'],
  ['科比·布莱恩特（湖人 09）','科比·布莱恩特','布莱恩特'],['姚明','姚明','姚明'],
  ['Gary Payton（湖人 09）','Payton','Payton'],['卡里姆·阿卜杜勒-贾巴尔（新秀·推演）','贾巴尔','贾巴尔'],
  ['挑战球员 5','挑战球员 5','挑战球员5'],['角色球员 3','角色球员 3','角色球员3'],
]) { const p=courtNameParts(cn);assert.deepEqual([p.full,p.short],[full,short]); }
assert.equal(courtNameParts('无名球员（队内昵称）').name,'无名球员（队内昵称）');
assert.equal(courtNameParts('').name,'');
console.log('✓ '+ALL_PLAYERS.length+' 张卡，实名/估算时期/角色和挑战席均保留所属身份；无照片和存档改写');
