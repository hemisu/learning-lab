'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rag = require('../assets/rag.js');
const {buildIndex, search, replayMemory, statusTrace, discover} = require('../assets/agent-knowledge.js');

test('补查只追尚缺的条款，引用保留原文位置，达到预算或重复时不再查询', () => {
  const index = buildIndex(rag, 'context');
  const once = search(rag, index, 'rewrite', 1);
  assert.equal(once.reason, '次数用完');
  assert.deepEqual(once.answers.map(a => a.value), [8, null]);
  const same = search(rag, index, 'repeat', 3);
  assert.equal(same.steps.length, 1);
  assert.match(same.reason, /重复/);
  const both = search(rag, index, 'rewrite', 3);
  assert.deepEqual(both.steps.map(s => s.missing), [1, 0]);
  assert.equal(both.steps[1].query, rag.CASES.dispatch.query);
  assert.deepEqual(both.answers.map(a => a.cites), [['SH2@0-21'], ['SH2@39-60']]);
  assert.deepEqual(both.answers.map(a => a.value), [8, 2]);
  for (const chunk of index) {
    const doc = rag.DOCS.find(d => d.id === chunk.docId);
    assert.ok(rag.active(doc));
    assert.equal(chunk.original, Array.from(doc.text).slice(chunk.start, chunk.end).join(''));
  }
});

test('切块开销来自返回的文本，补查无进展提前停止，标题不能充当答案', () => {
  const run = mode => search(rag, buildIndex(rag, mode), 'rewrite', 3);
  assert.deepEqual(['fixed', 'sentence', 'context'].map(mode => run(mode).read), [32, 42, 64]);
  const fixed = run('fixed');
  assert.equal(fixed.steps.length, 2);
  assert.match(fixed.reason, /没有新增/);
  assert.deepEqual(fixed.answers.map(a => a.value), [null, null]);
  const altered = {...rag, DOCS:rag.DOCS.filter(d => d.id === 'SH2').map(d => ({
    ...d, title:rag.CASES.dispatch.statement, text:d.text.split('。')[0].replace('8元','9元') + '。'
  }))};
  const result = search(altered, buildIndex(altered, 'context'), 'rewrite', 3);
  assert.deepEqual(result.answers.map(a => a.value), [9, null]);
});

test('临时要求只影响当次，更正重设期限，过期当天不回滚，读取隔离账户', () => {
  const once = replayMemory('once', 5, true);
  assert.equal(once.atWrite, '只列总价');
  assert.equal(once.selected.value, '分列书款和运费');
  assert.equal(once.remaining, 2);
  assert.equal(replayMemory('once', 7, true).current, null);
  const revised = replayMemory('revise', 10, true);
  assert.equal(revised.selected.source, 'P2');
  assert.equal(revised.remaining, 1);
  assert.equal(replayMemory('revise', 11, true).current, null);
  for (const event of ['once','revise','clash','private','tool','forget']) {
    assert.equal(replayMemory(event, 5, false).selected, null);
  }
});

test('冲突暂停读取，撤回淘汰记录，隐私和外来指令不得写入或续期', () => {
  const conflict = replayMemory('clash', 5, true);
  assert.equal(conflict.pending, true);
  assert.equal(conflict.selected, null);
  assert.equal(replayMemory('forget', 5, true).current, null);
  for (const event of ['tool','private']) {
    assert.deepEqual(replayMemory(event, 5, true).selected,
      {source:'P1', value:'分列书款和运费', expires:7});
    assert.equal(replayMemory(event, 7, true).selected, null);
  }
});

test('缓存只匹配连续前缀，追加保留旧状态，尾部替换不必重算旧记录', () => {
  for (const size of [400,800]) {
    const [head, tail, append] = ['head','tail','append'].map(mode => statusTrace(mode, 3, size));
    assert.deepEqual(head.map(r => r.matched), [0,1200,1200]);
    assert.deepEqual(tail.map(r => r.matched), [0,1200+size,1200+2*size]);
    assert.deepEqual(append.map(r => r.matched), [0,1200+size+80,1200+2*(size+80)]);
    assert.equal(head[2].compute - tail[2].compute, 2*size);
    assert.equal(append[2].compute, tail[2].compute);
    assert.equal(append[2].total - tail[2].total, 160);
    assert.deepEqual(append[2].bars.map(b => b.id), ['v1','v2','v3']);
    assert.deepEqual(tail[2].bars.map(b => b.id), ['v3']);
  }
});

test('发现按标签计分，扩大候选无法找回零匹配，命中不授予生产写权限', () => {
  const query = '影子 回归 行数';
  assert.deepEqual(discover('验收','2').missing, ['test_log','row_diff']);
  assert.deepEqual(discover('回归','2').missing, ['row_diff']);
  assert.deepEqual(discover(query,'1').missing, ['row_diff']);
  assert.deepEqual(discover(query,'2').missing, []);
  assert.equal(discover(query,'2').tokens, 40 + 2*120);
  assert.equal(discover(query,'all').tokens, 4*120);
  const restricted = discover(query, '2', 'logs');
  assert.deepEqual(restricted.missing, []);
  assert.deepEqual(restricted.denied, ['row_diff']);
  assert.equal(restricted.tokens, discover(query,'2').tokens);
  assert.deepEqual(discover(query,'2').denied, []);
  const production = discover('生产 修复 回归','2');
  assert.equal(production.found[0].id, 'prod_fix');
  assert.equal(production.found[0].allowed, false);
  assert.deepEqual(production.missing, ['row_diff']);
});

test('三章手算题与实验的成本、时间和前缀差额一致', () => {
  for (const [file, id, answer] of [
    ['rag', 'ak-rag-cost', 11*2],
    ['context-state-memory', 'ak-memory-expiry', 4+7-10],
    ['context-engineering-protocols', 'ak-status-cost', 2*400]
  ]) {
    const html = fs.readFileSync(path.join(__dirname, '..', file+'.html'), 'utf8');
    assert.ok(html.includes('id="' + id + '" data-answer="' + answer + '"'));
    assert.ok(html.includes('src="assets/agent-knowledge.js'));
    assert.ok(html.includes('href="assets/agent-knowledge.css'));
  }
});
