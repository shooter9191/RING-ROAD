// Caches are owned by a court/player, never by a save or a global player id.
// Only use real 2D surfaces. Limited canvas implementations keep the original vector path.
export function realSurface(g) {
  return typeof g?.canvas?.width === 'number' && typeof g.canvas.getContext === 'function';
}
export function surface(w,h,immutable=false) {
  if (!(w > 0 && h > 0)) return null;
  try {
    const node = immutable && typeof OffscreenCanvas==='function' ? new OffscreenCanvas(w,h) : document.createElement('canvas');
    node.width=w; node.height=h;
    const ctx=node.getContext('2d');
    return realSurface(ctx) ? {node,ctx} : null;
  } catch { return null; }
}
// A bitmap is immutable. Do not replay a canvas display list every time a shoe or
// jersey is drawn. Two facing directions/levels fit in a handful of slots per player.
export function freezeSurface(tile) {
  try{return tile.node.transferToImageBitmap?.() || tile.node;}catch{return tile.node;}
}
export function partTile(cache,slot,sig,box,paint,g) {
  let old=cache[slot];
  if(!old || old.sig!==sig) {
    const [x,y,w,h]=box,k=4,tile=surface(Math.ceil(w*k),Math.ceil(h*k),true);
    if(!tile){paint(g);return;}
    const ctx=tile.ctx;
    ctx.setTransform(k,0,0,k,-x*k,-y*k);ctx.lineJoin='round';ctx.lineCap='round';
    ctx.imageSmoothingEnabled=g.imageSmoothingEnabled;
    paint(ctx);old?.image?.close?.();
    old=cache[slot]={sig,image:freezeSurface(tile),x,y,w:tile.node.width/k,h:tile.node.height/k};
  }
  g.drawImage(old.image,old.x,old.y,old.w,old.h);
}
// Ghosts stay on the original painter; real bodies can be reused at their exact
// device-pixel position. Bones, palms, faces and poses are still recomputed every frame.
export function bodyBounds(rec,v,w,h,spriteScale) {
  const pose=rec.pose,j=rec.frameJoints,b=rec.body;
  if (!pose||!j||!b) return null;
  const s=spriteScale*v.z,dir=rec.dir||1,cs=Math.cos(pose.rot||0),sn=Math.sin(pose.rot||0);
  const turn=Math.max(rec.shooting&&rec.finishKey?0.62:0.88,Math.min(1,Number(pose.turnScale)||1));
  const sx=s*dir*b.ws*turn,sy=s*b.hs,cx=(rec.x+(rec.drawDx||0))*v.z+v.ox,cy=(rec.y-(rec.dive||0)*19)*v.z+v.oy;
  let lx=cx,hx=cx,ly=cy,hy=cy;
  for(const k in j){const p=j[k];if(!Array.isArray(p)||p.length!==2)continue;
    const a=p[0]*sx,d=p[1]*sy,x=cx+a*cs-d*sn,y=cy+a*sn+d*cs;
    lx=Math.min(lx,x);hx=Math.max(hx,x);ly=Math.min(ly,y);hy=Math.max(hy,y);}
  const pad=Math.ceil(38*Math.max(Math.abs(sx),sy,s)+5);
  const x=Math.max(0,Math.floor(lx-pad)), y=Math.max(0,Math.floor(ly-pad));
  const right=Math.min(w,Math.ceil(hx+pad)), bottom=Math.min(h,Math.ceil(hy+pad));
  return right>x && bottom>y ? {x,y,w:right-x,h:bottom-y} : null;
}
export function frameBody(g,rec,view,stamp,scale,paint) {
  const box=bodyBounds(rec,view,g.canvas.width,g.canvas.height,scale);
  if (!box || box.w>640 || box.h>768) {rec.cachedBodyStamp=null;paint(g);return;}
  let tile=rec.bodyTile;
  if(!tile || tile.node.width<box.w || tile.node.height<box.h) {
    tile=surface(Math.ceil(Math.max(box.w,tile?.node.width||0)/32)*32,Math.ceil(Math.max(box.h,tile?.node.height||0)/32)*32);
    rec.bodyTile=tile;
  }
  if(!tile){rec.cachedBodyStamp=null;paint(g);return;}
  const t=tile.ctx;t.setTransform(1,0,0,1,0,0);t.clearRect(0,0,box.w,box.h);
  t.setTransform(1,0,0,1,-box.x,-box.y);t.imageSmoothingEnabled=g.imageSmoothingEnabled;
  paint(t);rec.cachedBodyStamp=stamp;rec.bodyBox=box;
  g.drawImage(tile.node,0,0,box.w,box.h,box.x,box.y,box.w,box.h);
}
export function replayBody(g,rec,stamp) {
  if(!rec.bodyTile || rec.cachedBodyStamp!==stamp)return false;
  const {x,y,w,h}=rec.bodyBox;g.drawImage(rec.bodyTile.node,0,0,w,h,x,y,w,h);return true;
}
