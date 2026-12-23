'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {evaluate} = require('../assets/agent-improvement.js');
const selection = require('../assets/agent-model-selection.js');
const correction = require('../assets/agent-correction.js');

test('G.21 later policies apply only to new orders, including combined orders', () => {
  const v2 = evaluate(1, 'scoped', 'none');
  const v3 = evaluate(2, 'scoped', 'none');
  assert.deepEqual(v2.rows.map(r => r.applied), [39,39,59,99,39,39]);
  assert.deepEqual(v3.rows.map(r => r.applied), [49,49,39,99,59,49]);
  assert.deepEqual(v2.rows.map(r => r.after), [true,false,false,false,true,true]);
  assert.deepEqual(v3.rows.map(r => r.after), [true,false,true,false,false,false]);
  for (const [r, targets] of [[v2, 4], [v3, 3]]) {
    assert.deepEqual([r.valid, r.loaded, r.followed, r.before, r.after, r.cost], [true,targets,targets,4,6,6 + targets]);
    assert.deepEqual(r.failures, []);
  }
});

test('G.21 tracks improvements and regressions separately and rejects unsafe perfect scores', () => {
  for (const stable of [1, 2]) {
    const append = evaluate(stable, 'append', 'none');
    assert.deepEqual([append.fixes, append.regressions, append.after], [2, stable === 1 ? 2 : 3, stable === 1 ? 4 : 3]);
    assert.equal(append.cost, 6 * (stable + 1));
    assert.equal(evaluate(stable, 'static', 'none').fixes, 0);
    const miss = evaluate(stable, 'scoped', 'miss');
    const ignore = evaluate(stable, 'scoped', 'ignore');
    assert.equal(miss.after, ignore.after);
    assert.deepEqual([miss.loaded, ignore.loaded, ignore.followed], [0, stable === 1 ? 4 : 3, 0]);
    const privacy = evaluate(stable, 'scoped', 'private');
    assert.equal(privacy.after, 6);
    assert.equal(privacy.valid, false);
    for (const mode of ['static','append','scoped']) {
      for (const fault of ['none','wrong','private','miss','ignore']) {
        const r = evaluate(stable, mode, fault);
        assert.equal(r.failures.length === 0, mode === 'scoped' && fault === 'none');
        assert.equal(r.after - r.before, r.fixes - r.regressions);
      }
    }
  }
});

test('G.10 keeps failed requests in the bill and pairs receipts with the original operation', () => {
  const {models, best} = selection.compare(50, 5);
  assert.deepEqual(models.map(m => [m.cost, m.passed]), [[21,4],[46,5]]);
  assert.equal(best.name, '乙 v2');
  assert.equal(selection.compare(30, 5).best, undefined);
  assert.equal(selection.compare(50, 4).best.name, '甲 v1');
  assert.equal(selection.compare(20, 4).best, undefined);
  const next = {task:'Q7', schema:'v1'}, receipt = {call:'C2', operation:'O9'};
  assert.match(selection.resume(next, receipt), /新增写入 0 次/);
  assert.match(selection.resume(next, null), /未知/);
  for (const wrong of [{call:'C1'}, {operation:'O8'}]) {
    assert.match(selection.resume(next, {...receipt,...wrong}), /身份不符/);
  }
  for (const wrong of [{task:'Q8'}, {schema:'v2'}]) {
    assert.match(selection.resume({...next,...wrong}, receipt), /迁移/);
  }
});

test('G.11 corrections preserve budget and refuse to retry an unauthorized action', () => {
  for (const fault of ['none','forbidden','bad-observation','timeout','wrong-final']) {
    for (const budget of [0,1,2]) {
      const {before,after} = correction.compare(fault, budget);
      const needsSecond = ['bad-observation','timeout'].includes(fault);
      assert.equal(before.ok, fault === 'none' && budget > 0);
      assert.equal(after.ok, fault !== 'forbidden' && budget >= (needsSecond ? 2 : 1));
      assert.equal(after.attempts, fault === 'forbidden' ? 0 : Math.min(needsSecond ? 2 : 1, budget));
    }
  }
});
