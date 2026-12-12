import {goal,workDay} from '../evidence/programmes.js';
import {identifier,integer,requireThat,text} from '../review/rules.js';

export function balances(plan,events,through='9999-12-31',limits) {
  const funds=new Set([...Object.keys(plan.funds),...Object.keys(limits??{})]);
  const entries=new Map([...funds].map(fund=>{
    const limit=limits?.[fund]??plan.funds[fund]??0;
    return [fund,{fund,limit,held:0,paid:0,released:0,returned:0,free:limit}];
  }));
  for (const event of events) {
    if(!event.fund||event.day>=through) continue;
    const account=entries.get(event.fund);
    if(!account) continue;
    if(event.kind==='commit') account.held+=event.cents;
    if(event.kind==='pay') {
      account.held-=event.cents;
      account.paid+=event.cents;
    }
    if(event.kind==='release') {
      account.held-=event.cents;
      account.released+=event.cents;
    }
    if(event.kind==='return') {
      account.paid-=event.cents;
      account.returned+=event.cents;
    }
    account.free=account.limit-account.held-account.paid;
  }
  return [...entries.values()];
}

export function obligations(events) {
  const entries=new Map();
  for(const row of events) {
    if (!row.order) continue;
    if(row.kind==='commit') entries.set(row.order,{
      order:row.order,goal:row.goal,day:row.day,fund:row.fund,held:row.cents,paid:0,lastDay:row.day,
    });
    else {
      const item=entries.get(row.order);
      if(!item) continue;
      if(row.kind==='pay') {
        item.held-=row.cents;
        item.paid+=row.cents;
      }
      if(row.kind==='release') item.held-=row.cents;
      if(row.kind==='return') item.paid-=row.cents;
      item.lastDay=row.day;
    }
  }
  return entries;
}

export function outgoing(plan,events,kind,input,today,scope) {
  const order=identifier(input.order,'资金单');
  const existing=obligations(events).get(order);
  const day=workDay(plan,input.day,today);
  const cents=integer(input.cents,1,99999999,'金额');
  const note=text(input.note,'资金用途');
  if(kind==='commit') {
    requireThat(!existing,'duplicate_order','资金单已登记');
    const item=scope?.goal(input.goal)??goal(plan,input.goal);
    requireThat(item,'goal','找不到该成果项',404);
    if(scope) requireThat(scope.active(item,day),'scope','发生日期不在该点位的有效示范范围内',422,{
      from:item.from,through:item.through,
    });
    const limits=scope?.limitsAt('9999-12-31');
    const account=balances(plan,events,'9999-12-31',limits).find(row=>row.fund===item.fund);
    requireThat(account,'fund','找不到该资金来源',404);
    requireThat(cents<=account.free,'balance','剩余资金额度不足',409,{available:account.free});
    return {kind,order,day,cents,note,goal:item.id,fund:item.fund};
  }
  requireThat(existing,'missing_order','找不到该资金单',404);
  requireThat(day>=existing.lastDay,'order_date','资金动作日期早于该单的上一步',422);
  if(scope&&kind==='pay') {
    const item=scope.goal(existing.goal);
    requireThat(item,'goal','找不到该成果项',404);
    requireThat(scope.active(item,day),'scope','退出生效日及之后的期后支付不能办理',422,{
      through:item.through,
    });
  }
  const maximum=kind==='return'?existing.paid:existing.held;
  requireThat(cents<=maximum,'order_balance','资金单剩余可办理金额不足',409,{available:maximum});
  return {kind,order,day,cents,note,goal:existing.goal,fund:existing.fund};
}

export function inWindow(events,from,through) {
  return events.filter(row=>row.fund&&row.day>=from&&row.day<through);
}
