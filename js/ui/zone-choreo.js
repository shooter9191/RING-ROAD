// 引擎已钉死真实的入球人、高位人、切入/弱侧接球者及轮转防守人；美术不再重抽。
export function zoneChoreo(seq, off) {
  const z=seq.zoneRead;
  if (!z) return null;
  const cast=[z.entryId,z.hubId,z.cutterId,z.spacerId].map(id=>off.find(p=>p.id===id));
  if (cast.some(p=>!p)) return null;
  cast.push(off.find(p=>!cast.includes(p)));
  if (!cast[4]) return null;
  const setup=[[177,-45],[79,20],[57,-73],[129,88],[171,48]];
  const elbow=[[166,-63],[96,0],[60,-78],[133,88],[184,43]];
  const target=elbow.map(p=>[...p]);
  if (z.read==='big-up') target[2]=[36,-26];
  if (z.read==='wing-in') target[3]=z.three?[137,88]:[99,70];
  const frame=(spots,runner=-1)=>spots.map(([d,l],i)=>({r:cast[i],d,l,burst:i===runner}));
  const readTag=z.read==='big-up'?'内线上提':z.read==='wing-in'?'侧翼收缩':'罚球线有空';
  const steps=[];
  for (const beat of seq.steps) {
    if (beat.type==='to') steps.push({...beat,frame:frame(z.loss==='entry'?elbow:target),zonePhase:'loss'});
    if (beat.type!=='pass') continue;
    if (beat.to===z.hubId) {
      steps.push({...beat,frame:frame(elbow,1),tag:'送到高位',focus:[z.hubId],min:180,max:500,zonePhase:'entry'});
      steps.push({type:'motion',by:z.hubId,frame:frame(target,z.read==='big-up'?2:-1),tag:readTag,
        focus:[z.hubId],min:210,max:560,zonePhase:'read'});
    } else steps.push({...beat,frame:frame(target),tag:z.read==='big-up'?'直塞底线':'横传弱侧',
      focus:[beat.to],min:180,max:500,zonePhase:'finish'});
  }
  // 守的是区域，不是复制进攻五人的目标。只有实际参与补位的人移动到相应位置。
  const base={ [z.anchorId]:[44,0],[z.wingId]:[70,75],[z.lowId]:[66,-68],[z.topId]:[144,-40],[z.cornerId]:[145,48] };
  function defense(id,phase) {
    if (phase==='loss' && id===(z.loss==='entry'?z.topId:z.coverId)) return z.loss==='entry'?[154,-57]:[100,8];
    if (phase==='read'||phase==='finish'||(phase==='loss' && z.loss!=='entry')) {
      if (id===z.helperId) return z.read==='big-up' ? [89,-4] : [92,13];
      if (id===z.coverId) return z.read==='big-up'?[48,-42]:z.read==='wing-in'?[112,66]:[130,-22];
    }
    return base[id];
  }
  return {setup:frame(setup),steps,finish:target[z.read==='big-up'?2:z.read==='wing-in'?3:1],defense};
}

// 保留招牌的姿态和节奏，不让通用近筐终结把罚球线接投变成扣篮，也不把弱侧接球搬回弧顶。
export function zoneFinish(shot) {
  if (!shot.zoneRead || !shot.finish || shot.ft) return;
  shot.spot=shot.finish;
  shot.quick=false;
  if (shot.zoneRead.read!=='big-up') shot.kind='jump';
  if (shot.finishMotion?.drift) shot.finishMotion={...shot.finishMotion,drift:shot.kind==='jump'?0:Math.min(20,shot.finishMotion.drift)};
}
