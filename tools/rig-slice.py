"""把「部件表」切成 7 个可绑定部件，输出工作表 + 每个部件的包围盒。

部件表是模型一次画出来的：4 列 2 行，格子之间是白底 + 很浅的分隔线。
这里按格切开、从格子边界把连通的白底刷成透明（只刷从边界能走到的白，避免把鞋子
本身的白色也吃掉），再裁到不透明包围盒，最后记录包围盒写进 rigs JSON。
"""
from PIL import Image
import os, json, sys
from collections import deque

ROOT = r'C:\Users\zyx\Documents\deepseek-harness\default-workspace\ring-road'
SRC = os.path.join(ROOT, 'assets', 'rigs-src')
OUT = os.path.join(ROOT, 'assets', 'rigs')
ORDER = ['head', 'jersey', 'shorts', 'ua', 'fa', 'thigh', 'shin', 'shoe']
COLS, ROWS = 4, 2
INSET = 10          # 跳过格子边框和分隔线
TARGET_W = 512      # 工作表缩放后的宽度（场上只用得到 100px 上下，够用了）

def clear_bg(im):
    """抠掉背景。绿幕图直接按绿键；白底图从四条边把连通的白刷掉，再收一圈亮边。"""
    w, h = im.size
    px = im.load()
    sample = [px[x, y] for x in range(0, w, max(1, w // 24)) for y in range(0, h, max(1, h // 24))]
    green_share = sum(1 for r, g, b, a in sample if g > 90 and g - max(r, b) > 40) / len(sample)
    if green_share > 0.25:
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if g > 50 and g >= r + 14 and g >= b + 14:
                    px[x, y] = (0, 0, 0, 0)
        # 边上残留的绿味像素再收两遍，不然后面一层绿毛边
        for _ in range(2):
            cut = []
            for y in range(h):
                for x in range(w):
                    r, g, b, a = px[x, y]
                    if a == 0 or g < max(r, b):
                        continue
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                        nx, ny = x + dx, y + dy
                        if 0 <= nx < w and 0 <= ny < h and px[nx, ny][3] == 0:
                            cut.append((x, y))
                            break
            if not cut:
                break
            for x, y in cut:
                px[x, y] = (0, 0, 0, 0)
        return im

    seen = bytearray(w * h)
    q = deque()
    def white(x, y):
        r, g, b, a = px[x, y]
        return a > 0 and r > 238 and g > 238 and b > 238
    for x in range(w):
        for y in (0, h - 1):
            if white(x, y) and not seen[y * w + x]:
                seen[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if white(x, y) and not seen[y * w + x]:
                seen[y * w + x] = 1
                q.append((x, y))
    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx] and white(nx, ny):
                seen[ny * w + nx] = 1
                q.append((nx, ny))
    # 收缩一圈：挨着透明的亮点（抗锯齿留下的浅色边）也一起刷掉
    cut = []
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if min(r, g, b) < 196 or max(r, g, b) - min(r, g, b) > 26:
                continue
            near = False
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and px[nx, ny][3] == 0:
                    near = True
                    break
            if near:
                cut.append((x, y))
    for x, y in cut:
        px[x, y] = (0, 0, 0, 0)
    return im

def run(pid):
    src = os.path.join(SRC, pid + '.png')
    im = Image.open(src).convert('RGBA')
    W, H = im.size
    cw, ch = W / COLS, H / ROWS
    parts = {}
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for i, name in enumerate(ORDER):
        c, r = i % COLS, i // COLS
        box = (int(c * cw) + INSET, int(r * ch) + INSET, int((c + 1) * cw) - INSET, int((r + 1) * ch) - INSET)
        cell = clear_bg(im.crop(box))
        bb = cell.getbbox()
        if not bb:
            print('  !! empty cell', name)
            continue
        parts[name] = {'box': [box[0] + bb[0], box[1] + bb[1], bb[2] - bb[0], bb[3] - bb[1]]}
        out.paste(cell.crop(bb), (box[0] + bb[0], box[1] + bb[1]))
    # 再整体缩一次，省内存也够用
    k = TARGET_W / out.width
    out = out.resize((TARGET_W, int(out.height * k)), Image.NEAREST)
    for name, p in parts.items():
        p['box'] = [round(v * k) for v in p['box']]
    os.makedirs(OUT, exist_ok=True)
    out.save(os.path.join(OUT, pid + '.png'), optimize=True)
    print(pid, out.size, {n: p['box'] for n, p in parts.items()})
    return parts

if __name__ == '__main__':
    pids = [a for a in sys.argv[1:] if not a.startswith('--')]
    data = {}
    jf = os.path.join(OUT, 'rigs.json')
    if os.path.exists(jf):
        data = json.load(open(jf, encoding='utf-8'))
    for pid in pids:
        data[pid] = {'sheet': pid + '.png', 'parts': run(pid)}
    json.dump(data, open(jf, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('ok')
