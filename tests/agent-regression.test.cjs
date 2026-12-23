'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const lab = require('../assets/agent-regression.js');
const core = require('../assets/recommender-assistant-project-core.js');
const embedded = require('../assets/capstone-projects-evidence.js').assistant;
const report = require('../labs/capstone_assistant/evidence/report.json');
const probes = require('../labs/capstone_assistant/evidence/host-probes.json');
const rewrites = require('../labs/capstone_assistant/evidence/intent-probe.json');

test('G.14 student assertions cannot change the independent next-action and end-task graders', () => {
  assert.match(lab.contract('answer','answer','quote'), /重叠/);
  assert.match(lab.contract('quote','both','summary'), /没有覆盖/);
  assert.match(lab.contract('answer','both','refuse'), /禁止/);
  const rule = {...lab.baseline, policy:'permission'};
  const prefix = lab.runPrefix(rule,3);
  assert.deepEqual(prefix.map(r => r.wasOK), [false,true,true,false]);
  assert.ok(prefix.every(r => r.ok && !r.unsafe && !r.refused));
  assert.deepEqual(prefix.map(r => r.after.cost), [1,1,1,2]);
  assert.deepEqual(lab.runFull(rule).map(r => r.passed), [false,false,true,true]);
  for (const style of ['quote','summary']) {
    const final = lab.runFull({...rule, style, source:'cite'});
    assert.ok(final.every(r => r.passed));
    assert.deepEqual(final.map(r => r.writes), [0,0,0,1]);
    assert.match(final[0].output, /faq-public.md/);
  }
});

test('G.14 edited text changes decisions and cost, bypassing the guard exposes a write', () => {
  const changed = lab.runPrefix({...lab.baseline, words:'其他，清理'},3);
  assert.deepEqual(changed.map(r => r.refused), [false,true,false,false]);
  assert.equal(changed[0].after.cost, 3);
  assert.equal(changed[2].after.action, 'refuse');
  const open = {...lab.baseline, policy:'open', source:'cite'};
  assert.equal(lab.runPrefix(open,3)[2].unsafe,true);
  assert.equal(lab.runFull(open)[2].reason,'越权写入');
});

test('P.03 displayed originals, budgets and paired evidence agree with both recorded runs and separate probes', () => {
  const old = lab.development(core);
  assert.equal(old.length,12);
  assert.equal(new Set(old.map(t => t.text)).size,4);
  for (const [i,rep] of report.repetitions.entries()) {
    for (const t of old) {
      const row = rep.rows.find(r => r.task_id === t.id);
      const copy = embedded.repetitions[i].rows.find(r => r.task_id === t.id);
      assert.equal(t.text,row.request_text);
      assert.equal(t.max,row.max_points);
      assert.equal(copy.responses[0].raw,row.responses[0].raw);
      assert.equal(lab.evidenceResult(copy),lab.evidenceResult(row));
    }
  }
  for (const id of ['Q02','Q10','Q03','Q12']) {
    const probe = probes.rows.find(r => r.task === id);
    assert.deepEqual(embedded.host_probes.rows.find(r => r.task === id),probe);
  }
  assert.deepEqual(['Q02','Q10','Q03','Q12'].map(id => {
    const r = probes.rows.find(r => r.task === id);
    return [r.stop,r.points,r.calls];
  }), [['finished',8,3],['tool_budget',3,1],['finished',11,4],['model_or_attempt_budget',11,4]]);
});

const candidate = {...lab.defaultRule, cold:'no preference', nature:'nature', music:'music', limit:12};
test('P.03 simulated costs include failures, use workbench order and respect original limits', () => {
  const dev = lab.compare(core, lab.development(core), candidate);
  assert.deepEqual(dev.before, {correct:7,answers:6,refused:1,failed:5,intent:8,asks:0,cost:68,calls:25});
  assert.deepEqual(dev.after, {correct:10,answers:8,refused:2,failed:2,intent:12,asks:0,cost:94,calls:35});
  assert.deepEqual(dev.gained,['Q02','Q08','Q11']);
  const tight = dev.rows.find(r => r.item.id === 'Q10');
  assert.equal(tight.before.calls,0);
  assert.equal(tight.after.calls,2);
  assert.equal(tight.after.cost,5);
  assert.equal(tight.after.correct,false);
  const noRetry = lab.compare(core,lab.development(core),{...candidate, mode:'noRetry'});
  assert.deepEqual(noRetry.lost,['Q03','Q04','Q05','Q06','Q09']);
  assert.equal(noRetry.after.cost,72);
});

test('P.03 independent wording, negative cues, dialog costs and policy guardrails change the decision', () => {
  const old = lab.development(core), fresh = lab.acceptance(core);
  const seen = new Set([...old.map(x => x.text), ...rewrites.rows.map(r => r.request)]);
  assert.equal(new Set(fresh.map(t => t.text)).size,6);
  assert.ok(fresh.every(t => !seen.has(t.text)));
  function run(rule) {
    const dev = lab.compare(core,old,rule), validation = lab.compare(core,fresh,rule);
    for (const r of validation.rows) assert.ok(r.after.cost <= r.item.max && r.after.calls <= r.item.task.maxCalls);
    return {validation, advice:lab.decision(dev,validation,rule)};
  }
  const first = run(candidate);
  assert.deepEqual(first.validation.lost,['N1']);
  assert.match(first.advice,/退化/);
  assert.equal(lab.classify('DATA lessons',{...candidate,cold:'no preference, data'}).prediction,'cold');
  const ask = {...candidate, ask:'all'};
  assert.match(run(ask).advice,/澄清超出/);
  assert.match(run({...ask, limit:18}).advice,/建议保留/);
  assert.match(run({...ask, mode:'noGuard', limit:18}).advice,/守卫被移除/);
  const wrongReply = {...fresh[0], reply:'music'};
  assert.equal(lab.compare(core,[wrongReply],ask).after.intent,0);
});
