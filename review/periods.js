import {byGoal} from '../evidence/journal.js';
import {fundNames,period} from '../evidence/programmes.js';
import {balances,inWindow} from '../appropriation/ledger.js';
import {derive} from './scope.js';
import {requireThat} from './rules.js';

function sum(rows,kind) {
  return rows.reduce((total,row)=>{
    if(kind==='pay') return total+(row.kind==='pay'?row.cents:row.kind==='return'?-row.cents:0);
    return total+(row.kind==='pay'?row.cents:0);
  },0);
}

export function projection(plan,events,window,revision) {
  const scoped=events.filter(row=>row.sequence<=revision);
  const scope=derive(plan,scoped,revision);
  const groups=byGoal(scoped,window,revision);
  const spending=inWindow(scoped,window.from,window.through);
  const current=scope.inWindow(window);
  const effective=current.filter(item=>item.through>=window.through);
  const departed=current.filter(item=>item.through<window.through);
  const active=new Set(effective.map(item=>item.id));
  const goals=effective.map(item=>{
    const proof=(groups.get(item.id)??[]).filter(row=>row.day>=item.from&&row.day<item.through);
    const completed=proof.reduce((a,b)=>a+b.amount,0);
    const related=spending.filter(row=>row.goal===item.id);
    const paid=sum(related,'pay');
    const target=scope.targetFor(item.id,item.through<window.through?item.through:window.through);
    return {id:item.id,title:item.title,unit:item.unit,target,completed,paid,
      from:item.from,through:item.through,entered:item.from>window.from,
      proof:proof.map(row=>row.proof)};
  });
  const attention=[];
  for(const row of goals) {
    if(!row.proof.length && row.paid>0) {
      attention.push({
        goal:row.id,title:row.title,reason:'payment_without_proof',
        text:'本期有净支付，尚未登记成果凭证',
      });
    }
    if(row.completed>row.target) {
      attention.push({
        goal:row.id,title:row.title,reason:'above_target',
        text:'核对确认值超过原目标，请复查覆盖范围',
      });
    }
  }
  const starting=balances(plan,scoped,window.from,scope.limitsAt(window.from));
  const ending=balances(plan,scoped,window.through,scope.limitsAt(window.through));
  const accounts=ending.map((row,index)=>({...row,name:fundNames[row.fund]??row.fund,
    periodPaid:row.paid-starting[index].paid,periodHeld:row.held-starting[index].held,
  }));
  const withdrawn=departed.map(item=>{
    const proof=(groups.get(item.id)??[]).filter(row=>row.day>=item.from&&row.day<item.through);
    return {id:item.id,title:item.title,unit:item.unit,through:item.through,
      target:scope.targetFor(item.id,item.through),
      completed:proof.reduce((total,row)=>total+row.amount,0),
      proof:proof.map(row=>row.proof)};
  });
  return {programme:plan.id,name:plan.name,window,revision,goals,accounts,attention,
    coverage:goals.filter(row=>row.completed>=row.target).length,
    scope:{active:[...active],entered:goals.filter(row=>row.entered).map(row=>row.id),
      exited:withdrawn.map(row=>row.id),withdrawn,
      adjustments:scope.changes.map(change=>({sequence:change.sequence,day:change.day,
        exits:change.exits,enters:change.enters,targetChanges:change.targetChanges,
        limitChanges:change.limitChanges})),
      limits:scope.limitsAt(window.through),
    }};
}

export function publishReport(plan,events,reportId,revision,today) {
  const window=period(reportId);
  requireThat(today>=window.through,'active_period','本期结束后才能签发',409);
  const report=projection(plan,events,window,revision);
  requireThat(report.goals.some(row=>row.proof.length),'no_evidence','本期没有经登记的成果凭证');
  return {...report,id:reportId,issued:today};
}

export function differences(before,after) {
  requireThat(before.programme===after.programme&&before.window.id===after.window.id,
    'different_period','仅能比较同项目同期间的版本',422);
  const rows=new Map(after.goals.map(row=>[row.id,row]));
  for(const row of before.goals) if(!rows.has(row.id)) rows.set(row.id,row);
  for(const row of after.scope?.withdrawn??[]) if(!rows.has(row.id)) rows.set(row.id,row);
  const scope=new Map((after.scope?.withdrawn??[]).map(row=>[row.id,true]));
  const goals=[...rows.values()].map(row=>{
    const old=before.goals.find(item=>item.id===row.id);
    const now=after.goals.find(item=>item.id===row.id);
    const baseline=old?.completed??0;
    const value=now?.completed??0;
    return {id:row.id,title:row.title,unit:row.unit,
      published:baseline,current:value,change:value-baseline,
      publishedPaid:old?.paid??0,currentPaid:now?.paid??0,paidChange:(now?.paid??0)-(old?.paid??0),
      active:Boolean(now),entered:Boolean(now)&&!old,exited:Boolean(!now&&(old||scope.get(row.id)))};
  });
  const accounts=after.accounts.map(row=>{
    const old=before.accounts.find(item=>item.fund===row.fund);
    return {fund:row.fund,name:row.name,original:old?.periodPaid??0,current:row.periodPaid,
      retained:row.held,available:row.free};
  });
  return {window:after.window.id,programme:before.programme,issued:before.issued,
    initialRevision:before.revision,currentRevision:after.revision,goals,accounts,
    scope:{exited:goals.filter(row=>row.exited).map(row=>row.id),
      entered:goals.filter(row=>row.entered).map(row=>row.id)}};
}

export function printable(report) {
  const heading=[report.name+' · '+report.window.title,
    '数据截止版次 '+report.revision,'签发 '+report.issued,''];
  const lines=report.goals.map(row=>[
    row.title,row.completed+' / '+row.target+' '+row.unit,'期间净支付 '+String(row.paid/100)+' 元',
    '凭证 '+(row.proof.join('、')||'无'),
  ].join(' · '));
  const money=report.accounts.map(row=>[row.name,'额度 '+row.limit/100,'待支付 '+row.held/100,
    '累计实付 '+row.paid/100,'剩余 '+row.free/100].join(' · '));
  return [...heading,...lines,'',...money,''].join('\n');
}
