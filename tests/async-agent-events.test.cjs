'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { replay, original, nextAction } = require('../assets/async-agent-events.js');

test('budget update, execution stop, cancellation and confirmation are separate transitions', () => {
  const { log, state, store } = replay();
  assert.deepEqual(log.map(entry => entry.phase), [
    'idle', 'idle', 'idle', 'idle', 'sent', 'unknown', 'unknown', 'unknown',
    'checking', 'confirmed', 'confirmed', 'confirmed'
  ]);
  assert.equal(log[0].worker, '第 1 版待中止');
  assert.equal(log[2].worker, '第 2 版执行中');
  assert.equal(log[5].worker, '第 2 版待中止');
  assert.equal(log[6].worker, '执行已中止');
  assert.equal(state.cancelled, true);
  assert.equal(store.total, 36);
  assert.deepEqual(state.seen, ['E8']);
  assert.match(nextAction(state), /未执行撤销/);
});

test('moving cancellation before submission blocks the write even before acknowledgement', () => {
  const order = [...original];
  [order[4], order[5]] = [order[5], order[4]];
  const { state, store, log } = replay(order);
  assert.match(log[5].reason, /拦住写入/);
  assert.equal(state.operation, null);
  assert.equal(state.phase, 'idle');
  assert.deepEqual(store, {});
  assert.equal(replay(['cancel', 'restart', 'budget', 'old', 'submit']).state.operation, null);
});

test('versions and budgets are independent checks, and early responses cannot authorize writes', () => {
  for (const order of [['budget', 'old'], ['old', 'budget'], ['budget', 'fresh', 'check']]) {
    assert.equal(replay([...order, 'submit'], { budget: 40 }).state.operation, null);
  }
  assert.equal(replay(original, { budget: 35 }).state.operation, null);
  assert.equal(replay(original, { budget: 36 }).state.operation.total, 36);
});

test('old operation survives budget changes, cancellation and restart, unlike old quotes', () => {
  const { state, store } = replay(['old', 'submit', 'budget', 'cancel', 'restart', 'receipt']);
  assert.equal(state.version, 2);
  assert.equal(state.quote, null);
  assert.equal(state.phase, 'confirmed');
  assert.equal(state.operation.version, 1);
  assert.equal(store.total, 38);
  assert.equal(state.operation.key, store.key);
});

test('receipt identity survives restart, and a stale query cannot undo success', () => {
  const { state, log } = replay(['old', 'submit', 'lookup', 'receipt', 'restart', 'copy', 'result'], { lookup: 'timeout' });
  assert.deepEqual(state.seen, ['E8']);
  assert.match(log[5].reason, /跳过重复/);
  assert.equal(state.phase, 'confirmed');
  assert.equal(state.manual, false);
});

test('no receipt or unrelated evidence after timeout stays unknown and assigned to a human', () => {
  for (const receipt of ['other', 'missing']) {
    const { state, store } = replay(original, { lookup: 'timeout', receipt });
    assert.equal(store.total, 36);
    assert.equal(state.phase, 'unknown');
    assert.deepEqual(state.seen, []);
    assert.equal(state.manual, true);
    assert.match(nextAction(state), /人工接管/);
  }
  const late = replay(original, { lookup: 'timeout' }).state;
  assert.equal(late.phase, 'confirmed');
  assert.equal(late.manual, true);
});

test('a restart interrupts an outstanding lookup and does not invent an answer', () => {
  const { state, log } = replay(['old', 'submit', 'lookup', 'restart', 'result']);
  assert.equal(state.phase, 'unknown');
  assert.match(log.at(-1).reason, /没有待处理的回查/);
  assert.equal(replay(['receipt', 'old', 'submit']).state.phase, 'sent');
});

test('confirmation before cancellation ends the worker and never authorizes a second reservation', () => {
  const { state, log, writes } = replay(['old', 'submit', 'receipt', 'cancel', 'restart', 'submit']);
  assert.equal(log[2].worker, '执行已完成');
  assert.equal(log[3].phase, 'confirmed');
  assert.equal(state.cancelled, true);
  assert.equal(state.phase, 'confirmed');
  assert.equal(writes, 1);
});
