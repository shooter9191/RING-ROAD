import { simulate, setClutchPlay, CLUTCH_PLAY_BY_ID } from './engine.js';
import { supportedPractice, watchPractice, takePracticeResult } from './practice-capture.js';

// 只调用球权引擎。没有结算、存档、联网、成就或王朝状态的入口。
function replay(t, play, shooterId) {
  if (!supportedPractice(t)) return null;
  const g=structuredClone(t.state);
  if(play!=='original') {
    if(!CLUTCH_PLAY_BY_ID[play] || !g.onCourt.us.includes(shooterId))return null;
    setClutchPlay(g,play,shooterId);
  }
  watchPractice(g,t.state.box);
  simulate(g,{stopAtClutch:false,maxPossessions:1});
  return takePracticeResult(g) || null;
}

export function rehearsePossession(t, play='original', shooterId=null) {
  if(!supportedPractice(t))return null;
  try {
    // 只接受能精确复现原球的引擎和输入；不以备用随机数或推演数据补洞。
    const original=replay(t,'original',null);
    if(!original || JSON.stringify(original)!==JSON.stringify(t.actual))return null;
    return play==='original'?original:replay(t,play,shooterId);
  } catch {return null;}
}
