import {bar,button,card,el,h,list,money,p} from './dom.js';

function presentation(data,attrs) {
  const goals=data.goals.map(row=>[h(4,row.title),
    p(row.completed+' / '+row.target+' '+row.unit),
    p('期间净支付 '+money(row.paid)),
    p('凭证 '+(row.proof.join('、')||'无'),{class:'muted'})]);
  const accounts=data.accounts.map(row=>[h(4,row.name),
    p('期内净支付 '+money(row.periodPaid)+' · 累计已付 '+money(row.paid)),
    p('期末待付 '+money(row.held)+' · 剩余 '+money(row.free))]);
  const attention=data.attention.map(row=>[h(4,row.title),p(row.text,{class:'error'})]);
  const withdrawn=(data.scope?.withdrawn??[]).map(row=>[h(4,row.title),
    p('本期中途退出示范 · 退出前确认 '+row.completed+' / '+row.target+' '+row.unit,{class:'muted'}),
    p('凭证 '+(row.proof.join('、')||'无'),{class:'muted'})]);
  return card(h(3,data.window.title,attrs),p('依据工作版 '+data.revision),
    ...(data.issued?[p('正式签发 '+data.issued)]:[]),
    h(4,'实际成果'),list(goals),h(4,'资金变化'),list(accounts),
    ...(withdrawn.length?[h(4,'本期退出点位'),list(withdrawn)]:[]),
    h(4,'需要复核'),attention.length?list(attention):p('本期暂无复核提示。'));
}

export async function render(host,head,task) {
  const detail=card();
  let selected;
  async function view(window,kind) {
    selected?.abort();
    const current=new AbortController();
    selected=current;
    const signal=AbortSignal.any([task.signal,current.signal]);
    detail.textContent='正在汇总期间明细…';
    try {
      if(kind==='difference') {
        const [data,module]=await Promise.all([
          task.query('difference/'+window.id,signal),import('./reconcile.js'),
        ]);
        if(!signal.aborted) module.renderDifference(detail,data);
        return;
      }
      if(kind==='compare') {
        const [data,module]=await Promise.all([
          task.query('compare/'+window.id,signal),import('./portfolio.js'),
        ]);
        if(!signal.aborted) module.renderProject(detail,data);
        return;
      }
      const data=await task.query(kind+'/'+window.id,signal);
      if(signal.aborted) return;
      const content=presentation(data,{['data-'+kind]:window.id});
      if(kind==='preview'&&!head.issued.includes(window.id)) {
        content.append(bar(button('签发本期记录',()=>task.submit('issue',{period:window.id}),{
          'data-issue':window.id,
        })));
      }
      if(kind==='report') content.append(bar(el('a',{
        href:'/api/programme/'+head.id+'/report/'+window.id+'.txt',download:true,
      },'下载正式记录')));
      detail.replaceChildren(content);
    } catch(error) {
      if(!signal.aborted) detail.textContent=error.message;
    }
  }
  const records=head.periods.map(window=>card(h(3,window.title),p(window.from+' 至 '+window.through+' 前'),
    bar(button('查看当期汇总',()=>view(window,'preview'),{'data-period':window.id}),
      button('打开正式记录',()=>view(window,'report'),{'data-issued':window.id,disabled:!head.issued.includes(window.id)}),
      button('查看签发后差异',()=>view(window,'difference'),{'data-delta':window.id,disabled:!head.issued.includes(window.id)}))));
  if(head.issued.includes(head.periods[0].id)&&head.issued.includes(head.periods[1].id)) {
    records.push(card(h(3,'跨期同口径对照'),p('两期均已签发，可拆分范围调整与真实执行。'),
      bar(button('查看两期对照',()=>view(head.periods[1],'compare'),{'data-compare-point':true}))));
  }
  host.replaceChildren(h(3,'期间核对',{'data-periods':true}),...records,detail);
}
