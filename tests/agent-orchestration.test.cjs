'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../assets/agent-workflows.js');
const collaboration = require('../assets/multi-agent-collaboration.js');
const {modes, teams, runWorkflow, review} = require('../assets/agent-orchestration.js');

function run(overrides = {}) {
  return runWorkflow(flow, {mode: 'parallel', budget: 40, limit: 4, scenario: 'normal',
    edge: 'independent', join: 'any', ...overrides});
}

test('只加 A → B 依赖，两个报价由重叠变为串行，工作量不变', () => {
  const a = run(), b = run({edge: 'after'});
  assert.deepEqual(a.path, [1, 2, 4, 5]);
  assert.deepEqual(b.path, [1, 2, 3, 4, 5]);
  assert.deepEqual([a.ms, b.ms], [40 + Math.max(100, 80) + 30 + 10, 40 + 100 + 80 + 30 + 10]);
  assert.deepEqual(a.observations, b.observations);
  assert.deepEqual([a.tokens, b.tokens], [90, 90]);
});

test('超时阻断依赖及严格汇总，缺货仍是回执，未执行不扣费', () => {
  const scenario = 'timeout';
  const independent = run({scenario});
  assert.equal(independent.ms, 40 + 150 + 30 + 10);
  assert.match(independent.outcome, /bk-02.*32 元/);
  const strict = run({scenario, join: 'all'});
  assert.equal(strict.success, false);
  assert.equal(strict.calls, 3);
  assert.equal(strict.tokens, 0);
  const dependent = run({scenario, edge: 'after'});
  assert.equal(dependent.calls, 2);
  assert.deepEqual(dependent.nodes.map(n => n.status), ['ok', 'error', 'blocked', 'blocked', 'blocked']);
  assert.equal(run({scenario: 'stock', edge: 'after', join: 'all'}).success, true);
  assert.equal(run({limit: 2}).success, true);
  assert.equal(run({limit: 2, join: 'all'}).success, false);
});

test('路由按预算挑书，评价只改一次，混合路径只在异常时决策', () => {
  assert.equal(run({mode: 'single', budget: 32}).success, false);
  assert.equal(run({mode: 'chain'}).tokens, 60 + 90);
  assert.match(run({mode: 'route', budget: 32, limit: 2}).outcome, /bk-02/);
  const revise = run({mode: 'revise', budget: 25});
  assert.equal(revise.calls, 3);
  assert.equal(revise.tokens, (90 + 60) * 2);
  assert.match(revise.outcome, /两本均不合格/);
  assert.equal(run({mode: 'hybrid'}).tokens, 0);
  for (const mode of ['react', 'hybrid']) {
    const r = run({mode, scenario: 'timeout', budget: 32});
    assert.deepEqual(r.observations.slice(1).map(o => o.args.id), ['bk-01', 'bk-01', 'bk-02']);
    assert.match(r.outcome, /bk-02/);
    assert.equal(r.tokens, (mode === 'react' ? 4 : 3) * 70);
  }
});

test('所有工作台组合都按依赖计时，交付必须有本次有效报价', () => {
  for (const mode of Object.keys(modes)) for (const scenario of ['normal', 'stock', 'timeout'])
  for (const budget of [25, 32, 40]) for (const limit of [1, 2, 3, 4])
  for (const edge of ['independent', 'after']) for (const join of ['all', 'any']) {
    const r = run({mode, scenario, budget, limit, edge, join});
    assert.ok(r.calls <= limit);
    assert.equal(r.calls, r.observations.length);
    for (const n of r.nodes) {
      assert.equal(n.start, Math.max(0, ...n.parents.map(i => r.nodes[i - 1].end)));
      if (n.status === 'blocked') assert.deepEqual([n.end - n.start, n.tokens], [0, 0]);
    }
    assert.equal(r.ms, r.nodes.filter(n => r.path.includes(n.id)).reduce((s, n) => s + n.end - n.start, 0));
    if (r.success) assert.ok(r.observations.some(({result: q}) =>
      q.ok && q.stock >= 1 && q.totalCents <= budget * 100 && r.outcome.includes(q.id)));
  }
});

function compare(overrides) {
  return Object.keys(teams).map(team => review(collaboration, {team, limit: 3, budget: 6000,
    source: 'same', strict: false, cancel: false, ...overrides}));
}

test('同源错误被终局拒绝，允许单控制器补查同一结算服务', () => {
  for (const r of compare()) {
    assert.equal(r.output.total, 5600);
    assert.equal(r.success, false);
    assert.equal(r.calls, 2);
  }
  const rows = compare({strict: true});
  assert.deepEqual(rows.map(r => r.messages), [0, 6, 3]);
  for (const r of rows) {
    assert.deepEqual(r.receipts, rows[0].receipts);
    assert.equal(r.output.total, 6200);
    assert.equal(r.output.kind, 'no_feasible');
    assert.equal(r.output.refs.shipping, 'R3:v2');
    assert.equal(r.success, true);
  }
});

test('冲突无额度保持未知，取消不接纳晚到结果，未补查时不触发取消', () => {
  for (const r of compare({source: 'conflict', limit: 2})) {
    assert.equal(r.calls, 2);
    assert.equal(r.output, null);
    assert.match(r.reason, /未知/);
  }
  for (const r of compare({source: 'conflict', cancel: true})) {
    assert.equal(r.calls, 3);
    assert.equal(r.output, null);
    assert.ok(!r.receipts.some(x => x.callId === 'R3'));
    assert.match(r.reason, /取消/);
  }
  for (const r of compare({source: 'clean', strict: true, cancel: true, budget: 7000})) {
    assert.equal(r.calls, 2);
    assert.equal(r.output.kind, 'quote');
    assert.equal(r.success, true);
  }
});
