import {goal,workDay} from '../evidence/programmes.js';
import {identifier,integer,requireThat,text} from '../review/rules.js';

export function latest(events,limit=Infinity) {
  const available=new Map();
  for (const event of events) {
    if (event.sequence>limit) break;
    if (event.kind==='report'||event.kind==='correct'||event.kind==='void') {
      available.set(event.proof,event);
    }
  }
  return [...available.values()];
}

export function draftEntry(plan,history,kind,input,today,scope) {
  const proof=identifier(input.proof,'凭证');
  const prior=latest(history).find(row=>row.proof===proof);
  if(kind==='report') requireThat(!prior,'exists','该凭证编号已使用');
  else {
    requireThat(prior && prior.kind!=='void','missing','没有可更正的现行凭证',404);
    requireThat(input.expected===prior.sequence,'stale_proof','该凭证已经更新',409,{sequence:prior.sequence});
  }
  if(kind==='void') return {...prior,kind,previous:prior.sequence,note:text(input.note,'作废说明')};
  const scoped=scope?.goal(input.goal);
  const target=scope?scoped:goal(plan,input.goal);
  requireThat(target,'goal','找不到该成果项',404);
  requireThat(input.role===target.assignee,'wrong_role','只有该成果的核对组才能提交',422);
  const day=workDay(plan,input.day,today);
  if(scope) {
    if(kind==='report') {
      requireThat(scoped.from<=day&&day<scoped.through,'scope','该成果点位在发生日期不在示范范围内',422,
        {from:scoped.from,through:scoped.through});
    } else {
      requireThat(day>=scoped.from,'scope','纳入生效日之前的成果不能登记',422,{from:scoped.from});
      requireThat(day<scoped.through,'scope','退出生效日及之后的成果不能登记',422,{through:scoped.through});
    }
  }
  const ceiling=scope?scope.targetAt(scoped,day):target.target;
  const amount=integer(input.amount,1,ceiling*2,'成果数量');
  const note=text(input.note,'查验说明');
  return {kind,proof,goal:target.id,role:target.assignee,day,amount,note,previous:prior?.sequence??null};
}

export function proofHistory(history,proof) {
  const id=identifier(proof,'凭证');
  const matches=history.filter(event=>event.proof===id);
  requireThat(matches.length,'missing','找不到该凭证',404);
  return matches;
}

export function byGoal(events,window,cutoff) {
  const active=latest(events,cutoff);
  const items=new Map();
  for(const entry of active) {
    if(entry.kind==='void'||entry.day<window.from||entry.day>=window.through) continue;
    const collection=items.get(entry.goal)??[];
    collection.push(entry);
    items.set(entry.goal,collection);
  }
  return items;
}
