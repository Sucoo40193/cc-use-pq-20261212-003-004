import {bar,button,card,field,form,h,input,list,p,select} from './dom.js';

const roleNames={works:'建设组',service:'服务组',audit:'核证组'};
const fundNames={public:'公共专项',partner:'协作配套'};

function pointState(point) {
  if(point.exitDay) return '已于 '+point.exitDay+' 退出示范范围';
  if(!point.base) return '自 '+point.from+' 纳入示范范围';
  return '持续在册';
}

export async function render(host,head,task) {
  const active=head.goals.filter(point=>!point.exitDay);
  const exited=head.goals.filter(point=>point.exitDay);
  const rows=head.goals.map(point=>[h(4,point.title),
    p(point.id+' · 目标 '+point.target+' '+point.unit+' · '+pointState(point),
      {'data-point':point.id,class:point.exitDay?'muted':''})]);
  const exitOptions=[{id:'',title:'不调整点位'}].concat(active.map(point=>({id:point.id,title:point.title})));
  const goalOptions=active.map(point=>({id:point.id,title:point.title}));
  const fundOptions=Object.keys(head.scope?.limits??{}).map(fund=>({id:fund,title:fundNames[fund]??fund}));
  const entry=form(values=>{
    const change={effective:values.effective,note:values.note};
    if(values.exit) change.exits=[{id:values.exit,day:values.effective}];
    if(values.enterId) change.enters=[{id:values.enterId,title:values.enterTitle,unit:values.enterUnit,
      target:Number(values.enterTarget),assignee:values.enterRole,fund:values.enterFund,
      day:values.effective}];
    if(values.targetGoal&&values.targetValue!=='') change.targets=[{id:values.targetGoal,
      value:Number(values.targetValue),day:values.effective}];
    if(values.fund&&values.limit!=='') change.limits=[{fund:values.fund,
      limit:Number(values.limit),day:values.effective}];
    return task.submit('scope',change);
  },'登记点位范围变更','data-scope',
    field('生效日期',input('effective',{type:'date',value:'2026-10-01'})),
    field('退出点位',select('exit',exitOptions)),
    field('新点位编号',input('enterId',{pattern:'[a-z][a-z0-9-]*',maxlength:44,required:false})),
    field('新点位名称',input('enterTitle',{maxlength:100,required:false})),
    field('计量单位',input('enterUnit',{maxlength:20,value:'组',required:false})),
    field('目标量',input('enterTarget',{type:'number',min:0,max:1000000,required:false})),
    field('执行组',select('enterRole',Object.entries(roleNames).map(([id,title])=>({id,title})))),
    field('资金来源',select('enterFund',fundOptions)),
    field('目标调整到',select('targetGoal',[{id:'',title:'不调整目标'}].concat(goalOptions))),
    field('新目标量',input('targetValue',{type:'number',min:0,max:1000000,required:false})),
    field('额度调整到（分）',select('fund',[{id:'',title:'不调整额度'}].concat(fundOptions))),
    field('新预算额度（分）',input('limit',{type:'number',min:0,max:999999999,required:false})),
    field('变更说明',input('note',{maxlength:100,value:'四季度片区联审范围调整'})));
  const history=(head.scope?.changes??[]).map(change=>[
    h(4,change.day+' · 工作版 '+change.sequence),p(change.note,{class:'muted'})]);
  host.replaceChildren(h(3,'点位范围',{'data-scope-view':true}),
    p('当前有效点位 '+active.length+' 个 · 已退出 '+exited.length+' 个',{class:'muted'}),
    list(rows),card(h(3,'登记范围变更'),entry),
    h(3,'变更历史'),history.length?list(history):p('尚未登记范围变更。'));
}
