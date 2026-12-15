"""把 rigs.json 汇总成前端直接 import 的 JS 模块（原生 ESM，不用 JSON import 断言）。"""
import json, os

ROOT = r'C:\Users\zyx\Documents\deepseek-harness\default-workspace\ring-road'
jf = os.path.join(ROOT, 'assets', 'rigs', 'rigs.json')
data = json.load(open(jf, encoding='utf-8'))

lines = []
lines.append('/**')
lines.append(' * 立绘骨架：每位球员一张「部件表」，按骨骼切成 7 块（头 / 躯干 / 上臂 / 前臂连手 /')
lines.append(' * 大腿 / 小腿连袜 / 球鞋），运行时跟着 jointsOf() 解出来的关节摆，动作和原来的骨骼小人')
lines.append(' * 完全同一套，所以跑、跳、投篮、扣篮的过渡都是连续的。')
lines.append(' *')
lines.append(' * box = [x, y, w, h]：部件在部件表里的位置。新增球员：tools/rig-slice.py <id> 跑一下，')
lines.append(' * 再把生成的这一段补进来。')
lines.append(' */')
lines.append("export const RIG_ATLAS = 'assets/rigs';")
lines.append('export const PLAYER_RIG = {')
for pid, d in data.items():
    lines.append(f"  {pid}: {{")
    for name, p in d['parts'].items():
        b = p['box']
        lines.append(f"    {name}: [{b[0]}, {b[1]}, {b[2]}, {b[3]}],")
    lines.append('  },')
lines.append('};')
lines.append('')
lines.append('const cache = new Map();')
lines.append('')
lines.append('/** 取一名球员的部件表；没登记或还没加载完就返回 null，交给矢量小人兜底 */')
lines.append('export function rigImage(id) {')
lines.append('  if (!PLAYER_RIG[id] || typeof Image === \'undefined\') return null;')
lines.append('  let img = cache.get(id);')
lines.append('  if (!img) {')
lines.append("    img = new Image();")
lines.append('    img.src = `${RIG_ATLAS}/${id}.png`;')
lines.append('    cache.set(id, img);')
lines.append('  }')
lines.append('  return img.complete && img.naturalWidth > 0 ? img : null;')
lines.append('}')
lines.append('')
lines.append('/** 开赛前热一遍，免得第一次上场闪白 */')
lines.append('export function preloadRigs() {')
lines.append('  if (typeof Image === \'undefined\') return;')
lines.append('  for (const id of Object.keys(PLAYER_RIG)) rigImage(id);')
lines.append('}')
lines.append('')

out = os.path.join(ROOT, 'js', 'data', 'player-rig.js')
open(out, 'w', encoding='utf-8', newline='\n').write('\n'.join(lines))
print(out, len('\n'.join(lines)), 'chars')
