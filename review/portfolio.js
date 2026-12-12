import {fundNames,period,programmes} from '../evidence/programmes.js';
import {requireThat} from './rules.js';

export function summary(periodId,readReport) {
  const window=period(periodId);
  const missing=[];
  const released=[];
  const funds=Object.keys(fundNames).map(id=>({
    id,name:fundNames[id],paid:0,held:0,limit:0,net:0,
  }));
  for(const plan of programmes) {
    const record=readReport(plan.id,window.id);
    if(!record) {
      missing.push({id:plan.id,name:plan.name,area:plan.area});
      continue;
    }
    for(const account of record.accounts) {
      const target=funds.find(row=>row.id===account.fund);
      if(!target) continue;
      target.limit+=account.limit;
      target.paid+=account.paid;
      target.held+=account.held;
      target.net+=account.periodPaid;
    }
    released.push({
      id:plan.id,name:plan.name,area:plan.area,
      issued:record.issued,covered:record.coverage,
      totalGoals:record.goals.length,revision:record.revision,
      points:record.goals.map(row=>({
        id:row.id,title:row.title,unit:row.unit,target:row.target,completed:row.completed,
        covered:row.completed>=row.target,entered:Boolean(row.entered),exited:Boolean(row.exited),
      })).concat((record.scope?.withdrawn??[]).map(row=>({
        id:row.id,title:row.title,unit:row.unit,target:row.target,completed:row.completed,
        covered:row.completed>=row.target,entered:false,exited:true,
      }))),
      withdrawn:(record.scope?.exited??[]).filter(id=>!record.goals.some(row=>row.id===id)),
    });
  }
  return {
    window,
    released,
    missing,
    counts:{released:released.length,missing:missing.length,all:programmes.length},
    accounts:funds,
  };
}

function coverage(point) {
  return point.covered?1:0;
}

function activePoint(record,id) {
  return (record?.points??[]).some(point=>point.id===id&&!point.exited);
}

// Split a two-period comparison into a like-for-like continuing group, newly
// entered points and points that left the scope after the prior period. Common
// points are measured against the prior target in both periods so target
// adjustments cannot masquerade as execution movement.
export function movement(priorReport,currentReport) {
  const priorPoints=new Map((priorReport?.points??[]).map(point=>[point.id,point]));
  const currentPoints=new Map((currentReport?.points??[]).map(point=>[point.id,point]));
  const continuing=[];
  const entered=[];
  const exited=[];
  for(const [id,point] of currentPoints) {
    const baseline=priorPoints.get(id);
    if(baseline&&!point.exited&&!baseline.exited) {
      const before=coverage(baseline);
      const after=point.completed>=baseline.target?1:0;
      continuing.push({id,title:point.title,unit:point.unit,
        target:baseline.target,currentTarget:point.target,
        completedPrior:baseline.completed,completedCurrent:point.completed,
        prior:before,current:after,difference:after-before});
    } else if(!point.exited) {
      entered.push({id,title:point.title,unit:point.unit,target:point.target,
        current:coverage(point),completed:point.completed});
    }
  }
  for(const [id,point] of priorPoints) {
    if(activePoint(currentReport,id)) continue;
    exited.push({id,title:point.title,unit:point.unit,target:point.target,
      prior:coverage(point),completed:point.completed});
  }
  const block={
    continuing:{prior:0,current:0,difference:0,points:continuing},
    entered:{current:0,points:entered},
    exited:{prior:0,points:exited},
    targetAdjusted:0,
  };
  for(const point of continuing) {
    block.continuing.prior+=point.prior;
    block.continuing.current+=point.current;
  }
  block.continuing.difference=block.continuing.current-block.continuing.prior;
  for(const point of entered) block.entered.current+=point.current;
  for(const point of exited) block.exited.prior+=point.prior;
  block.prior=block.continuing.prior+block.exited.prior;
  block.current=block.continuing.current+block.entered.current;
  block.difference=block.current-block.prior;
  block.targetAdjusted=((currentReport?.covered??block.current)-(priorReport?.covered??block.prior))
    -block.continuing.difference;
  return block;
}

export function compareReports(prior,current,left,right) {
  requireThat(prior&&current,'no_report','两期都需要正式签发的记录',404);
  const block=movement(prior,current);
  return {
    programme:current.id,name:current.name,
    left:left??prior.window?.title??'',right:right??current.window?.title??'',
    prior:{id:prior.id,issued:prior.issued,revision:prior.revision,covered:prior.covered},
    current:{id:current.id,issued:current.issued,revision:current.revision,covered:current.covered},
    ...block,
  };
}

export function comparePeriods(current,prior) {
  requireThat(current.window.id!==prior.window.id,'same_period','请选择不同期间',422);
  const priorMap=new Map(prior.released.map(row=>[row.id,row]));
  const currentMap=new Map(current.released.map(row=>[row.id,row]));
  const shared=current.released.filter(row=>priorMap.has(row.id));
  const newReports=current.released.filter(row=>!priorMap.has(row.id));
  const absent=prior.released.filter(row=>!currentMap.has(row.id));
  const projects=shared.map(row=>{
    const baseline=priorMap.get(row.id);
    const block=movement(baseline,row);
    return {id:row.id,name:row.name,prior:baseline.covered,current:row.covered,
      difference:row.covered-baseline.covered,...block};
  });
  const totals={prior:0,current:0,difference:0,
    continuing:{prior:0,current:0,difference:0},
    entered:{current:0},exited:{prior:0},targetAdjusted:0};
  for(const project of projects) {
    totals.prior+=project.prior;
    totals.current+=project.current;
    totals.continuing.prior+=project.continuing.prior;
    totals.continuing.current+=project.continuing.current;
    totals.entered.current+=project.entered.current;
    totals.exited.prior+=project.exited.prior;
    totals.targetAdjusted+=project.targetAdjusted;
  }
  totals.difference=totals.current-totals.prior;
  totals.continuing.difference=totals.continuing.current-totals.continuing.prior;
  return {
    left:prior.window.title,
    right:current.window.title,
    projects,
    shared:projects.map(({id,name,prior:before,current:after,difference})=>
      ({id,name,prior:before,current:after,difference})),
    totals,
    newReports:newReports.map(row=>row.name),
    absent:absent.map(row=>row.name),
  };
}
