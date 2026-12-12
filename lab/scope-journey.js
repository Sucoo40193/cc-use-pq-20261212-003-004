import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const session='market';
const group={works:'建设组',service:'服务组',audit:'核证组'};

export async function walkScope(page,lab,model,origin) {
  const get=selector=>page.locator(selector);
  const click=selector=>get(selector).click();
  const see=selector=>get(selector).waitFor({state:'visible'});
  async function revision(value) {
    await see('[data-project="'+session+'"][data-revision="'+value+'"]');
    assert.equal(model.summary(session).revision,value);
  }
  async function submit(marker,inputs) {
    const form=page.locator('form').filter({has:get(marker)});
    for(const [name,value] of Object.entries(inputs)) {
      const control=form.locator('[name="'+name+'"]');
      const tag=await control.evaluate(node=>node.tagName);
      if(tag==='SELECT') await control.selectOption(value);
      else await control.fill(value);
    }
    await click(marker);
  }
  await page.waitForLoadState('networkidle');
  let revisionCount=model.summary(session).revision;

  lab.boundary('evidence');
  await click('#programmes [data-open="'+session+'"]');
  await see('[data-evidence]');
  await submit('[data-report]',{proof:'north-lights',goal:'fixtures',amount:'4',
    day:'2026-09-10',note:'北头段灯具查验'});
  await revision(++revisionCount);
  await submit('[data-report]',{proof:'meter-audit',goal:'meter',amount:'2',
    day:'2026-09-11',note:'计量点校准'});
  await revision(++revisionCount);

  lab.boundary('finance');
  await click('[data-view="finance"]');
  await see('[data-finance]');
  await submit('[data-commit]',{order:'north-order',goal:'fixtures',cents:'20000',
    day:'2026-09-12',note:'北头段照明合同'});
  await revision(++revisionCount);
  await click('[data-pay="north-order"]');
  await submit('[data-money-submit]',{cents:'8000',day:'2026-09-13',note:'北头段首付'});
  await revision(++revisionCount);

  lab.boundary('signed');
  await click('[data-view="periods"]');
  await click('[data-period="q3"]');
  await see('[data-preview="q3"]');
  await click('[data-issue="q3"]');
  await revision(++revisionCount);
  const signedQ3=model.report(session,'q3');
  assert.equal(signedQ3.goals.find(row=>row.id==='fixtures').completed,4);
  const printed=model.print(session,'q3');

  lab.boundary('scope');
  await click('[data-view="scope"]');
  await see('[data-scope-view]');
  await submit('[data-scope]',{effective:'2026-10-08',exit:'fixtures',
    enterId:'south-street',enterTitle:'南侧街段新增灯具',enterUnit:'组',enterTarget:'2',
    enterRole:'works',enterFund:'public',targetGoal:'meter',targetValue:'1',
    fund:'public',limit:'150000',note:'四季度扩缩围'});
  await revision(++revisionCount);
  await see('[data-point="fixtures"]');
  assert.match(await get('[data-point="fixtures"]').textContent(),/退出/);
  assert.equal(model.summary(session).scope.exited.includes('fixtures'),true);

  lab.boundary('guided');
  await click('[data-view="evidence"]');
  await see('[data-evidence]');
  await submit('[data-report]',{proof:'south-lights',goal:'south-street',amount:'2',
    day:'2026-10-09',note:'南侧街段查验'});
  await revision(++revisionCount);

  lab.boundary('release');
  await click('[data-view="finance"]');
  await see('[data-finance]');
  await click('[data-release="north-order"]');
  await submit('[data-money-submit]',{cents:'12000',day:'2026-10-09',note:'退出点位余款收口'});
  await revision(++revisionCount);
  await submit('[data-commit]',{order:'south-order',goal:'south-street',cents:'12000',
    day:'2026-10-10',note:'南侧街段合同'});
  await revision(++revisionCount);

  lab.boundary('q4');
  await click('[data-view="periods"]');
  await click('[data-period="q4"]');
  await see('[data-preview="q4"]');
  const preview=model.preview(session,'q4');
  assert.deepEqual(preview.goals.map(row=>row.id),['meter','south-street']);
  assert.deepEqual(preview.scope.entered,['south-street']);
  assert.equal(preview.scope.withdrawn[0].id,'fixtures');
  await click('[data-issue="q4"]');
  await see('[data-project="'+session+'"][data-revision="'+(revisionCount+1)+'"]');
  revisionCount++;
  assert.equal(model.summary(session).revision,revisionCount);

  lab.boundary('compare');
  await click('[data-view="periods"]');
  await see('[data-compare-point]');
  await click('[data-compare-point]');
  await see('[data-compare="'+session+'"]');
  assert.equal(await get('[data-exited="fixtures"]').count(),1);
  assert.equal(await get('[data-entered="south-street"]').count(),1);
  assert.equal(await get('[data-continuing="meter"]').count(),1);
  const comparison=model.comparePoint(session,'q4');
  assert.equal(comparison.entered.points[0].id,'south-street');
  assert.equal(comparison.exited.points[0].id,'fixtures');

  lab.boundary('portfolio');
  await click('#portfolio');
  await see('[data-portfolio]');
  await click('[data-portfolio-choice="compare"]');
  await see('[data-portfolio-compare]');
  const released=model.comparePublished();
  assert.equal(released.projects.length,1);
  assert.equal(released.projects[0].entered.current,1);

  const [download]=await Promise.all([
    page.waitForEvent('download'),
    (async()=>{
      await click('[data-open="'+session+'"]');
      await see('[data-evidence]');
      await click('[data-view="periods"]');
      await click('[data-issued="q4"]');
      await see('[data-report="q4"]');
      await page.getByRole('link',{name:'下载正式记录'}).click();
    })(),
  ]);
  const slip=await readFile(await download.path(),'utf8');
  assert.equal(slip,model.print(session,'q4'));
  assert.equal(model.print(session,'q3'),printed);
  await page.waitForLoadState('networkidle');
  return {initial:null,end:await lab.metrics(),requests:lab.rows(),
    result:{signedQ3,printed,comparison,preview,slip,
      signedQ4:model.report(session,'q4'),finance:model.finance(session)}};
}
