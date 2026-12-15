"""把 rigs.json 汇总成前端直接 import 的 JS 模块（原生 ESM）。

每名球员：{ unit: 立绘 1 骨骼单位多少像素, parts: { 名字: {box,a,b} } }
box = [x,y,w,h] 部件在部件表里的位置；a / b = 这块部件自己的骨头两端（部件表坐标）。
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
jf = os.path.join(ROOT, 'assets', 'rigs', 'rigs.json')
data = json.load(open(jf, encoding='utf-8'))

lines = []
lines.append('/**')
lines.append(' * 立绘骨架：一名球员一张整身立绘，切成 10 块（头 / 躯干 / 左右大腿 / 左右小腿连鞋 /')
lines.append(' * 左右上臂 / 左右前臂）。运行时每块沿自己的骨头缩放到骨头长度、横向保持像素比例，')
lines.append(' * 块间共享关节端点，所以接得上、不变形；动作和原来的骨骼小人用同一套 jointsOf()。')
lines.append(' *')
lines.append(' * unit = 立绘里 1 个骨骼单位等于多少像素；box = [x,y,w,h]；a / b = 这块部件的骨头两端。')
lines.append(' * 新增球员：tools/rig-cut2.py <id>（先在 SKEL 里标关节高度）→ tools/rig-js.py。')
lines.append(' */')
lines.append('')
lines.append("export const RIG_ATLAS = 'assets/rigs';")
lines.append('')
lines.append('export const PLAYER_RIG = {')
for pid, d in data.items():
    lines.append(f"  {pid}: {{")
    lines.append(f"    unit: {d.get('unit', 7.2)},")
    lines.append('    parts: {')
    for name, p in d['parts'].items():
        bx = p['box']
        lines.append(
            f"      {name}: {{ box: [{bx[0]}, {bx[1]}, {bx[2]}, {bx[3]}],"
            f" a: [{p['a'][0]}, {p['a'][1]}], b: [{p['b'][0]}, {p['b'][1]}] }},"
        )
    lines.append('    },')
    lines.append('  },')
lines.append('};')
lines.append('')
lines.append('const cache = new Map();')
lines.append('')
lines.append('/** 取一名球员的立绘；没登记或还没加载完就返回 null，交给矢量小人兜底 */')
lines.append('export function rigImage(id) {')
lines.append("  if (!PLAYER_RIG[id] || typeof Image === 'undefined') return null;")
lines.append('  let img = cache.get(id);')
lines.append('  if (!img) {')
lines.append('    img = new Image();')
lines.append('    img.src = `${RIG_ATLAS}/${id}.png`;')
lines.append('    cache.set(id, img);')
lines.append('  }')
lines.append('  return img.complete && img.naturalWidth > 0 ? img : null;')
lines.append('}')
lines.append('')
lines.append('/** 开赛前热一遍，免得第一次上场闪白 */')
lines.append('export function preloadRigs() {')
lines.append("  if (typeof Image === 'undefined') return;")
lines.append('  for (const id of Object.keys(PLAYER_RIG)) rigImage(id);')
lines.append('}')
lines.append('')

out = os.path.join(ROOT, 'js', 'data', 'player-rig.js')
open(out, 'w', encoding='utf-8', newline='\n').write('\n'.join(lines))
print(out, len('\n'.join(lines)), 'chars')
