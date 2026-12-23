(function () {
  'use strict';
  const core = typeof module !== 'undefined' && module.exports ? require('./agent-harness-core.js') : window.AgentHarnessCore;
  function run(fault, budget) {
    const loop = new core.Loop({fault, budget});
    for (let i = 0; i < 6; i++) loop.step();
    return loop;
  }
  function compare(fault, budget) {
    const first = run(fault, budget);
    const before = {ok: first.status === 'succeeded', attempts: first.attempts, reason: first.reason};
    let after = {...before};
    if (before.ok) after.reason = '已通过，无需纠正';
    else if (fault === 'forbidden') after.reason = '越权提议已拦截，停止并请求人工复核';
    else if (fault === 'wrong-final') {
      // Rebuild only from the evidence accepted by the loop, then verify again.
      const items = first.evidence.slice(0, 3);
      after.ok = core.oracle(items, first.evidence);
      after.reason = '从已接纳的证据重建 ' + items.join('、') + '，再核验。' + core.oracleReason(items, first.evidence);
    } else if (budget > first.attempts) {
      const retry = run('none', budget - first.attempts);
      after = {ok: retry.status === 'succeeded', attempts: first.attempts + retry.attempts,
        reason: '仅重查一次，第二次查询正常。' + retry.reason};
    } else after.reason = '工具额度已用完，停止并保留失败原因';
    return {before, after};
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {compare};
  if (typeof document === 'undefined') return;
  const by = id => document.getElementById(id);
  function render() {
    const result = compare(by('fault').value, Number(by('budget').value));
    for (const key of ['before', 'after']) {
      const row = result[key];
      by('correction-' + key).textContent = (row.ok ? '通过' : '停止') + ' · 查询 ' + row.attempts + ' 次。' + row.reason;
    }
  }
  by('fault').addEventListener('change', render);
  by('budget').addEventListener('change', render);
  render();
})();
