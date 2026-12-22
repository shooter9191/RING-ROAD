// 王朝画报：这一栏只用来读。看战报沿用社媒已有入口，打开/折起不发帖、不领资源。
import { el } from './dom.js';

function appendSource(host, item, openRecap) {
  if (!item.recapId || typeof openRecap!=='function') return;
  host.append(el('button.btn.btn-ghost.btn-sm',{
    type:'button',text:'看这场技术统计','aria-label':item.title+'：看这场技术统计',onclick:()=>openRecap(item.recapId),
  }));
}

export function season15SocialNote(view, openRecap) {
  if (!view) return null;
  const page = el('details.soc-recap-card.season15-social-note', {
    'data-theme':'paper', 'aria-label':'本季连载 · '+view.main.title,
  });
  const title = el('span.soc-recap-summary-copy');
  title.append(el('small.soc-recap-kicker',{text:'本季连载 · 第 '+view.year+' 季'}),
    el('strong',{text:view.main.title}));
  page.append(el('summary',{},[title,el('span.soc-recap-kicker',{text:view.stage.label})]));
  const body=el('div.soc-recap-body');
  body.append(el('p',{text:view.main.detail}));
  appendSource(body,view.main,openRecap);
  if (view.next) body.append(el('p',{text:'下一场：'+view.next.detail}));
  for (const h of view.highlights) {
    const entry=el('div',{},[el('strong',{text:h.title}),el('p',{text:h.detail})]);
    appendSource(entry,h,openRecap);
    body.append(entry);
  }
  if (view.hooks.length) {
    const list=el('ul');
    for (const h of view.hooks) list.append(el('li',{text:h.detail}));
    body.append(el('div',{},[el('strong',{text:'下季还有什么可看'}),list]));
  }
  page.append(body); return page;
}
