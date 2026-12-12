import assert from 'node:assert/strict';
import {test} from 'node:test';
import {counter} from '../counter/desk.js';

const today=()=>new Date('2027-01-08T00:00:00Z');
const market='market';

function harness(model) {
  let count=0;
  return (kind,input,id=market)=>{
    const key='scope-flow-'+(++count).toString().padStart(3,'0');
    return model.issue(id,kind,key,{revision:model.summary(id).revision,...input});
  };
}
function refusal(code,fn) {
  assert.throws(fn,error=>{
    assert.equal(error.code,code);
    return true;
  });
}
function account(model,fund='public') {
  return model.finance(market).accounts.find(row=>row.fund===fund);
}
function seedQ3(submit) {
  submit('report',{proof:'north-a',goal:'fixtures',role:'works',amount:4,day:'2026-09-10',note:'北头灯具'});
  submit('report',{proof:'meter-a',goal:'meter',role:'audit',amount:2,day:'2026-09-11',note:'计量'});
  submit('commit',{order:'north-order',goal:'fixtures',cents:20000,day:'2026-09-12',note:'北头合同'});
  submit('pay',{order:'north-order',cents:8000,day:'2026-09-13',note:'首付'});
  submit('issue',{period:'q3'});
}
const change={effective:'2026-10-08',
  exits:[{id:'fixtures',day:'2026-10-08'}],
  enters:[{id:'south-street',title:'南侧街段新增灯具',unit:'组',target:2,assignee:'works',
    fund:'public',day:'2026-10-08'}],
  targets:[{id:'meter',value:1,day:'2026-10-08'}],
  limits:[{fund:'public',limit:150000,day:'2026-10-08'}],
  note:'四季度扩缩围'};

test('scope change keeps signed history and original export intact',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const submit=harness(model);
  seedQ3(submit);
  const signed=model.report(market,'q3');
  const text=model.print(market,'q3');
  assert.match(text,/4 \/ 8 组/);
  assert.equal(signed.goals.find(row=>row.id==='fixtures').completed,4);
  submit('scope',change);
  submit('report',{proof:'south-a',goal:'south-street',role:'works',amount:2,day:'2026-10-09',note:'南侧'});
  submit('issue',{period:'q4'});
  assert.deepEqual(model.report(market,'q3'),signed);
  assert.equal(model.print(market,'q3'),text);
  assert.equal(model.preview(market,'q3').revision,model.summary(market).revision);
  assert.equal(model.preview(market,'q3').goals.find(row=>row.id==='fixtures').completed,4);
  assert.ok(model.evidence(market).some(row=>row.proof==='north-a'));
});

test('exited sites reject later evidence and payments but allow pre-exit settlement',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const submit=harness(model);
  seedQ3(submit);
  submit('scope',change);
  refusal('scope',()=>submit('report',{proof:'north-b',goal:'fixtures',role:'works',amount:1,day:'2026-10-08',note:'期后'}));
  refusal('scope',()=>submit('report',{proof:'north-c',goal:'fixtures',role:'works',amount:1,day:'2026-10-20',note:'期后'}));
  refusal('scope',()=>submit('correct',{proof:'north-a',goal:'fixtures',role:'works',amount:2,day:'2026-10-09',expected:1,note:'期后更正'}));
  refusal('scope',()=>submit('pay',{order:'north-order',cents:1000,day:'2026-10-08',note:'期后支付'}));
  const correction=submit('correct',{proof:'north-a',goal:'fixtures',role:'works',amount:3,day:'2026-10-07',expected:1,note:'退出前复核'});
  assert.equal(correction.proof,'north-a');
  assert.equal(model.evidence(market).find(row=>row.proof==='north-a').amount,3);
  assert.equal(account(model).held,12000);
  submit('release',{order:'north-order',cents:12000,day:'2026-10-09',note:'退出收口'});
  assert.equal(account(model).held,0);
  assert.equal(model.statement(market,'north-order').status,'disbursed');
  assert.equal(model.statement(market,'north-order').paid,8000);
});

test('new sites only accept occurrences on or after their effective date',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const submit=harness(model);
  seedQ3(submit);
  submit('scope',change);
  refusal('scope',()=>submit('report',{proof:'south-b',goal:'south-street',role:'works',amount:1,day:'2026-10-07',note:'纳入前'}));
  refusal('scope',()=>submit('commit',{order:'south-early',goal:'south-street',cents:100,day:'2026-10-07',note:'纳入前承诺'}));
  submit('report',{proof:'south-a',goal:'south-street',role:'works',amount:2,day:'2026-10-08',note:'纳入当天'});
  submit('commit',{order:'south-order',goal:'south-street',cents:30000,day:'2026-10-09',note:'南侧合同'});
  submit('pay',{order:'south-order',cents:30000,day:'2026-10-10',note:'南侧支付'});
  const preview=model.preview(market,'q4');
  assert.deepEqual(preview.goals.map(row=>row.id),['meter','south-street']);
  assert.equal(preview.goals.find(row=>row.id==='south-street').completed,2);
  assert.equal(preview.goals.find(row=>row.id==='meter').target,1);
});

test('locked pending funds are not reusable until the exited order is released',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const submit=harness(model);
  seedQ3(submit);
  submit('scope',{...change,limits:[{fund:'public',limit:130000,day:'2026-10-08'}]});
  // 130000 limit - 8000 paid - 12000 still held on the exited order = 110000 free
  assert.equal(account(model).free,110000);
  refusal('balance',()=>submit('commit',{order:'south-order',goal:'south-street',cents:110001,day:'2026-10-09',note:'超额'}));
  submit('release',{order:'north-order',cents:12000,day:'2026-10-09',note:'退出收口'});
  assert.equal(account(model).free,122000);
  submit('commit',{order:'south-order',goal:'south-street',cents:122000,day:'2026-10-10',note:'南侧合同'});
  assert.equal(account(model).held,122000);
});

test('scope requests reject duplicated exits, negative targets and underfunded limits',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const submit=harness(model);
  seedQ3(submit);
  refusal('duplicate_exit',()=>submit('scope',{effective:'2026-10-08',
    exits:[{id:'fixtures',day:'2026-10-08'},{id:'fixtures',day:'2026-10-08'}]}));
  refusal('number',()=>submit('scope',{effective:'2026-10-08',targets:[{id:'meter',value:-1,day:'2026-10-08'}]}));
  refusal('budget',()=>submit('scope',{effective:'2026-10-08',funds:[{fund:'public',limit:1000,day:'2026-10-08'}]}));
  refusal('exists',()=>submit('scope',{effective:'2026-10-08',
    enters:[{id:'fixtures',title:'重复点位',unit:'组',target:1,assignee:'works',fund:'public',day:'2026-10-08'}]}));
  submit('scope',{effective:'2026-10-08',exits:[{id:'fixtures',day:'2026-10-08'}]});
  refusal('duplicate_exit',()=>submit('scope',{effective:'2026-10-09',exits:[{id:'fixtures',day:'2026-10-09'}]}));
  assert.equal(model.summary(market).revision,6);
});

test('quarter review and signing use only the adjusted active scope',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const submit=harness(model);
  seedQ3(submit);
  submit('scope',change);
  submit('report',{proof:'south-a',goal:'south-street',role:'works',amount:2,day:'2026-10-09',note:'南侧'});
  submit('report',{proof:'meter-b',goal:'meter',role:'audit',amount:1,day:'2026-10-12',note:'计量'});
  const preview=model.preview(market,'q4');
  assert.equal(preview.coverage,2);
  assert.equal(preview.goals.length,2);
  assert.deepEqual(preview.scope.entered,['south-street']);
  assert.deepEqual(preview.scope.withdrawn.map(row=>[row.id,row.completed]),[['fixtures',0]]);
  assert.equal(model.report(market,'q3').goals.find(row=>row.id==='fixtures').completed,4);
  submit('issue',{period:'q4'});
  const signed=model.report(market,'q4');
  assert.equal(signed.coverage,2);
  assert.equal(signed.goals.length,2);
  assert.equal(signed.goals.find(row=>row.id==='fixtures'),undefined);
  assert.equal(signed.scope.withdrawn.length,1);
});

test('two-period comparison splits continuing, entered and exited blocks instead of subtracting totals',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const submit=harness(model);
  seedQ3(submit);
  submit('scope',change);
  submit('report',{proof:'south-a',goal:'south-street',role:'works',amount:2,day:'2026-10-09',note:'南侧'});
  submit('issue',{period:'q4'});
  const result=model.comparePublished();
  const project=result.projects.find(row=>row.id===market);
  assert.equal(project.continuing.points.some(row=>row.id==='fixtures'),false);
  assert.deepEqual(project.exited.points.map(row=>row.id),['fixtures']);
  assert.equal(project.exited.points[0].completed,4);
  assert.deepEqual(project.entered.points.map(row=>row.id),['south-street']);
  assert.equal(project.entered.current,1);
  assert.deepEqual(project.continuing.points.map(row=>row.id),['meter']);
  assert.equal(project.continuing.points[0].target,3);
  assert.equal(project.continuing.points[0].currentTarget,1);
  // total subtraction would read -1; the split explains it as entered +1 plus
  // a like-for-like meter movement and the exited baseline.
  assert.equal(project.prior,0);
  assert.equal(project.current,1);
  assert.equal(result.totals.entered.current,1);
  assert.equal(result.totals.exited.prior,0);
  const single=model.comparePoint(market,'q4');
  assert.deepEqual(single.exited.points.map(row=>row.id),['fixtures']);
  assert.deepEqual(single.entered.points.map(row=>row.id),['south-street']);
});

test('unregistered projects keep the ordinary revision and receipt behaviour',t=>{
  const model=counter(':memory:',today);
  t.after(()=>model.close());
  const key='ordinary-receipt-key';
  const receipt=model.issue('harbour','report',key,{revision:0,proof:'ramp-late',goal:'ramp',
    role:'works',amount:3,day:'2026-09-28',note:'现场'});
  const again=model.issue('harbour','report',key,{note:'现场',day:'2026-09-28',amount:3,
    role:'works',goal:'ramp',proof:'ramp-late',revision:0});
  assert.deepEqual(again,{...receipt,reused:true});
  refusal('stale',()=>model.issue('harbour','commit','another-key',{revision:0,order:'harbour-fund',
    goal:'ramp',cents:1000,day:'2026-09-29',note:'费用'}));
  assert.equal(model.summary('harbour').revision,1);
  assert.equal(model.summary('harbour').scope.exited.length,0);
  assert.equal(model.preview('harbour','q3').goals[0].target,4);
});
