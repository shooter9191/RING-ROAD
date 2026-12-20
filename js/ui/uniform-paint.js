// 复用球场画笔，坐标系分别跟随股骨和髋部。胸字单独翻转，避免反向进攻时号码镜像。
export function uniformPainter({strokePoly,fillPoly,oval,lum,DIGITS,shade}) {
  function paintLeg(g,u,r,h) {
    const {trim:a,edge:b,id}=u;
    const stripe=(pts,col,w)=>strokePoly(g,pts,w,col);
    const patch=(pts,col)=>fillPoly(g,pts,col);
    function hem(y,c,w){stripe([[-r+.45,h+.6-y],[r+.4,h-1.4-y]],c,w)}
    g.save();g.lineCap='butt';
    g.beginPath();g.moveTo(-r,-3);g.lineTo(r,-4);g.lineTo(r+1,h-1);g.lineTo(-r,h+1);g.closePath();g.clip();
    if (u.special === 'stripe') {
      for (let x=-r+1;x<r;x+=3.4) stripe([[x,0],[x,h]],'#ff9e975e',.58);
    }
    if(u.pattern==='rail'){
      stripe([[r-2,-3],[r-1,h-2]],a,3.5);
      stripe([[r-2,-3],[r-1,h-2]],b,1.1);
      hem(1,a,1.6);
    }else if(id==='show'){
      patch([[r-4,-3],[r,-3],[r+1,h],[r-3,h]],a);
      stripe([[r-4,-3],[r-3,h]],b,.85);
      hem(.9,a,1.9);hem(2,b,.75);
    }else if(id==='bay'){
      patch([[r-4,-3],[r,-3],[r+1,h],[r-2,h],[r-4,h*.62]],a);
      stripe([[r-4.3,-3],[r-4.3,h*.62],[r-2,h]],b,.78);
      stripe([[r-2,-2],[r-1,h-1]],u.base,.84);
      hem(1.3,a,1.4);
    }else if(id==='west'){
      patch([[r-4.4,-3],[r,-3],[r+1,h],[r-5,h],[r-2.5,h*.4]],a);
      stripe([[r-4.4,-3],[r-2.5,h*.4],[r-5,h]],b,.95);
      hem(.85,b,1.3);
    }else if(id==='wind'){
      hem(1,a,2);hem(2.4,b,1);
      const x=r-2,y=h-6.5;
      fillPoly(g,[[x,y-5],[x+4,y],[x,y+5],[x-4,y]],a,b,.85);
      patch([[x,y-2.4],[x+1.9,y],[x,y+2.4],[x-1.9,y]],u.base);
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
    }
    g.restore();
  }
  function paintTop(g,u,top,w,n,dir,scale) {
    const {trim:a,edge:b,id}=u;
    const stripe=(pts,c,k)=>strokePoly(g,pts,k,c);
    const patch=(pts,c)=>fillPoly(g,pts,c);
    const round=u.neck ? u.neck==='round' : id==='east'||id==='show'||id==='wind';
    const split=u.neck ? u.neck==='split' : id==='west';
    g.save();
    // 领洞的深色内衬和外沿
    const neck=round?[[-6,-31],[-4.6,-28.4],[-2.3,-27],[2.3,-27],[4.6,-28.4],[6,-31]]:
       split?[[-6,-31],[-3,-29],[-1,-26.5],[1,-26.5],[3,-29],[6,-31]]:
       [[-5.8,-31],[0,id==='fire'?-24.8:-26],[5.8,-31]];
    if(!round)patch(neck,shade(u.base,-.55));
    stripe(neck,b,id==='east'?3.8:3.3);
    stripe(neck,a,id==='east'?2.15:1.85);
    if(split)stripe([[-1.3,-26.4],[1.3,-26.4]],b,2.3);
    for (let side of [-1,1]){
      g.save();g.scale(side,1);
      const seam=[[top-1.8,-28.7],[top-2.8,-23],[w-2,-19]];
      stripe(seam,b,3.05);stripe(seam,a,id==='east'?2.1:1.6);
      if(id==='west'||id==='bay'||id==='fire'||u.pattern==='rail'){
        const offset=id==='west'?5:id==='bay'?3.8:4.6;
        const path=[[w-1,-21],[w-offset,-12],[w-3.6,-3]];
        patch([...path,[w,-3],[w-1,-11],[top,-23]],a);
        stripe(path,b,.83);
        if(id==='bay')stripe([[w-.45,-21],[w-2.2,-12],[w-1.9,-4]],u.base,.84);
      }
      if(id==='show')stripe([[w-1.25,-19],[w-1.8,-11],[w-1.3,-3]],a,1.45);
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
    // 远景优先保留大轮廓，避免细条纹在跑动中闪烁。
    if (u.special === 'stripe' && !far) {
      for (let x=-9;x<=9;x+=3) stripe([[x,-24],[x,-4]],'#ffb9aa70',.48);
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
    }
    if (u.pattern==='band') {
      g.fillStyle=a; g.fillRect(-10,-24,20,6);
      stripe([[-10,-18],[10,-18]],b,.9);
    } else if(u.pattern==='sash') {
      stripe([[-9,-17],[8,-25]],b,3);
      stripe([[-9,-15],[9,-23]],a,1.6);
    } else if(u.pattern==='peak') {
      stripe([[-9,-18],[-4,-24],[-1,-20],[3,-23],[9,-18]],b,1.5);
    } else if(u.pattern==='chevron') {
      stripe([[-9,-22],[0,-18],[9,-22]],a,2.5);
    } else if(u.pattern==='stars') {
      for (const side of [-1,1]) for(let i=0;i<3;i++) oval(g,side*9,-14+3*i,.86,.86,b);
    }
    // 冠冕、三颗星和双折线代替队名，给号码留出空间。
    const showWord = !u.special || u.special === 'stripe';
    if(id==='bay' && far){
      stripe([[-9,-16],[-7,-20],[-3,-22.5],[3,-22.5],[7,-20],[9,-16]],a,1.9);
      stripe([[-6,-19],[-3,-20.5],[6,-18.7]],a,1.1);
      stripe([[-6,-6],[0,-5.3],[6,-6]],a,1.35);
    }else if(id==='bay'){
      // 桥面保留大轮廓，中间留给号码
      const y=-15,r=9.2;
      oval(g,0,y,r,r,null,a,.78);
      stripe([[-8,-17],[-3,-20],[3,-18],[8,-17]],a,1.05);
      stripe([[-3,-22],[-3,-17.5]],a,1.25);
      for(let x of [-6,0,3,5])stripe([[x,-18.6],[x,-17]],a,.52);
    }else if(showWord && !far && !['peak','chevron','sash'].includes(u.pattern)){
      const text=u.word;
      const col=u.pattern==='band'?u.base:(id==='show'||id==='west'?a:u.lowContrast?u.outline:u.num);
      g.save();g.font='1000 6px Arial';g.textBaseline='middle';g.textAlign='center';
      if(u.pattern==='slant')g.transform(1,-.12,0,1,-0.1,0);
      const dx=(id==='wind'?17.8:id==='west'||id==='fire'?16.1:17.1)/text.length;
      const arc=id==='wind'?2.35:id==='east'?1.9:id==='fire'?1.0:0;
      for(let i=0;i<text.length;i++){
        const f=text.length > 1 ? 2*i/(text.length-1)-1 : 0;
        g.save();g.translate((i-(text.length-1)/2)*dx,-21.65+arc*f*f);
        g.rotate(arc*f*.16);
        if(!arc)g.transform(1,-.075,-.22,1,0,0);
        g.scale(dx/4.65,.93);
        g.lineWidth=.92;
        g.strokeStyle=id==='west'||id==='show'?b:u.outline;
        if(id!=='east' && u.pattern!=='band')g.strokeText(text[i],0,0);
        g.fillStyle=col; g.fillText(text[i],0,0);g.restore();
      }
      g.restore();
    }else if(showWord && !['peak','chevron','sash','band'].includes(u.pattern)){
      stripe([[-6,-20],[0,-21.8],[6,-20]],id==='show'?a:u.num,1.55);
    }
    const cy=far?-13:id==='bay'?-12:id==='fire'?-12.3:-12.6;
    const cell=far?2:id==='bay'?1.49:id==='west'?2.05:1.88;
    g.save();g.translate(0,cy);
    if(!far && (id==='show'||id==='west'))g.transform(1,0,-.09,1,0,0);
    const border = u.print ? u.print==='border' : id!=='east' && id!=='bay';
    if (!far && u.print === 'shadow') {
      g.save();g.translate(.85,.92);uniformDigits(g,n,u.outline,cell);g.restore();
    } else if(!far && border){
      for(const [dx,dy] of [[-.68,0],[.68,0],[0,-.68],[0,.68],[.55,.55]]){
        g.save();g.translate(dx,dy);uniformDigits(g,n,u.outline,cell);g.restore();
      }
    }
    const contrast=far && Math.abs(lum(u.base)-lum(u.num))<.32;
    uniformDigits(g,n,contrast?(lum(u.base)>.55?'#161722':'#fffaf0'):u.num,cell);
    g.restore();g.restore();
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
