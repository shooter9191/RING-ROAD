// 复用球场画笔，坐标系分别跟随股骨和髋部。胸字单独翻转，避免反向进攻时号码镜像。
export function uniformPainter({strokePoly,fillPoly,oval,lum,DIGITS,shade}) {
  // 编织侧片在球场远景只保留色带，近看才交错排列缝线。
  function wovenPanel(g,x,y,end,u,scale) {
    strokePoly(g,[[x,y],[x,end]],3.5,u.trim);
    if (scale < 2) return;
    for (let i=0;y+i*1.8<end-1.4;i++) {
      const row=y+i*1.8, d=i%2 ? -1 : 1;
      strokePoly(g,[[x-d*1.25,row],[x+d*1.25,row+1.15]],.65,u.edge);
    }
  }

  // 侧片跟着衣身和裤腿分段绘制，比赛远景把密集的小箭头合成一枚。
  function sidePanel(g,u,x,y,end,scale) {
    const line = (dx,color,width) => strokePoly(g,[[x+dx,y],[x+dx,end]],width,color);
    if (u.pattern === 'rainbow') {
      line(0,'#e8dab6',4);
      line(-1.4,'#1065a2',.9);line(-.42,'#122124',1.1);line(1.5,'#006441',.9);
    } else if (u.pattern === 'arrows' || u.pattern === 'north') {
      line(0,u.trim,3.7);
      const count = scale < 2 ? 1 : 3;
      for (let i=0;i<count;i++) {
        const dy=(y+end)/2 + (i-(count-1)/2)*2.6;
        strokePoly(g,[[x-1.35,dy],[x,dy-1.15],[x+1.35,dy]],.85,u.edge);
      }
    } else if (u.pattern === 'thunder' || u.pattern === 'stagger') {
      line(0,u.trim,3.2);line(-1.3,u.edge,1.1);line(1.4,'#132d53',.78);
    } else if (u.pattern === 'mile') {
      line(0,u.trim,3.7);
      for (const dx of [-1,1]) line(dx,u.edge,1.1);
    }
  }
  const panels = new Set(['rainbow','arrows','north','thunder','stagger','mile']);

  function paintLeg(g,u,r,h,n,face=1,scale=1) {
    const {trim:a,edge:b,id}=u;
    const stripe=(pts,col,w)=>strokePoly(g,pts,w,col);
    const patch=(pts,col)=>fillPoly(g,pts,col);
    function hem(y,c,w){stripe([[-r+.45,h+.6-y],[r+.4,h-1.4-y]],c,w)}
    g.save();g.lineCap='butt';
    g.beginPath();g.moveTo(-r,-3);g.lineTo(r,-4);g.lineTo(r+1,h-1);g.lineTo(-r,h+1);g.closePath();g.clip();
    if (u.special === 'stripe' || u.pattern === 'pinstripe') {
      const color = u.pattern === 'pinstripe' ? '#e02745' : '#ff9e975e';
      for (let x=-r+1;x<r;x+=3.4) stripe([[x,0],[x,h]],color,.52);
    }
    if (panels.has(u.pattern)) {
      sidePanel(g,u,r-1.7,-3,h,scale);
    }else if (u.pattern === 'sweep') {
      const arc=[[r-3,-3],[r-2,h*.35],[r-3.8,h*.67],[-r+1,h]];
      patch([...arc,[r+1,h],[r,-3]],a);
      stripe(arc,b,1.7);
    }else if (u.pattern === 'stars') {
      stripe([[r-2.8,-3],[r-2.8,h]],a,5.6);
      const x=r-2.8,y=h*.34;
      patch([[x,y-2.35],[x+.68,y-.67],[x+2.4,y-.67],[x+1,y+.44],[x+1.5,y+2.1],
        [x,y+1.06],[x-1.5,y+2.1],[x-1,y+.44],[x-2.4,y-.67],[x-.68,y-.67]],'#fffaf0');
      hem(1,b,1.6);
    }else if (u.pattern === 'summit') {
      patch([[-r,h],[r-3,h-7],[r+1,h-4],[r+1,h]],a);
      stripe([[-r,h],[r-3,h-7],[r+1,h-4]],b,1.1);
    }else if (u.pattern === 'wine') {
      hem(.95,a,1.65);hem(2.25,b,.72);
      stripe([[r-3,h-1],[r-3,h-5],[r+.5,h-2]],a,1.4);
    }else if (['knicks','vertical','arch','buckScript'].includes(u.pattern)) {
      const side=[[r-1.9,-3],[r-.9,h-2]];
      stripe(side,b,3.6);stripe(side,a,1.6);
      hem(.65,b,1.1);hem(1.95,a,1.6);hem(3.05,b,.78);
    }else if (u.pattern === 'phila' || u.pattern === 'starRing') {
      hem(.7,b,1.05);hem(1.9,a,1.05);
      stripe([[r-.8,-2],[r,h-2]],b,1.05);
      if (u.pattern === 'starRing' && face > 0) {
        const x=.95,y=h-6.2;
        if (scale < 2 || h < 9) {
          oval(g,x,y,2.6,2.6,null,u.num,.95);
        } else {
          // 近景用小星环围住本人的裤号，背向进攻时也保持正读。
          g.save();g.translate(x,y);g.scale(.88,.88);
          oval(g,0,0,4.45,4.45,u.base);
          for(let i=0;i<13;i++) {
            g.rotate(Math.PI*2/13);
            patch([[0,-4.45],[.23,-3.96],[.78,-3.9],[.4,-3.5],[.47,-2.95],[0,-3.22],
              [-.47,-2.95],[-.4,-3.5],[-.78,-3.9],[-.23,-3.96]],u.num);
          }
          uniformDigits(g,n,u.num,.57);
          g.restore();
        }
      }
    }else if(u.pattern === 'weave'){
      wovenPanel(g,r-1.55,-2,h-2.3,u,scale);
      hem(.8,a,1.2);hem(2,b,.7);
    }else if(u.pattern === 'motor' || u.pattern === 'piston'){
      const rail=[[r-1.9,-3],[r-.85,h-2]];
      stripe(rail,a,3.9);stripe(rail,b,1.85);
      hem(1,a,1.75);hem(2.4,b,.95);
      if(u.pattern === 'motor'){
        oval(g,r-1.6,h-5.2,1.85,1.85,b,a,.53);
        stripe([[r-3,h-5],[r-.2,h-5.45]],a,.55);
      }
    }else if(u.pattern === 'silver' || u.pattern === 'offset'){
      const rail=[[r-2.3,-3],[r-1.5,h-1]];
      stripe(rail,a,4.3);stripe(rail,b,2.35);stripe(rail,a,.72);
      hem(.9,b,1.1);
    }else if(u.pattern === 'slant'){
      const rail=[[r-1.8,-3],[r-1,h-2.2]];
      stripe(rail,b,3.25);stripe(rail,a,1.12);
      hem(1.15,b,2.3);hem(1.15,a,.84);
    }else if (u.pattern === 'millennium' || u.pattern === 'forum') {
      const width = u.pattern === 'forum' ? 2.8 : 4.3;
      const rail = [[r-width*.6,-3],[r-width*.6+.55,h-1.2]];
      stripe(rail,b,width+1.4);stripe(rail,a,width);
      if (u.pattern === 'forum') { hem(.9,a,1.75);hem(2.2,b,.8); }
      else stripe([[r-width-1,h-5],[r-width+.3,h-2.6],[r-.6,h-4.7]],b,.95);
    }else if (u.pattern === 'modern') {
      stripe([[r-1.7,-3],[r-1,h-1]],u.panel || a,3.7);
      stripe([[r-3.6,-3],[r-3,h-1]],a,1.1);
      hem(1,a,1.3);hem(2.4,b,1.05);
    }else if(u.pattern === 'flame'){
      patch([[r-3,-3],[r,-3],[r+1,h],[-r+.6,h],[r-4,h*.65]],a);
      stripe([[r-3.5,-3],[r-4.2,h*.63],[-r+.8,h]],b,1);
      stripe([[r-1.4,-2],[r-2.2,h*.69],[.3,h-1]],u.base,1.05);
    }else if(u.pattern === 'bolt'){
      patch([[r-3,-3],[r,-3],[r-2,h*.45],[r+.5,h*.38],[r-4,h-2],[r-3,h*.57],[r-6,h*.68]],a);
      hem(1,a,1.8);hem(2,b,.7);
    }else if(id==='show'){
      patch([[r-4,-3],[r,-3],[r+1,h],[r-3,h]],a);
      stripe([[r-4,-3],[r-3,h]],b,.85);
      hem(.9,a,1.9);hem(2,b,.75);
    }else if(id==='bay'){
      const turn = u.pattern === 'span' ? .37 : .62;
      patch([[r-4,-3],[r,-3],[r+1,h],[r-2,h],[r-4,h*turn]],a);
      stripe([[r-4.3,-3],[r-4.3,h*turn],[r-2,h]],b,.78);
      stripe([[r-2,-2],[r-1,h-1]],u.base,.84);
      hem(1.3,a,1.4);
    }else if(id==='west'){
      patch([[r-4.4,-3],[r,-3],[r+1,h],[r-5,h],[r-2.5,h*.4]],a);
      stripe([[r-4.4,-3],[r-2.5,h*.4],[r-5,h]],b,.95);
      hem(.85,b,1.3);
    }else if(id==='wind'){
      hem(1,a,2);hem(2.4,b,1);
      const x=r-2,y=h-6.5;
      if (u.pattern === 'pinstripe' || u.pattern === 'bullBlack') {
        stripe([[x-3,y-1.5],[x-2,y+.4],[x,y+2],[x+2,y+.4],[x+3,y-1.5]],a,1.6);
      } else {
        fillPoly(g,[[x,y-5],[x+4,y],[x,y+5],[x-4,y]],a,b,.85);
        patch([[x,y-2.4],[x+1.9,y],[x,y+2.4],[x-1.9,y]],u.base);
      }
    }else if(id==='east'){
      hem(.7,a,1.55);hem(3.2,a,1.05);
      stripe([[r-1.3,-3],[r-.45,h-1]],a,1.4);
    }else{
      patch([[r-3,-3],[r+1,-3],[r+1,h],[-r+1,h],[r-3,h*.66]],a);
      stripe([[r-3.5,-3],[r-3.2,h*.65],[-r+.8,h]],b,.9);
    }
    if (u.special === 'trio') {
      for (let i=0;i<3;i++) stripe([[r-4+i*1.7,1],[r-3+i*1.7,h-2]],a,.95);
    } else if (u.special === 'crown') {
      stripe([[-r+1,h-2.6],[r-1,h-4]],a,1.4);
      stripe([[-r+1,h-.7],[r-1,h-2]],a,.62);
    } else if (u.special === 'perfect') {
      patch([[r-5,h-4],[r-2,0],[r+1,h-3]],b);
    } else if (u.special === 'dawn') {
      stripe([[-r+1,h-4],[r-1,h-9]],b,1.2);
      stripe([[-r+1,h-1],[r-1,h-6]],a,1.8);
    } else if (u.special === 'tide') {
      for (const dy of [2,5]) stripe([[-r+1,h-dy],[-2,h-dy-2],[2,h-dy],[r,h-dy-3]],dy===2?a:b,1.2);
    } else if (u.special === 'pine') {
      patch([[r-7,h-5],[r-4,h-11],[r-1,h-5]],a);
    } else if (u.special === 'orbit') {
      oval(g,r-2,h-6,1.5,1.5,b);
    }
    g.restore();
  }
  function paintTop(g,u,top,w,n,dir,scale,backName) {
    const {trim:a,edge:b,id}=u;
    const stripe=(pts,c,k)=>strokePoly(g,pts,k,c);
    const patch=(pts,c)=>fillPoly(g,pts,c);
    const round=u.neck ? u.neck==='round' : id==='east'||id==='show'||id==='wind';
    const split=u.neck ? u.neck==='split' : id==='west';
    g.save();
    // 领洞的深色内衬和外沿
    const neck=backName?[[-6,-31],[0,-30],[6,-31]]:
       round?[[-6,-31],[-4.6,-28.4],[-2.3,-27],[2.3,-27],[4.6,-28.4],[6,-31]]:
       split?[[-6,-31],[-3,-29],[-1,-26.5],[1,-26.5],[3,-29],[6,-31]]:
       [[-5.8,-31],[0,id==='fire'?-24.8:-26],[5.8,-31]];
    if(!round)patch(neck,shade(u.base,-.55));
    stripe(neck,b,id==='east'?3.8:3.3);
    stripe(neck,a,id==='east'?2.15:1.85);
    if(split && !backName)stripe([[-1.3,-26.4],[1.3,-26.4]],b,2.3);
    for (let side of [-1,1]){
      g.save();g.scale(side,1);
      const seam=[[top-1.8,-28.7],[top-2.8,-23],[w-2,-19]];
      stripe(seam,b,3.05);stripe(seam,a,id==='east'?2.1:1.6);
      if (panels.has(u.pattern)) {
        sidePanel(g,u,w-2.2,-19,-3.6,scale);
      }else if (u.pattern === 'sweep') {
        const curve=[[w-1.2,-20],[w-4,-14],[w-4.6,-10],[w-3,-3]];
        patch([...curve,[w,-3],[w-1,-14]],a);
        stripe(curve,b,1.45);
      }else if (u.pattern === 'weave') {
        wovenPanel(g,w-2.4,-19,-3.7,u,scale);
      }else if (u.pattern === 'silver' || u.pattern === 'offset' || u.pattern === 'piston') {
        const rail=[[w-1.6,-19],[w-2.5,-11],[w-1.7,-3]];
        stripe(rail,a,3.55);stripe(rail,b,1.85);
        if(u.pattern !== 'piston') stripe(rail,a,.65);
      }else if (u.pattern === 'millennium' || u.panel) {
        const sideBand=[[top-2,-20],[w-2.8,-12],[w-2.5,-3]];
        patch([...sideBand,[w,-3],[w-1,-11],[top,-21]],u.panel || a);
        stripe(sideBand,u.panel ? a : b,1.1);
      }else if((id==='west' && u.pattern!=='motor')||id==='bay'||id==='fire'){
        const offset=id==='west'?5:id==='bay'?3.8:4.6;
        const path=[[w-1,-21],[w-offset,-12],[w-3.6,-3]];
        patch([...path,[w,-3],[w-1,-11],[top,-23]],a);
        stripe(path,b,.83);
        if(id==='bay')stripe([[w-.45,-21],[w-2.2,-12],[w-1.9,-4]],u.base,.84);
      }
      if(id==='show' && !['forum','modern','slant'].includes(u.pattern))stripe([[w-1.25,-19],[w-1.8,-11],[w-1.3,-3]],a,1.45);
      g.restore();
    }
    g.fillStyle=shade(u.base,-.33);g.fillRect(-w,-4,2*w,2);
    if(id==='show'||id==='east'||id==='wind'){
      g.fillStyle=a;g.fillRect(-w,-3.5,w*2,2.4);
      g.fillStyle=b;g.fillRect(-w,-2.6,w*2,.73);
    }else{
      g.fillStyle=a;g.fillRect(-3,-3.7,6,2.2);
    }
    g.scale(dir,1);
    const far = scale < 2;
    if (backName) {
      g.font='900 4.2px Arial,sans-serif';
      g.textAlign='center';
      g.fillStyle=lum(u.base)>.55?'#151924':'#fffaf0';
      g.fillText(backName,0,-22.8,18);
      paintNumber(g,u,n,-13,2.24,false,false);
      g.restore();
      return;
    }
    if (u.pattern === 'vertical') {
      if (far) stripe([[-6,-23],[-6,-6]],u.letter,2.6);
      else {
        g.fillStyle=u.letter;g.font='900 4.25px Arial';g.textBaseline='middle';g.textAlign='center';
        for(let i=0;i<u.word.length;i++) g.fillText(u.word[i],-6,-23.5+i*2.83);
      }
      g.translate(2.4,-16.5);
      uniformDigits(g,n,u.num,1.75);
      g.restore();
      return;
    }
    if (u.shamrock && !far) {
      g.fillStyle=u.base;g.fillRect(-2.2,-4.1,4.4,3);
      for(const [x,y] of [[0,-3.45],[-.74,-2.68],[.74,-2.68]]) oval(g,x,y,.66,.66,a);
      stripe([[0,-2.8],[.27,-1.45]],a,.43);
    }
    if (u.pattern === 'offset') {
      // 面向观众，号码落在画面左侧，右边用弯钩和齿轮概括银色款的胸饰。
      stripe([[2,-21],[2,-17],[3.1,-15.7],[6.1,-15.7],[7.3,-17],[7.3,-21]],a,1.6);
      stripe([[4.6,-15.6],[4.6,-12.3]],a,1.3);
      for(let i=0;i<4;i++) {
        const x=Math.cos(i*Math.PI/4)*2.4,y=Math.sin(i*Math.PI/4)*2.4;
        stripe([[4.6-x,-11.8-y],[4.6+x,-11.8+y]],a,.96);
      }
      if (!far) oval(g,4.6,-11.8,.73,.73,b);
      g.translate(-3.8,-17.6);
      uniformDigits(g,n,u.num,1.07);
      g.restore();
      return;
    }
    // 远景优先保留大轮廓，避免细条纹在跑动中闪烁。
    if ((u.special === 'stripe' || u.pattern === 'pinstripe') && !far) {
      for (let x=-9;x<=9;x+=3) stripe([[x,-24],[x,-4]],u.pattern === 'pinstripe' ? '#cf2341' : '#ffb9aa70',.46);
    }
    if (u.special === 'trio') {
      for (const x of [-6,0,6]) {
        const y = x ? -21.2 : -22.3;
        if (far) oval(g,x,y,1.55,1.55,a);
        else patch([[x,y-2.9],[x+.85,y-.8],[x+3,y-.8],[x+1.25,y+.6],[x+1.9,y+2.6],
          [x,y+1.45],[x-1.9,y+2.6],[x-1.25,y+.6],[x-3,y-.8],[x-.85,y-.8]],a);
      }
    } else if (u.special === 'crown') {
      patch([[-5.6,-24.2],[-2.8,-22.2],[0,-24.9],[2.8,-22.2],[5.6,-24.2],[4.2,-20.5],[-4.2,-20.5]],a);
      stripe([[-4,-19.4],[4,-19.4]],u.num,.6);
    } else if (u.special === 'perfect') {
      stripe([[-9,-22],[0,-18.6],[9,-22]],a,1.8);
      stripe([[-7,-24],[0,-21.5],[7,-24]],b,1.1);
      if (!far) oval(g,0,-23.3,1.25,1.25,a);
    } else if (u.special === 'dawn') {
      oval(g,0,-20.6,4.2,4.2,a);
      patch([[-6,-20.6],[6,-20.6],[6,-16],[-6,-16]],u.base);
      stripe([[-10,-20.6],[10,-20.6]],b,1.15);
      stripe([[-7,-18.9],[7,-18.9]],a,.8);
    } else if (u.special === 'tide') {
      for (const y of [-23,-20.4]) stripe([[-9,y],[ -5,y-1.1],[1,y+1.1],[6,y-1],[9,y]],y===-23?a:b,1.55);
    } else if (u.special === 'pine') {
      for (const x of [-6,6,0]) {
        const y = x ? -23 : -25;
        patch([[x-3.7,-19],[x,y],[x+3.7,-19]],x?a:u.num);
      }
    } else if (u.special === 'orbit') {
      g.save();g.translate(0,-21.6);g.rotate(-.18);
      oval(g,0,0,8.2,2.55,null,a,1);
      oval(g,0,0,2.35,2.35,b);
      oval(g,6,-1.8,1.2,1.2,b);
      g.restore();
    }
    if (u.pattern==='band') {
      g.fillStyle=a; g.fillRect(-10,-24,20,6);
      stripe([[-10,-18],[10,-18]],b,.9);
    } else if (u.pattern === 'stars') {
      g.fillStyle='#ce253d';g.fillRect(-10,-25,20,3.1);
      g.fillStyle='#fffaf0';g.fillRect(-11,-21.9,22,14.9);
      g.fillStyle=a;g.fillRect(-11,-7,22,3);
    } else if (u.pattern === 'arch') {
      const curve=[[-11.5,-17.5],[-7,-20.1],[-4,-21.25],[0,-21.65],[4,-21.25],[7,-20.1],[11.5,-17.5]];
      const band = depth => [...curve.map(([x,y])=>[x,y-depth]),...curve.map(([x,y])=>[x,y+depth]).reverse()];
      patch(band(3.75),b);patch(band(3.04),a);
    } else if (u.pattern === 'north') {
      patch([[-10,-21],[0,-25.8],[10,-21],[10,-14.2],[0,-19],[-10,-14.2]],'#fffaf0');
    } else if (u.pattern === 'summit' || u.pattern === 'mile') {
      patch([[-6,-1.4],[-2.3,-5.5],[0,-3.4],[2.25,-6.1],[6,-1.4]],a);
      stripe([[-5,-2],[-2.3,-4.8],[0,-2.8],[2.25,-5.4],[5,-2]],b,.82);
    }
    // 冠冕、三颗星和双折线代替队名，给号码留出空间。
    const showWord = !u.special || u.special === 'stripe';
    const bulls = id === 'wind' && !!u.pattern;
    const bridge = id === 'bay' && !!u.pattern;
    const detroit = u.pattern === 'motor' || u.pattern === 'piston';
    const spurs = u.pattern === 'silver';
    const philly = u.pattern === 'phila' || u.pattern === 'starRing';
    const plain = u.pattern === 'slant' || u.pattern === 'phila' || u.pattern === 'weave';
    if(u.chest && far){
      stripe([[-7,-21],[7,-21]],u.lowContrast ? u.outline : u.num,1.6);
    }else if(u.chest){
      g.save();
      g.font='900 5px Arial,sans-serif';
      g.textAlign='center';
      g.textBaseline='middle';
      g.fillStyle=u.lowContrast ? u.outline : u.num;
      g.fillText(u.word,0,-21.2,17);
      g.restore();
    }else if(u.pattern === 'oak'){
      // 树枝向两侧展开，树干停在号码上方。
      oval(g,0,-15,9.3,9.3,null,a,.84);
      stripe([[0,-17],[0,-21]],a,1.4);
      for (const side of [-1,1]) {
        stripe([[0,-17.4],[side*3,-20],[side*6,-20]],a,1.1);
        stripe([[0,-19],[side*2,-22]],a,1);
        stripe([[side*3,-20],[side*4,-17.6],[side*7,-17.6]],a,.83);
      }
    }else if(id==='bay' && far){
      stripe([[-9,-16],[-7,-20],[-3,-22.5],[3,-22.5],[7,-20],[9,-16]],a,1.9);
      stripe([[-6,-19],[-3,-20.5],[6,-18.7]],a,1.1);
      stripe([[-6,-6],[0,-5.3],[6,-6]],a,1.35);
    }else if(id==='bay'){
      // 桥面保留大轮廓，中间留给号码
      const y=-15,r=u.pattern ? 8.85 : 9.2;
      oval(g,0,y,r,r,null,a,.78);
      if (u.pattern === 'span' || u.pattern === 'bridge') {
        const modern = u.pattern === 'span', x = modern ? -4.6 : -3;
        stripe([[-8,-16.5],[x,-22],[x+3,-19.5],[4,-18],[8.3,-17.5]],a,modern ? .9 : 1.25);
        stripe([[x,-22.4],[x,-15.8]],a,modern ? 1.12 : 1.55);
        stripe([[-8.5,-16.4],[8.5,-17.2]],a,.95);
        for(let i=0;i<5;i++) {
          const dx=x+1.6+i*2;
          stripe([[dx,-20+Math.min(i*.65,2)],[dx,-16.4]],a,.43);
        }
        if (modern) stripe([[x+1.45,-21.3],[x+1.45,-16.4]],a,.6);
      } else {
        stripe([[-8,-17],[-3,-20],[3,-18],[8,-17]],a,1.05);
        stripe([[-3,-22],[-3,-17.5]],a,1.25);
        for(let x of [-6,0,3,5])stripe([[x,-18.6],[x,-17]],a,.52);
      }
    }else if(!far && (u.word==='OKLAHOMA CITY' || u.pattern==='mile' || u.pattern==='stagger')){
      g.save();g.font='900 4.2px Arial';g.textAlign='center';g.textBaseline='middle';g.fillStyle=u.num;
      if (u.pattern === 'stagger') {
        g.font='italic 1000 5.8px Arial';
        for(let i=0;i<3;i++) g.fillText(u.word[i],(i-1)*4.85,-22.7+i*1.2);
      } else {
        const split=u.word.lastIndexOf(' ');
        g.fillText(u.word.slice(0,split),0,-23.1,16);
        g.fillText(u.word.slice(split+1),0,-19.7,10);
      }
      g.restore();
    }else if(showWord && !far){
      const text=u.word;
      const col=u.letter || (detroit?u.num:u.pattern==='band'?u.base:(id==='show'||id==='west'?a:u.lowContrast?u.outline:u.num));
      g.save();g.font='1000 6px Arial';g.textBaseline='middle';g.textAlign='center';
      if (u.pattern==='serif'||u.pattern==='knicks')g.font='bold 6px Georgia,serif';
      if (u.pattern==='buckScript')g.font='bold italic 6.4px Georgia,serif';
      if(u.pattern==='slant')g.transform(1,-.205,0,1,-0.1,.32);
      const tight=panels.has(u.pattern)||u.pattern==='knicks'||u.pattern==='wine'||u.pattern==='buckScript';
      const dx=(tight?14.6:bulls||philly||u.pattern==='serif'?15.2:id==='wind'?17.8:id==='west'||id==='fire'?16.1:17.1)/text.length;
      const arc=u.arc ?? (plain?0:detroit||spurs?1.38:bulls?1.85:id==='wind'?2.35:id==='east'?1.9:id==='fire'?1.0:0);
      for(let i=0;i<text.length;i++){
        const f=text.length > 1 ? 2*i/(text.length-1)-1 : 0;
        const north=u.pattern==='north';
        const y=north ? -22.25+arc*Math.abs(f) : u.pattern==='stars' ? -19.1 :
          (u.pattern==='knicks' ? -22.45 : -21.65)+arc*f*f;
        g.save();g.translate((i-(text.length-1)/2)*dx,y);
        g.rotate(north ? Math.sign(f)*.41 : u.pattern==='stars' ? 0 : arc*f*.16);
        if(!arc && !plain)g.transform(1,-.075,-.22,1,0,0);
        if(u.pattern==='flame')g.transform(1,0,-.18,1,0,0);
        if (u.pattern==='slant' && /[en]/.test(text[i])) g.translate(0,-.3);
        g.scale(dx/4.65,u.pattern==='knicks' ? .76 : bulls || detroit || u.pattern==='slant' || philly ? .86 : .93);
        g.lineWidth=.92;
        g.strokeStyle=detroit||u.pattern==='sweep'?u.outline:id==='west'||id==='show'?b:u.outline;
        if((id!=='east'||philly||['weave','knicks','buckScript'].includes(u.pattern)) && !['band','slant'].includes(u.pattern))g.strokeText(text[i],0,0);
        g.fillStyle=col; g.fillText(text[i],0,0);g.restore();
      }
      g.restore();
    }else if(showWord && !['north','arch','stars','band'].includes(u.pattern)){
      if(u.pattern==='slant') stripe([[-7,-19.5],[7,-22.5]],a,1.65);
      else stripe([[-6,-20],[0,-21.8],[6,-20]],id==='show'?a:u.num,1.55);
    }
    const stars=u.pattern==='stars';
    const arch=u.pattern==='arch';
    const cy=stars||arch?-12:far?-13:bridge?-11.55:id==='bay'?-12:(id==='fire'||bulls)?-12.3:-12.6;
    const cell=stars?1.56:arch?1.68:far?2:bridge?1.38:id==='bay'?1.49:spurs||detroit?1.8:id==='west'?2.05:1.88;
    paintNumber(g,u,n,cy,cell,far,(id==='show'||id==='west') && !spurs && !detroit && !plain && u.pattern!=='sweep');
    g.restore();
  }

  function paintNumber(g,u,n,cy,cell,far,italic) {
    const { id } = u;
    g.save();g.translate(0,cy);
    if(!far && italic)g.transform(1,0,-.09,1,0,0);
    function digits(color) {
      if (!u.font || far || n === '?') return uniformDigits(g,n,color,cell);
      g.font = u.font==='college' ? 'bold 14px Georgia,serif' : '900 15px Arial,sans-serif';
      g.textAlign='center';
      g.textBaseline='middle';
      g.fillStyle=color;
      g.fillText(String(n ?? '').slice(0,2),0,.55,u.font==='college'?cell*7:cell*5.2);
    }
    const border = u.print ? u.print==='border' : id!=='east' && id!=='bay';
    if (!far && u.print === 'shadow') {
      g.save();g.translate(u.pattern==='modern'?0:.85,u.pattern==='modern'?1.28:.92);digits(u.outline);g.restore();
    } else if(!far && border){
      for(const [dx,dy] of [[-.68,0],[.68,0],[0,-.68],[0,.68],[.55,.55]]){
        g.save();g.translate(dx,dy);digits(u.outline);g.restore();
      }
    }
    const contrast=far && u.pattern!=='stars' && Math.abs(lum(u.base)-lum(u.num))<.32;
    digits(contrast?(lum(u.base)>.55?'#161722':'#fffaf0'):u.num);
    g.restore();
  }

  // 合并点阵字形内部的缝隙，避免缩放后露出球衣底色。
  function uniformDigits(g,n,color,cell){
    const str=String(n ?? '').slice(0,2);
    g.beginPath();
    for(let i=0;i<str.length;i++){
      const rows=DIGITS[str[i]] || DIGITS[0];
      for(let y=0;y<5;y++)for(let x=0;x<3;x++){
        if(rows[y][x]==='1')g.rect((i*4+x-(str.length*4-1)/2)*cell,(y-2.5)*cell,cell+.035,cell+.035);
      }
    }
    g.fillStyle=color;g.fill();
  }
  return {paintLeg,paintTop};
}
