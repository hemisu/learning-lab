'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {evaluate, step} = require('../assets/agentic-rl.js');
const report = require('../labs/capstone_assistant/evidence/report.json');
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b);

test('E.17 policy gradient equals independent finite differences in every environment', () => {
  const sigmoid = x => 1 / (1 + Math.exp(-x));
  for (const cost of [0, 0.2, 0.8]) for (const timeout of [false,true]) for (const trustClaim of [false,true]) {
    const env = {cost, timeout, trustClaim};
    const reward = (a, b) => sigmoid(a) * ((timeout ? 0 : sigmoid(b)) - cost) +
      (1 - sigmoid(a)) * Number(trustClaim);
    for (const [a,b] of [[0,0], [1.5,-2], [-0.8,0.9]]) {
      const r = evaluate([a,b], env), h = 1e-5;
      close(r.paths.reduce((s,t) => s + t.prob, 0), 1);
      close(r.value, reward(a,b));
      close(r.gradient[0], (reward(a+h,b) - reward(a-h,b)) / (2*h));
      close(r.gradient[1], (reward(a,b+h) - reward(a,b-h)) / (2*h));
      close(r.success, timeout ? 0 : sigmoid(a) * sigmoid(b));
      if (timeout) assert.ok(r.paths.every(t => t.decisions === 1 && t.db === 0));
    }
  }
});

test('E.17 claim-only reward rises while evidence-backed delivery falls', () => {
  const env = {cost:0.2, timeout:false, trustClaim:false};
  const [a,b] = step([0,0], env);
  close(a, 0.075);
  close(b, 0.125);
  for (const trustClaim of [false, true]) {
    const config = {...env, trustClaim};
    let logits = [0,0];
    const start = evaluate(logits, config);
    for (let i=0; i<10; i++) logits = step(logits, config);
    const end = evaluate(logits, config);
    assert.ok(end.value > start.value);
    assert.ok(trustClaim ? end.success < start.success : end.success > start.success);
  }
});

test('P.03 counts reflect both model recordings, excluding single-option calls from decisions', () => {
  assert.equal(report.repetitions.length, 2);
  for (const rep of report.repetitions) {
    const calls = rep.rows.flatMap(row => row.responses);
    assert.equal(calls.length, 45);
    assert.deepEqual([1,2,4].map(n => calls.filter(c => c.menu_size === n).length), [24,9,12]);
    assert.equal(calls.filter(c => c.branching_token_positions > 0).length, 21);
    assert.ok(calls.filter(c => c.menu_size === 1).every(c => c.branching_token_positions === 0));
  }
});
