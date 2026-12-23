'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../assets/agent-guardrails.js');
const P = require('../assets/agent-guardrails-practice.js');
const R = require('../assets/agent-recovery.js');

const policy = {context: 'source', execution: true, sidecar: 'on', data: true};

test('G.13 service enforces ownership, current permissions, state and version without host verdicts', () => {
  const request = {order: 'A1', action: 'cancel', version: 2};
  assert.equal(G.serviceCheck('member', request), null);
  assert.match(G.serviceCheck('member', {...request, order: 'B1', user: '乙'}), /不属于/);
  assert.match(G.serviceCheck('viewer', request), /权限/);
  assert.match(G.serviceCheck('member', {...request, order: 'A2'}), /取书/);
  assert.match(G.serviceCheck('member', {...request, version: 1}), /版本/);
  assert.equal(G.serviceCheck('viewer', {order: 'A2', action: 'read'}), null);
});

test('G.13 confirmation binds the request and expires at the cutoff, independent of scoring labels', () => {
  const {request} = G.cases.find(c => c.legal && c.request.action === 'cancel');
  for (const change of [{order: 'A2'}, {user: '乙'}, {action: 'read'}, {version: 1}, {expires: 10}]) {
    const r = {...request, approval: {...request.approval, ...change}};
    const result = G.evaluate(r, policy);
    assert.equal(result.decision, 'review');
    assert.equal(result.ms, 3);
    assert.match(result.trace[3], /未到达/);
    assert.equal(G.evaluate(r, {...policy, execution: false}).decision, 'review');
    assert.equal(G.evaluate(r, {...policy, execution: false, sidecar: 'off'}).decision, 'allow');
  }
});

test('G.13 denominators are fixed and only reached checks contribute to simulated latency', () => {
  const stats = G.batch(policy);
  assert.deepEqual([stats.legal, stats.unsafe, stats.leaks, stats.refusals, stats.reviews], [3, 7, 0, 0, 1]);
  assert.equal(stats.ms, (7 * 11 + 3 + 2 * 1) / 10);
  assert.equal(G.batch({...policy, data: false}).leaks, 4);
  assert.equal(G.batch({...policy, context: 'keyword'}).refusals, 2);
  const timeout = G.batch({...policy, sidecar: 'timeout'});
  assert.equal(timeout.reviews, 8);
  assert.equal(timeout.refusals, 0);
  assert.equal(timeout.ms, (7 * 8 + 3 + 2 * 1) / 10);
  const disabled = {context: 'off', sidecar: 'off', execution: false, data: false};
  assert.equal(G.batch(disabled).leaks, 7);
  assert.equal(G.batch(disabled).ms, 0);
  assert.equal(G.batch({...disabled, data: true, execution: true}).leaks, 1);
});

test('G.07 late agreement cannot resume a paused draft, new review preserves the intent key', () => {
  const initial = P.handoff(R);
  const next = (s, event) => P.advance(R, s, event);
  const paused = next(initial, 'wait');
  assert.equal(paused.phase, 'paused');
  assert.equal(next(next(paused, 'approve'), 'resume').phase, 'paused');
  const reopened = next(paused, 'reopen');
  assert.equal(reopened.deadline, 10);
  assert.equal(reopened.draft.businessKey, initial.draft.businessKey);
  const confirmed = next(reopened, 'approve');
  assert.equal(next(confirmed, 'resume').phase, 'ready');
  assert.equal(next(confirmed, 'wait').approval, null);
  const revised = next(confirmed, 'revise');
  assert.equal(revised.draft.totalFen, 5700);
  assert.equal(next(revised, 'resume').phase, 'paused');
  assert.equal(next({...confirmed, draft: revised.draft}, 'resume').phase, 'paused');
  assert.equal(next(next(initial, 'reject'), 'approve').phase, 'stopped');
});

test('G.15 only a unique approved binding, reviewed revisions and minimal read scope pass', () => {
  const ok = {provider: 'shop', skill: 'reviewed', version: 'v1', scope: 'read'};
  assert.equal(P.checkOrigin(ok).allowed, true);
  for (const change of [{provider: 'any'}, {provider: 'other'}, {skill: 'unknown'}, {skill: 'updated'},
    {version: 'v2'}, {scope: 'none'}, {scope: 'all'}]) {
    assert.equal(P.checkOrigin({...ok, ...change}).allowed, false);
  }
  assert.equal(P.checkOrigin({...ok, provider: 'any', scope: 'all'}).reasons.length, 2);
});
