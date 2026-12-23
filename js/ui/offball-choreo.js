// 重放引擎已经判定的跑线/传球，而不是从转播动作池重新抽一个故事。
export function offballChoreo(seq, off, pts) {
  const o=seq.offball;
  if (!o) return null;
  const named=[o.passerId,o.targetId,o.screenId,o.secondId].map(id=>off.find(r=>r.id===id));
  if (named.some(p=>!p)) return null;
  const five=[...named,off.find(p=>!named.includes(p))].filter(Boolean);
  const frame=(pts,bursts=[],screens=[])=>five.map((r,i)=>({r,d:pts[i][0],l:pts[i][1],burst:bursts.includes(i),screen:screens.includes(i)}));
  const initial=[[175,-20],[45,-76],[78,-39],[98,44],[149,91]];
  const lift=[[170,-22],[76,-12],[72,-31],[106,36],[147,90]];
  const arrive=o.route==='cut'?[36,38]:o.route==='reset'?[122,76]:[pts===3?165:109,74];
  const spots=[[170,-22],arrive,[70,-36],[108,39],[177,-80]];
  const min=190,max=430;
  const steps=[
    {type:'screen',by:o.screenId,for:o.targetId,frame:frame(lift,[1],[2,3]),focus:[o.targetId,o.screenId],tag:'第一道掩护',min,max},
    {type:'screen',by:o.secondId,for:o.targetId,frame:frame(spots,[1],[3]),focus:[o.targetId,o.secondId],tag:o.route==='cut'?'借掩护反跑':'绕第二道掩护',min,max},
  ];
  for (const b of seq.steps.filter(e=>e.type==='pass'||e.type==='to')) {
    steps.push({...b,...(b.type==='pass'?{frame:frame(spots),tag:b.to===o.passerId?'回传重整':o.route==='cut'?'送到底线':'传到跑位点',min,max}:{})});
  }
  return {setup:frame(initial),steps,finish:o.route==='reset'?[pts===3?169:96,-24]:arrive};
}
