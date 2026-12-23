import { kitIcon, sideSwitch } from './kit-controls.js';
// 建队试穿用的原创静态插画。球衣和短裤的纹样与赛场共用，缩略图只画服装。
import { kitPainter } from './court-pixel.js';
import { el } from './dom.js';

const models = {
  guard: { name:'后卫', number:'3', tones:['#c67d56','#ffbf8b','#ffdfaa','#87413a'] },
  wing: { name:'锋线', number:'23', tones:['#bf653b','#e58d54','#ffbb79','#773533'] },
  center: { name:'中锋', number:'55', tones:['#71382e','#a55637','#ea9254','#44202b'] },
};

export function kitThumbnail(kit, number, size = 222) {
  const canvas = kitPreview(kit,true,'wing',true,number,size);
  canvas.className = 'kit-thumbnail';
  return canvas;
}

export function jerseyName(p) {
  if (p?.en === 'Yao Ming') return 'YAO';
  const name = p?.en?.replace(/\s+(Jr\.?|Sr\.?|II|III|IV)$/i,'').trim();
  return name?.split(/\s+/).pop().toUpperCase() || p?.cn || 'PLAYER';
}

// 试穿只借用球员的姓名和号码，不改球队名单。
export function fittingView(host, view, roster = []) {
  let uniform;
  const samples = new Map();
  function sample(button, u) {
    samples.set(button, u);
    button.querySelector('canvas')?.remove();
    button.prepend(kitPreview(u, true, view.model));
  }
  const bar = el('div.kr-fit', { role:'group', 'aria-label':'试穿预览' });
  const bodies = el('div.kr-bodies', { role:'group', 'aria-label':'试穿体型' });
  const buttons = Object.entries(models).map(([id, model]) => {
    const button = el('button', { type:'button', text:model.name, 'aria-label':model.name + '试穿' });
    button.onclick = () => {
      view.model = id;
      view.detail = false;
      view.back = false;
      draw();
      for (const [target, kit] of samples) sample(target, kit);
    };
    bodies.append(button);
    return [id, button];
  });
  const zoomLabel = el('span', {text:'看细节'});
  const zoom = el('button.kr-zoom', { type:'button' }, [kitIcon('zoom'), zoomLabel]);
  zoom.onclick = () => { view.detail = !(view.detail || view.back); view.back = false; draw(); };
  const sides = sideSwitch(back => { view.back = back; view.detail = true; draw(); });
  bar.append(bodies, el('div.kr-views', {}, [sides.group,zoom]));
  const player = el('select.kr-player', { 'aria-label':'试穿球员' });
  for (const p of roster) player.append(el('option',{ text:'#'+p.num+' '+p.cn, value:p.id }));
  player.onchange = draw;
  function draw() {
    const { model = 'wing', detail = false } = view;
    const p = roster[player.selectedIndex];
    host.replaceChildren(kitPreview(uniform,false,model,detail,p?.num,800,view.back && jerseyName(p)));
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === model));
    zoomLabel.textContent = detail || view.back ? '看全身' : '看细节';
    sides.sync(view.back);
  }
  return { bar, player, sample, update(u) { uniform = u; draw(); } };
}

export function kitPreview(u, compact = false, model = 'wing', detail = false, number = models[model].number, size = compact ? 222 : 800, backName = '') {
  if (backName) detail = true;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  cv.setAttribute('aria-hidden', 'true');
  const g = cv.getContext('2d');
  if (!g) return cv;
  const ink = '#101628', { tones:[skin,mid,light,deep] } = models[model];
  const white = '#fff9e9', gray = '#b7cee0', shade = '#10162865', shine = '#fffbe644';
  const flat = compact || detail;
  const z = cv.width / (detail ? 39 + 23*u.length : compact ? 62 : 116);
  g.translate(cv.width / 2, flat ? 35*z : 59*z);
  g.scale(z,z);
  if (!flat && model === 'center') g.scale(1.18,1);
  if (!flat && model === 'guard') { g.translate(4,2); g.scale(.92,.96); }
  g.lineJoin = g.lineCap = 'round';

  function path(d, color, outline = null, width = 1) {
    const p = new Path2D(d);
    if (color) { g.fillStyle = color; g.fill(p); }
    if (outline) { g.strokeStyle = outline; g.lineWidth = width; g.stroke(p); }
  }
  const line = (d, c = ink, w = .65) => path(d, null, c, w);
  function dot(x,y,r,c,ry = r) {
    g.beginPath(); g.ellipse(x,y,r,ry,0,0,Math.PI*2); g.fillStyle=c; g.fill();
  }

  function legs() {
    dot(0,51,26,'#00141e88',2.2);
    for (const side of [-1,1]) {
      g.save();
      g.scale(side,1);
      path('M2 6 L14 5 16 22 Q18 27 17 32 L18 45 11 46 8 32 7 25Z',skin,ink,1.15);
      path('M8 21 L14 15 15.4 23 14 26 10 27 11 31 9 29Z',mid);
      line('M10 25 Q11 24 13 24',deep,.55);
      path('M8.6 30 L17.2 29.1 18 44 11 45Z',u.sock || white,ink,.85);
      path('M9.2 31 L11 33 13.3 43.5 11.3 43.5Z',u.sock ? shade : gray);
      line('M9.5 33 L16.9 32.2',u.trim,1.6);
      line('M10 35 L16.9 34.3',u.base,1);
      path('M10.5 42 L15 43 18.5 40.5 21.8 45 26 47 Q28 48 27.3 51 L10.2 51 Q9 47 10.5 42Z',u.shoe || white,ink,1.1);
      path('M10.4 43 L17 46 22.5 45.7 19 48 10.4 48Z',u.base,ink,.6);
      path('M11 43.3 L13.4 44 14.4 47 10.3 47Z',u.trim);
      line('M10.2 48.7 H21 L27.1 48.1 M17 44 L20 43 M18.3 45 L21 44.3',ink,.6);
      g.restore();
    }
  }

  function arms() {
    if (model === 'center') postArms();
    else if (model === 'guard') guardArms();
    else wingArms();
    path('M-4 -40 H4 L4.5 -33 10 -30 0 -24 -10 -30 -4.4 -33Z',skin,ink);
    path('M-4 -37 H4 L3 -33 -2 -30Z',deep);
  }

  function wingArms() {
    // 左臂放松，右肘外展托球。
    path('M-9 -30 Q-16 -32 -18 -25 L-20 -14 Q-22 -10 -20 0 L-19 6 -20 9 -19 13 -16 14 -14 12 -14 10 -13 10 -14 5 -14 -10 -10 -20Z',skin,ink,1.15);
    path('M-11 -29 Q-17 -30 -17.5 -22 L-19 -15 -16 -17 -14 -21Z',mid);
    path('M-18 -12 Q-21 -8 -19 1 L-17 3 -16 -12Z',mid);
    line('M-16 -25 Q-15.6 -27 -13 -27.5 M-19 -8 L-18.5 -5',light,.9);
    line('M-15 -15 L-17 -13 M-18 11 L-17 13 M-16 10 L-15.5 12',deep,.65);
    path('M-20 0 L-14 -1 -13.6 4 -19.5 5Z',white,ink,.8);
    line('M-19.6 2 L-14.2 1.2',u.trim,1.2);
    path('M10 -30 Q17 -32 19 -25 L23 -14 27 -8 23 4 14 -1 16 -11 11 -20Z',mid,ink,1.1);
    path('M12 -27 L20 -16 18 -18 20 -10 17 -7 15 -15Z',skin);
    line('M15 -28 Q17 -27 17.6 -24',light,1);
    path('M15 -17 L21 -19 25 -10 18 -5Z',u.sleeve || ink,ink,.8);
    line('M16 -15 L21.4 -16.5',white,.8);
  }

  function postArms() {
    for (const side of [-1,1]) {
      g.save(); g.scale(side,1);
      path('M9 -30 Q18 -33 20 -24 L26 -13 Q28 -10 25 -7 L16 5 12 2 18 -10 11 -19Z',skin,ink,1.15);
      path('M12 -29 Q18 -30 19 -24 L19 -22 14 -23 17 -21 22 -21 25 -14 21 -16 19 -12 17 -16Z',mid);
      path('M24 -11 Q27 -10 22 -6 L16 2 15 0 19 -9Z',mid);
      line('M15 -28 Q17.7 -27.5 18 -25 M21 -19 L23 -15 M24 -9 L21 -6',light,.87);
      line('M18 -11 L20 -14 M21 -11 L24 -12',deep,.78);
      if (u.sleeve && side===1) path('M18 -10 L26 -12 25 -7 16 5 12 2Z',u.sleeve,ink,.8);
      path('M14 -3 L19 1 16 5 12 2Z',white,ink,.8);
      line('M14 -1 L17.5 2',u.trim,1.1);
      g.restore();
    }
  }

  function guardArms() {
    path('M-9 -30 Q-16 -32 -19 -23 L-23 -12 Q-28 -8 -30 2 L-24 4 -16 -9 -11 -19Z',mid,ink,1.1);
    path('M-14 -22 L-20 -11 -25 -7 -25 -4 -20 -9 -17 -9 -13 -17Z',skin);
    line('M-14 -28 Q-17 -27 -17.5 -24 M-25 -8 L-27 -4',light,.9);
    path('M-29 -2 L-23 0 -24.7 4 -30.5 2Z',u.base,ink,.8);
    line('M-29 0 L-24 1.7',u.trim,1.25);
    path('M10 -30 Q17 -32 19 -24 L23 -12 Q25 -9 22 -4 L20 7 15 7 16 -9 11 -18Z',mid,ink,1.15);
    path('M12 -18 L19 -21 23 -11 20 7 14 6 16 -9Z',u.sleeve || ink,ink,.85);
    path('M16 -15 L19 -18 22 -11 18 -3 19 -10Z',u.sleeve ? shine : '#384057');
    line('M14 -28 Q17 -27 17.6 -24',light,1);
    line('M13 -17 L19 -19 M14.7 3 L20 4',u.trim,1.15);
  }

  function clothes() {
    const r = 7.1*u.width, h = 23*u.length;
    const shorts = u.shorts || u.base;
    // 球裤。腰部与两条裤腿相接，裤脚留出外斜角。
    for (const side of [-1,1]) {
      g.save();
      g.scale(side,1);
      g.translate(6.2,0);
      g.rotate(-.115);
      path(`M${-r} -3 L${r} -4 ${r+1} ${h-1} ${-r} ${h+1}Z`,shorts,ink,1.25);
      path(`M${-r} 1 L${r} -2 ${r} 4 0 6 3 4 ${-r} 10Z`,shade);
      path(`M${-r} ${h} L-2 ${h-7} -3 ${h}Z`,shade);
      kitPainter.paintLeg(g,u,r,h,number,side,3);
      g.restore();
    }
    if (u.pattern === 'starRing' || u.pattern === 'stars') {
      // 只补裤腿之间的接缝，给外侧的星环留白。
      path('M-5 -4 H5 L3 2 0 7 -3 2Z',u.base);
      path('M-5 -4 H5 L3 1 0 3 -3 2Z',shade);
    } else {
      path('M-12 -4 H12 L11 2 0 7 -11 2Z',shorts);
      path('M-12 -4 H12 L11 1 0 3 6 1 -11 2Z',shade);
    }
    line('M-.9 4 L0 7.5 1.1 4.5',ink,.8);
    path('M-6 -32 Q0 -23 6 -32 L13.3 -30 Q11.3 -24 13 -19 L11.6 -9 12.5 -3 Q0 -1 -12.5 -3 L-11.6 -9 -13 -19 Q-11.3 -24 -13.3 -30Z',u.base,ink,1.35);
    path('M-12 -29 L-6 -31 -8 -27 -11 -24Z',shine);
    path('M-12 -19 L-9 -14 -9 -7 -5 -5 -11 -5Z M12 -22 L9 -12 9 -8 3 -5 9 -6 1 -3 12 -3 11 -10Z',shade);
    if (backName) path('M-6 -31 L0 -30 6 -31 6 -26 -6 -26Z',u.base);
    kitPainter.paintTop(g,u,13.4,12.2,number,1,3,backName);
  }

  function hair() {
    if (model === 'center') {
      path('M-8.4 .3 L-9 -6 Q-9 -11 -5 -11.4 L5 -11.8 Q9 -11.6 9 -8 L8.7 -2 7 -6 -5 -5.3 -6.2 .4Z',ink,ink,.8);
      path('M-8 -5 L-7.3 -9 -5 -10.3 6 -10.7 8 -8 -4 -7.7Z','#3b3b50');
      line('M-8 -3 L-5 -4.6 M-7.7 -1.6 L-5.7 -2.8',mid,.68);
      return;
    }
    if (model === 'guard') {
      path('M-7.5 1 L-9 -3 -12 -4 -10 -6 -13 -8 -8 -8 -10 -11 -4 -10 Q-9 -13 -6 -14 L1 -12 Q6 -14 9 -11 L7 -10 Q12 -10 12 -5 L9 -6 8.3 -1 6 -5 4 -2 4 -6 Q1 -3 -3 -3 L-2 -5 -6 -3 -6.3 1Z',ink,ink,.75);
      path('M-10 -7 L-5 -7 -7 -9 -2 -8 -4 -11 Q-1 -10 2 -10 L7 -11 4 -9 8 -8 Q3 -8 0 -6 L1 -8 -5 -5 -5 -6Z','#36495e');
      line('M-6 -8 L-3 -7 M-1 -9 L2 -9.5 M5 -7 L7 -7.2','#8093a6',.75);
      return;
    }
    path('M-7.7 1 L-9.1 -3 Q-12 -4 -10.4 -6.6 Q-12 -9 -8.7 -10 Q-9 -13 -5.1 -12.5 Q-3 -15 0 -13 Q3 -15 5 -12.5 Q9 -13 9 -10 Q12 -8 9.5 -6 L8.5 -1.6 6 -4 -6 -3 -6.6 1Z',ink,ink,.8);
    path('M-10 -7 Q-10 -9 -7 -9 Q-8 -12 -4 -11 Q-2 -13.5 0 -11.4 Q3 -13 4.8 -10 Q7 -11.5 8.5 -9 L6 -9 7 -7 3 -8 1 -6 0 -8 -3 -7 -3 -9 -7 -7 -7 -8Z','#384057');
    line('M-7 -10 Q-6.3 -11.5 -4 -10.8 M-2.8 -11.5 Q-1.3 -12.7 .2 -11.4 M3.2 -11 Q4 -11.2 4.8 -10.4','#626577',.75);
  }

  function head() {
    g.save(); g.translate(.3,-42.6);
    if (model === 'guard') { g.scale(-1,1); g.rotate(.09); }
    if (model === 'center') g.scale(.94,1.06);
    path('M-8 -3 Q-8 -10 0 -10 9 -10 8.7 -2 L8 4 Q7.4 8 2 9.6 L-.8 9.4 -6 6 -7 3 Q-10 4 -10 0 Q-10 -2 -8 -1Z',mid,ink,1);
    path('M-8 -3 L-4 -3 -5 3 -2 7 4.6 8 2 9.2 -.7 9 -5.8 5.8 -7 2 -9 1 -9 -1 -7 0Z',skin);
    path('M-5.8 -2.8 L8 -3.8 8 -1.7 4 -2 -2 -1.5Z',skin);
    hair();
    if (model === 'wing' || u.band) {
      path('M-9 -5.5 Q-2 -7 8.8 -6.7 L9 -3.4 Q-2 -3.7 -8.6 -2Z',u.band || white,ink,.75);
      line('M-8 -3.6 Q0 -5.1 8 -4.7',u.trim,.85);
    }
    path('M-5 -1.2 Q-4 -2.5 .4 -.5 L0 .3 -4 -1Z M3 -.5 Q6 -2.4 7.4 -1.6 L7.2 -.9 3.4 .3Z',ink);
    path('M-4 .7 Q-2 -.2 .1 1 Q-1 3 -3.8 2Z M3.8 .9 Q6 0 7 .3 L6.8 1.7 Q5 2.7 3.8 .9Z',white);
    dot(-1.7,1.3,1.05,ink,1.23); dot(5.7,1.14,.98,ink,1.18);
    dot(-1.4,.84,.3,white); dot(6,.67,.28,white);
    line('M2.1 1.3 L2.9 3.3 1.8 3.7',deep,.54);
    if (model === 'center') {
      path('M-6.9 -1 L-5 1 -3 4 -.5 5 2 4.4 5 5 7 3 8 1 8 5 6 9 2 11 -2 10 -6 7Z',ink,ink,.82);
      path('M-5 5 L0 8 5 8 2 10 -1 9Z','#35374c');
      line('M-.5 6.3 L2 5.8 4.9 6.2',mid,.7);
      line('M-4.7 -1.6 L-.4 -.3 M3.9 -.5 L7 -1.8',ink,1.25);
    } else if (model === 'guard') {
      line('M-.6 5.5 Q2 6 4.6 4.8',deep,.77);
    } else path('M-1.5 5.2 Q1.6 5.7 5 4.6 Q2.7 8 -1.5 5.2Z',white,deep,.48);
    line('M-4 3.1 L-2.5 3.3 M6 2.9 L6.6 2.6',light,.7);
    g.restore();
  }

  function hands() {
    if (model === 'center') {
      for (const side of [-1,1]) {
        g.save(); g.scale(side,1);
        path('M16 4 L14 .2 10 -1 Q9 0 11 1 L8 2 10 6 14 7Z',mid,ink,.92);
        line('M9 2.6 L12 3.4 M10 4.3 L12 5',deep,.64);
        g.restore();
      }
      return;
    }
    const low = model === 'guard';
    g.save();
    if (low) { g.translate(-30,16); g.rotate(.52); }
    else { g.translate(21,-6.5); g.rotate(-.4); }
    dot(0,0,10.4,ink); dot(0,0,9.3,'#ad3c22'); dot(0,-1.3,8,'#ef6928');
    path('M-8 -2 Q-7 -8 .6 -8.8 L-4 -6Z','#ffb64e');
    line('M-9.3 0 H9.3 M0 -9.3 V9.3 M-6 -7.2 Q2.4 0 -6 7.2 M6 -7.2 Q-2.4 0 6 7.2','#491e21',.82);
    g.restore();
    if (low) {
      path('M15 6 L20 7 20 12 18.5 15 15 14 14 12 14.5 10 13 11 13 9Z',mid,ink,.9);
      path('M15 11 L20 10 19.5 12 18 14.6 15 13.5Z',skin);
      line('M15 11 L16 10 M16 12 L16.5 14 M17.8 12.5 L18 14',deep,.6);
      path('M-30 2 L-25 3 -23 7 Q-23 9 -25 8 L-27 6 -27 10 Q-28 11 -29 9 L-30 7 -31 10 Q-32 11 -33 9 L-33 7 -35 9 Q-37 10 -36 7Z',mid,ink,.9);
      line('M-31 5 L-33 7 M-30 5 L-30 7 M-28 5 L-27 6',deep,.55);
      return;
    }
    path('M25 4 Q30 2 30 -5 L27 -1 26 -6 Q25.4 -7 24.6 -6 L24.2 -2 22 -5 Q20.6 -6 20.6 -4 L21.4 0 18.4 -2 Q16.7 -2 17.2 -.6 L20 3Z',mid,ink,.88);
    line('M21.5 0 L22.8 1.5 M24 -2 L24.6 0',deep,.54);
  }
  if (!flat) { legs(); arms(); }
  clothes();
  if (!flat) { head(); hands(); }
  return cv;
}
