// Compare ownership + contract facts, not seat/ratings: rotation placement and rookie development
// can change without a new contract. Draft rights are not a signed roster seat.
export function matchesSummerMovements(f,log,after){
 if(!f.before)return true; // Historical first migration has no verified starting inventory.
 if(!Array.isArray(after)||!Array.isArray(log))return false;
 const ids=new Set(f.before.map(t=>t.id)),signed=new Map(),pending=new Map();
 for(const t of f.before)for(const p of t.players)signed.set(p.cardId,{owner:t.id,c:p});
 const has=(o,k)=>Object.hasOwn(o,k);
 const eq=(p,q)=>p.personId===q.personId&&p.salary10===q.salary10&&p.start===q.start&&p.end===q.end&&
   (!(has(p,'term')&&has(q,'term'))||p.term===q.term);
 const move=(a,id)=>{
  if(!id||typeof a.personId!=='string')return false;
  if(ids.has(a.from)){const prior=signed.get(id);if(!prior||prior.owner!==a.from||prior.c.personId!==a.personId)return false;
    for(const k of ['salary10','start','end','term'])if(has(a,k)&&has(prior.c,k)&&a[k]!==prior.c[k])return false;
    signed.delete(id);
  }
  if(ids.has(a.to)){
    if(signed.has(id)||!Number.isSafeInteger(a.salary10)||a.salary10<0||!Number.isSafeInteger(a.end)||a.end<f.season||
       !(a.start===null||Number.isSafeInteger(a.start)&&a.start<=f.season)||!Number.isSafeInteger(a.term)||a.term<1)return false;
    signed.set(id,{owner:a.to,c:a});
  }return true;
 };
 const through=f.endSequence??log.length;
 for(let i=f.startSequence-1;i<through;i++){
  const e=log[i];if(!e||e.sequence!==i+1||e.season!==f.season)return false;
  if(e.kind==='trade'||e.kind==='ai-trade'){
   if(!Array.isArray(e.out)||!Array.isArray(e.in))return false;
   if(e.kind==='trade'&&(e.from!=='me'||e.to!==e.teamId||!ids.has(e.to)))return false;
   for(const [assets,from,to] of [[e.out,e.from,e.to],[e.in,e.to,e.from]])for(const a of assets){
    if(!a||a.from!==from||a.to!==to||!['player','pick'].includes(a.kind))return false;
    if(a.kind==='player'&&!move(a,a.id))return false;
   }
  }else if(ids.has(e.from)||ids.has(e.to)){
   const id=e.cardId;
   if(e.kind==='draft'){if(!ids.has(e.to)||e.from!=='draft'||pending.has(id)||signed.has(id))return false;pending.set(id,e.to);}
   else if(e.kind==='rights-release'){if(pending.get(id)!==e.from||e.to!=='fa')return false;pending.delete(id);}
   else if(e.kind==='sign'&&e.from==='draft-rights'){
    if(pending.get(id)!==e.to)return false;pending.delete(id);if(!move(e,id))return false;
   }else if(['expire','release','retire'].includes(e.kind)){
    if(!ids.has(e.from)||e.to!==(e.kind==='retire'?'retired':'fa')||!move(e,id))return false;
   }else if(['fa-sign','summer-sign','replacement'].includes(e.kind)){
    if(e.from!=='fa'||!ids.has(e.to)||!move(e,id))return false;
   }else return false;
  }
 }
 const remaining=new Map(signed);
 for(const t of after)for(const p of t.players){const q=remaining.get(p.cardId);if(!q||q.owner!==t.id||!eq(q.c,p))return false;remaining.delete(p.cardId);}
 return remaining.size===0&&(f.endSequence===null||pending.size===0);
}
