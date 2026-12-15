"""整身像素立绘 → 骨架部件（rigid skinning，10 块）。

一名球员一张站立全身立绘，切成 头 / 躯干 / 左大腿 / 右大腿 / 左小腿连鞋 / 右小腿连鞋 /
左右上臂 / 左右前臂。每块只做刚体变换：沿骨头缩放到骨头长度、横向统一比例，
块与块共享关节端点并留 12px 重叠，接缝看不出来。球鞋跟小腿绑成一块，
所以脚永远不会飞出去、也不会被压扁。

每名球员的关节高度在 SKEL 里标（像素坐标，看着 keyed 图量，比自动识别稳）。

用法：python tools/rig-cut2.py p074 [--debug]
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets', 'rigs-src')
OUT = os.path.join(ROOT, 'assets', 'rigs')

UNIT_H = 105.5          # 脚底→头发顶（骨骼单位），和前端 U 对齐

# top/bot = 立绘最上/最下；chin = 下巴；collar = 球衣领口；hip = 髋；
# knee / ankle = 膝 / 踝（踝只用来定小腿骨头的下端，鞋子跟着小腿走）
SKEL = {
    'p074': dict(top=84, bot=845, chin=236, collar=256, hip=505,
                 knee=676, ankle=790, armElbow=300),
}

# 同一套画风、同一个站姿，各关节占全身高度的比例是固定的（p074 实测值）。
# 新球员没手标关节就按这套比例从轮廓推出，省得每来一个人都要量一遍。
FRAC = dict(chin=0.200, collar=0.226, hip=0.553, knee=0.778, ankle=0.928)


def skel_for(pid, alpha):
    ys, _ = np.nonzero(alpha)
    top, bot = int(ys.min()), int(ys.max()) + 1
    k = dict(top=top, bot=bot)
    for name, f in FRAC.items():
        k[name] = int(round(top + (bot - top) * f))
    k['armElbow'] = int(round(top + (bot - top) * 0.415))
    base = SKEL.get(pid)
    if base:
        k.update({kk: vv for kk, vv in base.items()})
    return k


def key_bg(im):
    a = np.array(im.convert('RGBA'))
    # 背景是纯白 255；球袜/鞋底/球衣白边的白都带一点色（249 以下），
    # 所以阈值卡到 252 就能只吃背景，不会把白袜子白鞋帮一起啃掉。
    rgb = a[:, :, :3].astype(np.int16)
    near = (rgb[:, :, 0] >= 252) & (rgb[:, :, 1] >= 252) & (rgb[:, :, 2] >= 252)
    ink = Image.fromarray(((~near) * 255).astype(np.uint8), 'L')
    solid = np.array(ink.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))) > 128
    h, w = solid.shape
    bg = np.zeros((h, w), dtype=bool)
    stack = []
    for x in range(w):
        for y in (0, h - 1):
            if not solid[y, x]:
                stack.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if not solid[y, x]:
                stack.append((y, x))
    while stack:
        y, x = stack.pop()
        if bg[y, x] or solid[y, x]:
            continue
        bg[y, x] = True
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and not solid[yy, xx] and not bg[yy, xx]:
                stack.append((yy, xx))
    a[:, :, 3] = np.where(~bg, 255, 0)
    # 参考图的画风自带一圈白色贴纸边（描边外那圈白）。游戏里这圈白会变成
    # 块与块之间的白线，所以从边缘一层层啃掉，啃到深色描边就停。
    al = a[:, :, 3] > 128
    rgb = a[:, :, :3].astype(np.int16)
    for _ in range(6):
        er = np.array(Image.fromarray((al * 255).astype(np.uint8), 'L').filter(ImageFilter.MinFilter(3))) > 128
        border = al & ~er
        white = rgb.min(axis=2) > 226
        kill = border & white
        if kill.sum() < 8:
            break
        al &= ~kill
    a[:, :, 3] = np.where(al, 255, 0)
    # 收一圈去掉残余抗锯齿，再把边缘像素的颜色换成里面一层的颜色
    al2 = Image.fromarray(a[:, :, 3], 'L').filter(ImageFilter.MinFilter(3))
    a[:, :, 3] = np.array(al2)
    return Image.fromarray(defringe(a), 'RGBA')


def darken_thin_whites(a, maxarea=320, thr=198):
    """把「小面积的近白连通块」染成描边色：这些就是画风里的内部贴纸白边。"""
    rgb = a[:, :, :3]
    al = a[:, :, 3] > 128
    white = (rgb.min(axis=2) > thr) & al
    h, w = white.shape
    seen = np.zeros((h, w), dtype=bool)
    ink = np.array([26, 23, 30], dtype=np.uint8)
    for y0 in range(h):
        for x0 in range(w):
            if not white[y0, x0] or seen[y0, x0]:
                continue
            comp = []
            stack = [(y0, x0)]
            seen[y0, x0] = True
            while stack:
                y, x = stack.pop()
                comp.append((y, x))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and white[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
            if len(comp) < maxarea:
                ys = [c[0] for c in comp]
                xs = [c[1] for c in comp]
                rgb[ys, xs] = ink


def defringe(a):
    """贴着透明边缘的那一圈像素常常是抗锯齿剩的白，用里面一层的颜色把它顶掉，
    这样块与块叠在一起时，接缝露出来的是身体色，不是白线。"""
    al = a[:, :, 3] > 128
    core = np.array(Image.fromarray((al * 255).astype(np.uint8), 'L').filter(ImageFilter.MinFilter(3))) > 128
    rgb = a[:, :, :3].astype(np.float32)
    for _ in range(3):
        border = al & ~core
        if not border.any():
            break
        acc = np.zeros_like(rgb)
        cnt = np.zeros(al.shape, np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                acc += np.roll(np.roll(rgb, dy, axis=0), dx, axis=1) * np.roll(np.roll(core, dy, 0), dx, 1)[..., None]
                cnt += np.roll(np.roll(core, dy, axis=0), dx, axis=1)
        ok = border & (cnt > 0)
        rgb[ok] = acc[ok] / cnt[ok][..., None]
        core = core | ok
    a[:, :, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    return a


def classes(a):
    r = a[:, :, 0].astype(np.int16); g = a[:, :, 1].astype(np.int16); b = a[:, :, 2].astype(np.int16)
    red = (r > 115) & (r - g > 62) & (r - b > 70) & (g < 110) & (b < 110)
    skin = (r > 90) & (r - b > 36) & (r - g > 12) & (g > 46) & (~red)
    return red, skin


def spans(row, minlen=3):
    xs = np.nonzero(row)[0]
    if len(xs) == 0:
        return []
    out, s = [], xs[0]
    for i in range(1, len(xs)):
        if xs[i] != xs[i - 1] + 1:
            out.append((int(s), int(xs[i - 1])))
            s = xs[i]
    out.append((int(s), int(xs[-1])))
    return [sp for sp in out if sp[1] - sp[0] >= minlen]


def dilate(m, k=2):
    im = Image.fromarray((m * 255).astype(np.uint8), 'L')
    return np.array(im.filter(ImageFilter.MaxFilter(2 * k + 1))) > 128


def min_span_with(row_mask, x):
    for s, e in spans(row_mask, 3):
        if s <= x <= e:
            return (s, e)
    return None


def analyse(a, k):
    alpha = a[:, :, 3] > 128
    red, skin = classes(a)
    h, w = alpha.shape
    cx = int((k.get('cx') or 0))
    if not cx:
        xs = np.nonzero(alpha[k['hip'] - 40:k['hip'] + 40].any(axis=0))[0]
        cx = int((xs.min() + xs.max()) / 2)

    # 腿的轴线：下摆以下每行的像素中心（左右分开）
    legs = {}
    for side, lo, hi in (('L', 0, cx), ('R', cx, w)):
        prof = []
        for y in range(k['hip'], min(h, k['bot'] + 1)):
            row = alpha[y, lo:hi]
            sp = spans(row, 4)
            if not sp:
                continue
            s = (sp[0][0] + sp[0][1]) / 2 if side == 'L' else (sp[-1][0] + sp[-1][1]) / 2
            prof.append((y, lo + s))
        legs[side] = {y: x for y, x in prof}

    def legx(side, y):
        p = legs[side]
        ys = [yy for yy in p if abs(yy - y) <= 14]
        if ys:
            return int(np.median([p[yy] for yy in ys]))
        return int(np.median(list(p.values()))) if p else cx

    # 手臂：肩~髋之间、中线两侧的连续皮肤段（最外那一条就是胳膊，服装颜色怎么变都不影响）
    arms = {}
    for side, lo, hi in (('L', 0, cx), ('R', cx, w)):
        rows, strip = [], {}
        for y in range(k['collar'] - 6, min(h, k['hip'] + 46)):
            sk = skin[y, lo:hi]
            sp = spans(sk, 5)
            if not sp:
                continue
            s, e = sp[0] if side == 'L' else sp[-1]
            rows.append((y, lo + (s + e) / 2))
            strip[y] = (lo + s, lo + e)
        if not rows:
            rows = [(k['collar'], cx), (k['hip'], cx)]
            strip = {k['collar']: (cx - 12, cx - 4), k['hip']: (cx - 12, cx - 4)}
        top = rows[0][0]
        bot_ = rows[-1][0]
        prof = {y: x for y, x in rows}

        # 手臂轴线：行中值噪声很大（会扫到脖子、球、另一只手），所以做两轮剔除离群点的直线拟合
        ys = np.array([r[0] for r in rows], dtype=float)
        xs = np.array([r[1] for r in rows], dtype=float)
        m, c = 0.0, float(np.median(xs))
        for _ in range(2):
            if len(ys) >= 4:
                m, c = np.polyfit(ys, xs, 1)
                res = np.abs(xs - (m * ys + c))
                keep = res <= max(14.0, np.percentile(res, 70))
                if keep.sum() >= 4:
                    ys, xs = ys[keep], xs[keep]

        arms[side] = dict(top=top, wrist=bot_, elbow=int((top + bot_) / 2),
                          x=int(round(m * (top + bot_) / 2 + c)), prof=prof, strip=strip,
                          fit=(float(m), float(c)))

    return dict(alpha=alpha, red=red, skin=skin, cx=cx, legs=legx, arms=arms, k=k, a=a)


def cloth_extent(a, cx, y0, y1):
    """每行球衣/球裤的左右边界。用「很红」的颜色定：皮肤的红跟球衣的红差一个数量级，
    所以 min/max 很稳，再把结果沿 y 做中值平滑，边界不起锯齿。"""
    r = a[:, :, 0].astype(np.int16); g = a[:, :, 1].astype(np.int16)
    red = (r > 110) & (r - g > 110) & (g < 95)
    h, w = red.shape
    L = np.full(h, cx - 1); R = np.full(h, cx + 1)
    ok = np.zeros(h, dtype=bool)
    for y in range(max(0, y0), min(h, y1)):
        xs = np.nonzero(red[y, max(0, cx - 110):min(w, cx + 110)])[0]
        if len(xs) >= 2:
            L[y] = max(0, cx - 110) + int(xs.min())
            R[y] = max(0, cx - 110) + int(xs.max())
            ok[y] = True
    # 平滑：窗口开得很大（±45 行），肩膀那几行太窄的时候沿用胸口的宽度，
    # 手臂内边界才不会在肩头突然往里拐、把球衣吃进手臂里。
    Ls, Rs = L.copy(), R.copy()
    for y in range(max(0, y0), min(h, y1)):
        win = [yy for yy in range(y - 45, y + 46) if 0 <= yy < h and ok[yy]]
        if win:
            Ls[y] = int(np.median([L[yy] for yy in win]))
            Rs[y] = int(np.median([R[yy] for yy in win]))
    return Ls, Rs


def cloth_mask(a, cx, k):
    """球衣/球裤的颜色：从胸口正中取一小块当样本，颜色接近的都算布料。
    服装换什么颜色都能自适应，不用写死「很红」。"""
    y0 = int(k['collar'] + (k['hip'] - k['collar']) * 0.25)
    y1 = int(k['collar'] + (k['hip'] - k['collar']) * 0.55)
    patch = a[max(0, y0):y1, max(0, cx - 9):cx + 9]
    p = patch[patch[:, :, 3] > 200][:, :3].astype(np.int16)
    if not len(p):
        return np.zeros(a.shape[:2], dtype=bool)
    med = np.median(p, axis=0)
    d = np.abs(a[:, :, :3].astype(np.int16) - med[None, None, :])
    return (d.max(axis=2) < 46) & (a[:, :, 3] > 8)


def build_masks(A):
    alpha, skin = A['alpha'], A['skin']
    k = A['k']; cx = A['cx']
    h, w = alpha.shape
    ow = 12
    ow_arm = 22          # 肘/膝要重叠得多一点：弯起来的时候才不会裂出个三角口子
    yy = np.arange(h)[:, None]

    # 手臂：逐行取「最外那条皮肤段」再往外放宽 6px 兜住描边，内边界就停在皮肤边上。
    # 不能按对称的「管」切 —— 对称管会啃掉球衣侧面那条黑边，贴到手臂上就成了一根黑棍。
    armM = {'L': np.zeros((h, w), dtype=bool), 'R': np.zeros((h, w), dtype=bool)}
    cols = np.arange(w)[None, :].astype(np.int32)
    for side in ('L', 'R'):
        ar = A['arms'][side]
        mm, cc = ar['fit']
        ys = sorted(ar['strip'])
        good = [(y, ar['strip'][y]) for y in ys
                if (ar['strip'][y][1] - ar['strip'][y][0]) >= 7
                and abs(sum(ar['strip'][y]) / 2 - (mm * y + cc)) <= 26]
        band = np.zeros((h, w), dtype=bool)
        if good:
            gy = np.array([y for y, _ in good], dtype=float)
            gs = np.array([s for _, (s, e) in good], dtype=float)
            ge = np.array([e for _, (s, e) in good], dtype=float)
            # 护腕/黑色护臂那几行没有皮肤，按上下行插值补回来，不然胳膊上会缺一道口子
            for y in range(int(gy.min()), int(gy.max()) + 1):
                s = np.interp(y, gy, gs)
                e = np.interp(y, gy, ge)
                band[y, max(0, int(s) - 6):min(w, int(e) + 7)] = True
        m = band & alpha
        m &= (cols < cx) if side == 'L' else (cols >= cx)
        armM[side] = m & (yy >= ar['top'] - 12) & (yy <= ar['wrist'] + 20)
    armAll = armM['L'] | armM['R']

    # 三角肌/腋下这一圈归躯干所有：手臂抬起时这块不跟着转，肩窝永远有肉，不会裂开露出地板
    CAPH = 46
    capM = ((armM['L'] & (yy < A['arms']['L']['top'] + CAPH)) |
            (armM['R'] & (yy < A['arms']['R']['top'] + CAPH)))

    M = {}
    M['head'] = alpha & (yy < k['chin'] + 4)

    rowmask = np.zeros((h, w), dtype=bool)
    rowmask[max(0, k['collar'] - 8):min(h, k['hip'] + ow), :] = True
    M['torso'] = alpha & rowmask & (~armAll | capM)

    for side, lo, hi in (('L', 0, cx), ('R', cx, w)):
        m = np.zeros((h, w), dtype=bool)
        m[k['hip'] - ow:min(h, k['knee'] + ow_arm), lo:hi] = True
        M['thigh' + side] = m & alpha & ~armAll

    for side, lo, hi in (('L', 0, cx), ('R', cx, w)):
        m = np.zeros((h, w), dtype=bool)
        m[k['knee'] - ow_arm:, lo:hi] = True
        M['shin' + side] = m & alpha & ~armAll

    for side in ('L', 'R'):
        s = A['arms'][side]['top'] - 10
        M['ua' + side] = armM[side] & (yy >= s) & (yy < A['arms'][side]['elbow'] + ow_arm)
        M['fa' + side] = armM[side] & (yy >= A['arms'][side]['elbow'] - ow_arm)
    return M


CAPH = 46   # 肩头这一圈归躯干

PARTS = ['head', 'torso', 'thighL', 'thighR', 'shinL', 'shinR', 'uaL', 'uaR', 'faL', 'faR']


def armx(ar, y):
    """手臂在这一行的轴线 x：按拟合出来的手臂直线取，斜着垂下来的胳膊骨头才不会歪"""
    m, c = ar['fit']
    return int(round(m * y + c))


def bones_for(A):
    k = A['k']; cx = A['cx']
    b = {
        'head': dict(bone='head', a=(cx, k['chin'] + 8), z=(cx, k['top'] + 4)),
        'torso': dict(bone='torso', a=(cx, k['collar']), z=(cx, k['hip'] + 6)),
    }
    for side in ('L', 'R'):
        ar = A['arms'][side]
        y0 = ar['top'] + 10
        b['ua' + side] = dict(bone='ua' + side, a=(armx(ar, y0), y0),
                              z=(armx(ar, ar['elbow']), ar['elbow']))
        b['fa' + side] = dict(bone='fa' + side, a=(armx(ar, ar['elbow']), ar['elbow']),
                              z=(armx(ar, ar['wrist'] - 4), ar['wrist'] - 4))
    _unused = None
    for side in ('L', 'R'):
        hx = A['legs'](side, k['hip'])
        kx = A['legs'](side, k['knee'])
        # 小腿这块自带球鞋，骨头下端取到「鞋底」而不是踝：鞋底对地面，人才不会陷进地板
        b['thigh' + side] = dict(bone='thigh' + side, a=(hx, k['hip']), z=(kx, k['knee']))
        b['shin' + side] = dict(bone='shin' + side, a=(kx, k['knee']), z=(A['legs'](side, k['bot']), k['bot']))
    return b


def cut(pid, debug=False):
    im = key_bg(Image.open(os.path.join(SRC, f'{pid}.png')))
    im.save(os.path.join(SRC, f'{pid}-keyed.png'))
    a = np.array(im)
    k = skel_for(pid, a[:, :, 3] > 8)
    A = analyse(a, k)
    M = build_masks(A)
    bones = bones_for(A)

    parts, tiles = {}, []
    for key in PARTS:
        mask = M[key]
        if mask.sum() < 20:
            print('!! 空块', key)
            continue
        ys, xs = np.nonzero(mask)
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        sub = a[y0:y1, x0:x1].copy()
        sub[:, :, 3] = np.where(mask[y0:y1, x0:x1], sub[:, :, 3], 0)
        bd = bones[key]
        (ax, ay), (bx, by) = bd['a'], bd['z']
        parts[key] = dict(bone=bd['bone'], a=[ax - x0, ay - y0], b=[bx - x0, by - y0], box=None)
        tiles.append((key, Image.fromarray(sub, 'RGBA')))

    pad = 8
    W = sum(t.size[0] for _, t in tiles) + pad * (len(tiles) + 1)
    H = max(t.size[1] for _, t in tiles) + pad * 2
    sheet = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    x = pad
    for key, t in tiles:
        sheet.paste(t, (x, pad))
        parts[key]['box'] = [x, pad, t.size[0], t.size[1]]
        x += t.size[0] + pad

    os.makedirs(OUT, exist_ok=True)
    sheet.save(os.path.join(OUT, f'{pid}.png'))
    unit = round((k['bot'] - k['top']) / UNIT_H, 3)
    print(f'{pid}: 部件表 {sheet.size} {len(parts)} 块 unit={unit}')
    print('  手臂', A['arms'])
    print('  腿轴', {s: {y: A['legs'](s, y) for y in (k['hip'], k['knee'], k['ankle'], k['bot'])} for s in ('L', 'R')})

    if debug:
        rng = np.random.default_rng(11)
        cols = rng.integers(60, 255, size=(len(PARTS) + 1, 3))
        dbg = np.zeros((a.shape[0], a.shape[1], 3), dtype=np.uint8)
        dbg[:] = 255
        for i, key in enumerate(PARTS):
            dbg[M[key]] = cols[i]
        Image.fromarray(dbg).save(os.path.join(ROOT, 'tmp-cut-debug.png'))

    return parts, unit


def main():
    pid = sys.argv[1]
    parts, unit = cut(pid, '--debug' in sys.argv)
    jf = os.path.join(OUT, 'rigs.json')
    data = {}
    if os.path.exists(jf):
        try:
            data = json.load(open(jf, encoding='utf-8'))
        except Exception:
            data = {}
    data[pid] = {'parts': parts, 'unit': unit}
    json.dump(data, open(jf, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('写回', jf)


if __name__ == '__main__':
    main()
