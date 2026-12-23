'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Workspace, baseline, search, patch, diff, quote, check} = require('../assets/coding-agent.js');

const shop = 'rules/shop.js';
const bulk = 'rules/bulk.js';
const order = 'api/order.js';
const cart = 'api/cart.js';
const failures = rows => rows.filter(row => !row.pass).map(row => [row.path, row.total, row.expected, row.actual]);

test('file, symbol and caller searches distinguish identical definitions by import', () => {
  assert.equal(search(baseline, 'file', 'api/').length, 3);
  assert.deepEqual(search(baseline, 'symbol', 'freeShipping').map(hit => hit.path), [shop, bulk]);
  assert.deepEqual(search(baseline, 'caller', 'freeShipping').map(hit => hit.target), [shop, shop, bulk]);
  assert.deepEqual(search(baseline, 'caller', shop).map(hit => hit.path), [cart, order]);
  assert.deepEqual(search(baseline, 'symbol', 'missing'), []);
  assert.equal(search(baseline, 'file', '').length, 5);
});

test('the editor accepts comparisons only at authorized locations and rejects code', () => {
  const w = new Workspace();
  for (const path of [cart, bulk, 'api/bulk.js', '../rules/shop.js', '__proto__']) {
    assert.throws(() => w.apply(path, 'total >= 20'), /只读/);
  }
  for (const input of ['', 'total === 20', 'total > 100', 'total > 020', 'total > 20; foo()', '<script>']) {
    assert.throws(() => w.apply(shop, input), /比较符/);
  }
  assert.equal(w.apply(shop, '  total   > 20 '), false);
  assert.equal(w.revision, 0);
  assert.equal(w.undo(), false);
  assert.equal(w.files, baseline);
});

test('a preview is read-only, a single edit fixes cart but order still returns early', () => {
  const w = new Workspace();
  const first = w.run(false);
  assert.equal(first.length, 15);
  assert.deepEqual(failures(first), [[cart, 20, 0, 6], [order, 20, 0, 6]]);
  const preview = patch(w.files, shop, 'total >= 20');
  assert.deepEqual(w.full, first);
  assert.equal(w.files, baseline);
  assert.match(diff(baseline, preview), /-  return total > 20;\n\+  return total >= 20;/);
  assert.doesNotMatch(diff(baseline, preview), /bulk/);
  w.apply(shop, 'total >= 20');
  assert.equal(w.full, null);
  assert.deepEqual(w.run(true).map(row => row.pass), [true]);
  assert.match(w.verdict(), /还不能完成/);
  assert.deepEqual(failures(w.run(false)), [[order, 20, 0, 6]]);
  assert.match(w.full.find(row => !row.pass).trace, /order.js:4 提前返回/);
  assert.match(w.verdict(), /还不能完成/);
});

test('two different patches pass, deletion moves call site, undo invalidates receipts and keeps handoff', () => {
  const w = new Workspace();
  w.apply(shop, 'total >= 20');
  w.run(false);
  const packet = w.snapshot();
  assert.match(packet.text, /14\/15[\s\S]*api\/order.js:4/);
  w.apply(order, '');
  assert.equal(w.full, null);
  assert.match(diff(baseline, w.files), /-  if \(total <= 20\) return 6;/);
  assert.equal(search(w.files, 'caller', shop).find(hit => hit.path === order).line, 4);
  assert.deepEqual(failures(w.run(false)), []);
  assert.match(w.verdict(), /均通过/);
  assert.ok(w.undo());
  assert.equal(w.revision, 3);
  assert.equal(w.full, null);
  assert.equal(w.quick, null);
  assert.match(w.verdict(), /还不能完成/);
  assert.deepEqual(failures(w.run(false)), [[order, 20, 0, 6]]);
  w.apply(order, 'total < 20');
  assert.equal(search(w.files, 'caller', shop).find(hit => hit.path === order).line, 5);
  assert.deepEqual(failures(w.run(false)), []);
  assert.equal(w.handoff.revision, 1);
  assert.equal(w.handoff.text, packet.text);
  assert.ok(w.undo());
  assert.ok(w.undo());
  assert.equal(diff(baseline, w.files), '');
});

test('results follow the edited conditions, including fractional totals and off-table probes', () => {
  const files = patch(patch(baseline, shop, 'total > 19'), order, '');
  assert.deepEqual(failures(check(files)), [[cart, 19.5, 6, 0], [order, 19.5, 6, 0]]);
  assert.equal(quote(files, cart, 19.01).actual, 0);
  assert.equal(quote(files, 'api/bulk.js', 19.01).actual, 6);
  const fixed = patch(files, shop, 'total >= 20');
  const changed = patch(fixed, order, 'total >= 42');
  assert.match(diff(fixed, changed), /\+  if \(total >= 42\) return 6;/);
  assert.deepEqual(failures(check(changed)), []);
  assert.equal(quote(fixed, order, 42).actual, 0);
  assert.equal(quote(changed, order, 41.99).actual, 0);
  assert.equal(quote(changed, order, 42).actual, 6);
});
