import {rankFormat,rankTag} from './rank-format.js';
// 表演赛结束弹窗：只有实际收到服务器回执，才显示已上传。
import { allowsOnlineForFormat } from '../sim/season-format.js';
import { el, modal } from './dom.js';
import { submitRecord } from './online.js';
import { teamLabel } from './player.js';

export function showExhibitionResult(c, won) {
  const g = c.game;
  const margin = g.score.us - g.score.them;
  const body = el('div');
  if (c.dynastyDuel) {
    body.append(el('p',{text:`本季阵容 ${g.score.us} - ${g.score.them} 第 ${c.exhibition.seasonNo} 季阵容`}),
      el('p',{text:'本机表演赛结束。赛程、伤病、球员统计和排行榜都没有变化。'}));
    return modal({title:'跨代对抗 · 终场',body,dismissible:false,
      actions:[{label:'回到赛季',kind:'btn-primary',onClick:()=>c.app.go('season')}]});
  }
  body.append(
    el('p', { text: `${won ? '你打赢了' : '你输给了'}「${c.exhibition.name || '挑战王朝'}」的最强赛季阵容。` }),
    el('p', { text: `比分 ${g.score.us} - ${g.score.them}（${margin >= 0 ? '+' : ''}${margin}）` }),
    el('p', { text: '表演赛不计入赛季战绩。', style: { color: '#949aa1' } }),
  );
  const status = el('p', { role: 'status', 'aria-live': 'polite' });
  const retry = el('button.btn.btn-outline.btn-sm', { text: '重试上传' });
  retry.hidden = true;
  retry.style.display = 'none';
  let posting = false;
  const submit = async () => {
    if (posting) return;
    posting = true;
    retry.disabled = true;
    retry.hidden = true;
    retry.style.display = 'none';
    status.textContent = '战绩上传中…';
    let res;
    try {
      res = await submitRecord({
        ...rankTag(c.run),
        teamId: c.exhibition.id,
        teamName: c.exhibition.name,
        by: teamLabel(c.run),
        lineName: c.lineName || '当前阵容',
        margin,
        us: g.score.us,
        them: g.score.them,
        paper: Math.round(c.profile.overall),
      });
    } catch {
      res = { ok: false, msg: '暂时无法提交' };
    } finally {
      posting = false;
      retry.disabled = false;
    }
    if (res.ok) status.textContent = '战绩已记到它名下。';
    else {
      status.textContent = `战绩未提交（${res.msg || '网络不可用'}），可以重试。`;
      retry.hidden = false;
      retry.style.display = '';
    }
  };
  retry.addEventListener('click', submit);
  const eligible = won && allowsOnlineForFormat(c.run) && rankFormat(c.run)===(c.exhibition.competitionFormat||'legacy10');
  if (eligible) body.append(status, retry);
  else if (won) body.append(el('p', { text: '实验表演赛，仅本机显示，不上传战绩。' }));
  const dialog = modal({
    title: won ? '挑战成功' : '挑战失败',
    body,
    actions: [{ label: '回挑战殿堂', kind: 'btn-primary', onClick: () => c.app.go('challenge') }],
    dismissible: false,
  });
  // 返回 promise 便于调用方/回归等待真实提交；弹窗允许玩家先回挑战殿堂。
  if (eligible) dialog.upload = submit();
  return dialog;
}
