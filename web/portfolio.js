import {query} from './api.js';
import {bar,button,card,el,h,list,money,p} from './dom.js';

const sign=value=>(value>0?'+'+value:String(value));

function counts(block,targetAdjusted) {
  const parts=['共同点位 '+sign(block.continuing.difference),
    '新纳入 +'+block.entered.current,'已退出原基数 '+block.exited.prior];
  if(targetAdjusted) parts.push('目标调整折算 '+sign(targetAdjusted));
  return parts.join(' · ');
}

function continuingRows(points) {
  return points.map(point=>[h(4,point.title),
    p('两期达标 '+point.prior+' → '+point.current+'（'+sign(point.difference)+'）'
      +(point.target!==point.currentTarget?' · 目标 '+point.target+' → '+point.currentTarget:''),
      {'data-continuing':point.id}),
    p('确认值 '+point.completedPrior+' → '+point.completedCurrent+' '+point.unit,{class:'muted'})]);
}

function enteredRows(points) {
  return points.map(point=>[h(4,point.title),
    p('本期新纳入 · 达标 '+(point.current?'是':'否')+' · 目标 '+point.target+' '+point.unit,
      {'data-entered':point.id}),
    p('确认值 '+point.completed+' '+point.unit,{class:'muted'})]);
}

function exitedRows(points) {
  return points.map(point=>[h(4,point.title),
    p('上期达标 '+point.prior+' · 上期确认 '+point.completed+' '+point.unit+' 计入原基数',
      {'data-exited':point.id})]);
}

function breakdown(block,attrs={}) {
  const continuing=block.continuing.points??[];
  const entered=block.entered.points??[];
  const exited=block.exited.points??[];
  return card(h(3,'跨期同口径拆分',attrs),
    p('上期总达标 '+block.prior+' → 本期总达标 '+block.current
      +'（净变化 '+sign(block.difference)+'）'),
    p(counts(block,block.targetAdjusted),{class:'muted'}),
    h(4,'两期持续在册（同口径）'),
    continuing.length?list(continuingRows(continuing)):p('没有两期都在册的点位。',{class:'muted'}),
    h(4,'本期新纳入点位'),entered.length?list(enteredRows(entered)):p('本期没有新纳入点位。',{class:'muted'}),
    h(4,'上期已退出点位原基数'),exited.length?list(exitedRows(exited)):p('上期没有已退出点位。',{class:'muted'}));
}

function published(data) {
  const released=data.released.map(row=>[
    h(4,row.name),p(row.area+' · 签发 '+row.issued,{class:'muted'}),
    p('覆盖 '+row.covered+' / '+row.totalGoals+' 项 · 工作版 '+row.revision),
    ...(row.withdrawn?.length?[p('本期退出点位 '+row.withdrawn.join('、'),{class:'muted'})]:[]),
  ]);
  const missing=data.missing.map(row=>[
    h(4,row.name),p(row.area+' · 等待报送',{class:'muted'}),
  ]);
  const funds=data.accounts.map(row=>[
    h(4,row.name),
    p('签发范围内额度 '+money(row.limit)),
    p('当期实付净额 '+money(row.net)+' · 期末待支付 '+money(row.held)),
  ]);
  return [
    h(3,data.window.title,{'data-portfolio-period':data.window.id}),
    p('已签发 '+data.counts.released+' / '+data.counts.all+' 个项目'),
    card(h(4,'已签发'),released.length?list(released):p('本期没有已签发的项目。')),
    card(h(4,'待报送'),missing.length?list(missing):p('本期项目均已签发。')),
    card(h(4,'签发范围资金合计'),list(funds)),
  ];
}

export function renderProject(host,data) {
  host.replaceChildren(h(3,data.name+' · 跨期同口径对照',{'data-compare':data.programme}),
    p(data.left+' → '+data.right+' · 上期签发工作版 '+data.prior.revision
      +' · 本期签发工作版 '+data.current.revision,{class:'muted'}),
    breakdown({...data,prior:data.prior.covered,current:data.current.covered,
      difference:data.difference}));
}

export function showPortfolio(host,signal) {
  const content=card();
  let running;
  async function open(period) {
    running?.abort();
    running=new AbortController();
    const active=AbortSignal.any([signal,running.signal]);
    content.textContent='正在读取签发情况…';
    try {
      const value=await query('portfolio/'+period,{signal:active});
      if(!active.aborted) {
        content.replaceChildren(...(period==='compare'?[compareNode(value)]:published(value)));
      }
    } catch(error) {
      if(!active.aborted) content.textContent=error.message;
    }
  }
  const options=[
    ['q3','查看三季度'],
    ['q4','查看四季度'],
    ['compare','比较两期报送'],
  ];
  host.replaceChildren(
    h(2,'片区报送进度',{'data-portfolio':true}),
    bar(...options.map(([id,title])=>button(title,()=>open(id),{'data-portfolio-choice':id}))),
    content,
  );
}

function compareNode(data) {
  const node=el('div',{});
  const rows=data.projects.map(project=>[
    h(4,project.name),
    p('上期达标 '+project.prior+' → 本期达标 '+project.current+'（'+sign(project.difference)+'）'),
    p(counts(project,project.targetAdjusted),{class:'muted','data-blocks':project.id}),
    h(4,'共同点位'),project.continuing.points.length
      ?list(continuingRows(project.continuing.points)):p('没有两期都在册的点位。',{class:'muted'}),
    h(4,'本期新纳入'),project.entered.points.length
      ?list(enteredRows(project.entered.points)):p('本期没有新纳入点位。',{class:'muted'}),
    h(4,'上期已退出'),project.exited.points.length
      ?list(exitedRows(project.exited.points)):p('上期没有已退出点位。',{class:'muted'}),
  ]);
  node.append(h(3,data.left+'对照'+data.right,{'data-portfolio-compare':true}),
    card(h(4,'片区合计'),
      p('两期总达标 '+data.totals.prior+' → '+data.totals.current
        +'（'+sign(data.totals.difference)+'）'),
      p(counts({continuing:data.totals.continuing,
        entered:{current:data.totals.entered.current},
        exited:{prior:data.totals.exited.prior}},data.totals.targetAdjusted),{class:'muted'})),
    rows.length?list(rows):p('两期暂无共同已签发项目。'),
    card(h(4,'仅本期签发'),p(data.newReports.join('、')||'无')),
    card(h(4,'仅上期签发'),p(data.absent.join('、')||'无')));
  return node;
}

