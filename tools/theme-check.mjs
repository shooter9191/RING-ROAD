import assert from 'node:assert/strict';
import { PALETTES } from '../js/data/league.js';
import { applyTeamTheme, applyGoldTheme } from '../js/ui/theme.js';
import { SYSTEMS } from '../js/data/systems.js';
import { formation } from '../js/ui/formation.js';

const vars = {};
const root = { dataset: {}, style: { setProperty: (key, value) => { vars[key] = value; } } };
globalThis.document = { documentElement: root, createElement: () => ({ setAttribute() {} }) };

for (const palette of PALETTES) {
  applyTeamTheme({ team: { palette } });
  assert.equal(root.dataset.teamTheme, 'team');
  for (const key of ['--amber', '--amber2']) assert.match(vars[key], /^#[a-f0-9]{6}$/i);
  assert.notEqual(vars['--amber'], vars['--amber2']);
  assert.ok(!Object.values(vars).some(v => v.includes('NaN')));
}
applyGoldTheme();
assert.equal(root.dataset.teamTheme, 'gold');
assert.equal(vars['--amber'], '#f2b23c');
for (const sys of SYSTEMS) {
  const svg = formation(sys).innerHTML;
  assert.equal(svg.match(/<text /g).length, 5);
  assert.equal(svg.match(/class="sp-star"/g).length, sys.core.length);
}
console.log(`  ✓ ${PALETTES.length} 套球队配色、首页恢复品牌色、${SYSTEMS.length} 套战术阵型`);
