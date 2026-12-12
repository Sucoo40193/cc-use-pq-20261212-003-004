import {balances} from '../appropriation/ledger.js';
import {roles} from '../evidence/programmes.js';
import {date,identifier,integer,requireThat,text} from './rules.js';

const first='0000-01-01';
const last='9999-12-31';

function list(value) {
  if(value===undefined||value===null) return [];
  return Array.isArray(value)?value:[value];
}
function objectOf(value) {
  return value&&typeof value==='object'&&!Array.isArray(value)?value:{};
}
function pick(...values) {
  return values.find(value=>value!==undefined&&value!==null);
}
function at(log,day) {
  let value=log[0]?.value;
  for(const row of log) if(row.day<=day) value=row.value;
  return value;
}

export function scopeEvents(events,revision=Infinity) {
  return events.filter(row=>row.kind==='scope'&&row.sequence<=revision);
}

export function derive(plan,events,revision=Infinity) {
  const goals=new Map(plan.goals.map(item=>[item.id,{
    id:item.id,title:item.title,unit:item.unit,assignee:item.assignee,fund:item.fund,
    base:true,from:first,through:last,entryDay:null,exitDay:null,
    targets:[{day:first,value:item.target}],
  }]));
  const funds=new Map(Object.entries(plan.funds).map(([fund,limit])=>[
    fund,[{day:first,value:limit}],
  ]));
  const changes=[];
  const exits=[];
  const enters=[];
  const targetChanges=[];
  const limitChanges=[];
  for(const event of scopeEvents(events,revision)) {
    changes.push(event);
    for(const exit of event.exits??[]) {
      const item=goals.get(exit.id);
      if(!item||item.through<=exit.day) continue;
      item.through=exit.day;
      item.exitDay=exit.day;
      exits.push({...exit,sequence:event.sequence});
    }
    for(const entry of event.enters??[]) {
      if(goals.has(entry.id)) continue;
      goals.set(entry.id,{
        id:entry.id,title:entry.title,unit:entry.unit,assignee:entry.assignee,fund:entry.fund,
        base:false,from:entry.day,through:last,entryDay:entry.day,exitDay:null,
        targets:[{day:entry.day,value:entry.target}],
      });
      enters.push({...entry,sequence:event.sequence});
      if(!funds.has(entry.fund)) funds.set(entry.fund,[{day:first,value:0}]);
    }
    for(const change of event.targetChanges??[]) {
      const item=goals.get(change.id);
      if(!item) continue;
      item.targets.push({day:change.day,value:change.target});
      item.targets.sort((left,right)=>left.day.localeCompare(right.day));
      targetChanges.push({...change,sequence:event.sequence});
    }
    for(const change of event.limitChanges??[]) {
      const log=funds.get(change.fund)??[{day:first,value:0}];
      log.push({day:change.day,value:change.limit});
      log.sort((left,right)=>left.day.localeCompare(right.day));
      funds.set(change.fund,log);
      limitChanges.push({...change,sequence:event.sequence});
    }
  }
  const rows=[...goals.values()];
  const targetAt=(item,day)=>at(item.targets,day)??0;
  const fundAt=(fund,day)=>at(funds.get(fund)??[{day:first,value:0}],day)??0;
  const active=(item,day)=>item.from<=day&&day<item.through;
  const scope={
    plan,goals:rows,changes,exits,enters,targetChanges,limitChanges,targetAt,fundAt,active,
    inWindow(window) {
      const selected=[];
      for(const item of rows) {
        const from=item.from>window.from?item.from:window.from;
        const through=item.through<window.through?item.through:window.through;
        if(from<through) selected.push({...item,from,through,target:targetAt(item,from)});
      }
      return selected;
    },
    goal:id=>goals.get(id),
    covers:id=>Boolean(goals.get(id)),
    targetFor:(id,day)=>targetAt(goals.get(id),day),
    windowTargets(window) {
      return new Map(scope.inWindow(window).map(item=>[item.id,{
        from:item.from,through:item.through,target:item.target,
      }]));
    },
    limitsAt:(day)=>Object.fromEntries([...funds].map(([fund,log])=>[fund,at(log,day)])),
  };
  return scope;
}

function changesFrom(effective) {
  const rows=[];
  function apply(value,delta,targetOf) {
    if(value===undefined||value===null) return;
    if(Array.isArray(value)) {
      for(const entry of value) {
        const raw=objectOf(entry);
        const id=targetOf(raw);
        if(id===undefined) continue;
        const absolute=pick(raw.limit,raw.budget,raw.value,raw.to,raw.target);
        const change=pick(raw.delta,raw.change,raw.adjust,raw.by);
        const subtract=delta||(absolute===undefined&&change!==undefined);
        rows.push({id,value:subtract?change:absolute,subtract,
          day:pick(raw.day,raw.effective,raw.from,effective)});
      }
      return;
    }
    if(typeof value==='object') {
      for(const [id,amount] of Object.entries(value)) {
        rows.push({id,value:amount,subtract:delta,day:effective});
      }
    }
  }
  return {rows,apply};
}

function exitsOf(input,effective) {
  const source=pick(input.exits,input.exit,input.removed,input.remove,input.retire);
  return list(source).map(raw=>{
    if(typeof raw==='string') return {id:raw,day:effective};
    const entry=objectOf(raw);
    return {
      id:pick(entry.id,entry.goal,entry.site,entry.code),
      day:pick(entry.day,entry.effective,entry.from,entry.through,effective),
    };
  });
}

function entersOf(input,effective) {
  const source=pick(input.enters,input.enter,input.included,input.include,input.additions,input.add);
  return list(source).map(raw=>{
    const entry=objectOf(raw);
    return {
      id:pick(entry.id,entry.goal,entry.site),
      title:pick(entry.title,entry.name,entry.label),
      unit:pick(entry.unit,entry.measure,'项'),
      target:pick(entry.target,entry.amount,entry.quantity),
      assignee:pick(entry.assignee,entry.role,entry.group),
      fund:pick(entry.fund,entry.source,entry.budget),
      day:pick(entry.day,entry.effective,entry.from,effective),
    };
  });
}

function accountMap(plan,history) {
  return new Map(balances(plan,history).map(row=>[row.fund,row]));
}

export function draftScope(plan,history,input,today) {
  const effective=date(pick(input.effective,input.day,input.from));
  requireThat(plan.intake<=effective&&effective<=today,'day','发生日期早于项目启用或晚于当前日期',422);
  const derived=derive(plan,history);

  const exits=[];
  const seen=new Set();
  for(const raw of exitsOf(input,effective)) {
    const id=identifier(raw.id,'点位');
    requireThat(!seen.has(id),'duplicate_exit','不能重复退出同一点位',409);
    seen.add(id);
    const item=derived.goal(id);
    requireThat(item,'goal','找不到该成果项',404);
    requireThat(!(item.exitDay&&item.through<last),'duplicate_exit','该点位已经退出示范范围',409);
    const day=date(raw.day);
    requireThat(day>=item.from,'scope','退出生效日早于该点位的纳入日期',422);
    requireThat(item.entryDay===null||item.entryDay<day,'scope','退出生效日必须晚于该点位的纳入日期',422);
    requireThat(day<=today,'day','发生日期早于项目启用或晚于当前日期',422);
    exits.push({id,day});
  }

  const enters=[];
  for(const raw of entersOf(input,effective)) {
    const id=identifier(raw.id,'点位');
    requireThat(!derived.covers(id),'exists','该点位编号已存在',409);
    requireThat(!exits.some(row=>row.id===id),'exists','同一点位不能同时退出并纳入',409);
    const day=date(raw.day);
    requireThat(plan.intake<=day&&day<=today,'day','纳入日期早于项目启用或晚于当前日期',422);
    const target=integer(raw.target,0,1000000,'有效目标');
    const title=text(raw.title,'点位名称');
    const unit=text(raw.unit,'计量单位',20);
    const assignee=text(raw.assignee,'执行组',20);
    requireThat(Object.hasOwn(roles,assignee),'wrong_role','执行组不存在',422);
    const fund=text(raw.fund,'资金来源',20);
    requireThat(Object.hasOwn(plan.funds,fund),'fund','找不到该资金来源',404);
    enters.push({id,title,unit,target,assignee,fund,day});
  }

  const targetChanges=[];
  const goalChanges=changesFrom(effective);
  goalChanges.apply(input.targets,false,row=>pick(row.id,row.goal,row.site));
  goalChanges.apply(input.targetChanges,false,row=>pick(row.id,row.goal,row.site));
  goalChanges.apply(input.targetAdjust,true,row=>pick(row.id,row.goal,row.site));
  goalChanges.apply(input.goalChanges,false,row=>pick(row.id,row.goal,row.site));
  goalChanges.apply(input.target,false,row=>pick(row.id,row.goal,row.site));
  for(const row of goalChanges.rows) {
    const id=identifier(row.id,'成果项');
    const entering=enters.find(entry=>entry.id===id);
    const item=derived.goal(id)??entering;
    requireThat(item,'goal','找不到该成果项',404);
    const exit=exits.find(change=>change.id===id);
    if(exit) requireThat(row.day<exit.day,'scope','退出生效日及之后不能调整目标',422);
    const day=date(row.day);
    if(!derived.covers(id)) {
      requireThat(day>=entering.day,'scope','纳入生效日之前不能调整目标',422);
    }
    const remember=targetChanges.find(change=>change.id===id);
    const base=remember?remember.target:derived.covers(id)?derived.targetFor(id,day):entering.target;
    const target=integer(row.subtract?base+row.value:row.value,0,1000000,'有效目标');
    if(remember) remember.target=target;
    else targetChanges.push({id,target,day});
  }

  const accounts=accountMap(plan,history);
  const limitChanges=[];
  const fundChanges=changesFrom(effective);
  fundChanges.apply(input.funds,false,row=>pick(row.fund,row.id,row.source));
  fundChanges.apply(input.limits,false,row=>pick(row.fund,row.id,row.source));
  fundChanges.apply(input.budget,false,row=>pick(row.fund,row.id,row.source));
  fundChanges.apply(input.fundAdjust,true,row=>pick(row.fund,row.id,row.source));
  fundChanges.apply(input.fundDelta,true,row=>pick(row.fund,row.id,row.source));
  for(const row of fundChanges.rows) {
    const fund=identifier(row.id,'资金');
    const known=Object.hasOwn(plan.funds,fund)||enters.some(entry=>entry.fund===fund);
    requireThat(known,'fund','找不到该资金来源',404);
    const account=accounts.get(fund)??{paid:0,held:0};
    const committed=account.paid+account.held;
    const current=derived.fundAt(fund,row.day);
    const limit=integer(row.subtract?current+row.value:row.value,0,999999999,'预算额度');
    requireThat(limit>=committed,'budget','调整后预算低于累计净实付与未解除待付承诺之和',409,
      {minimum:committed});
    const known2=limitChanges.find(change=>change.fund===fund);
    if(known2) known2.limit=limit;
    else limitChanges.push({fund,limit,day:date(row.day)});
  }

  requireThat(exits.length||enters.length||targetChanges.length||limitChanges.length,
    'scope_empty','范围变更没有需要登记的调整',422);
  return {kind:'scope',day:effective,exits,enters,targetChanges,limitChanges,
    note:text(pick(input.note,'项目点位范围变更'),'变更说明')};
}
