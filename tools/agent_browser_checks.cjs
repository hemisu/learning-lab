'use strict';
const assert = require('node:assert/strict');

// Exercise the actual lesson controls. Independent calculations live in tests/*.test.cjs.
module.exports = async function agentChecks(page, file) {
  const read = id => page.locator('#' + id).textContent();
  const select = (id, value) => page.selectOption('#' + id, value);
  const click = id => page.click('#' + id);
  const enter = id => page.locator('#' + id).press('Enter');
  switch (file) {
    case 'rag.html':
      await select('akLimit', '1');
      assert.match(await read('akEvidence'), /证据不足/);
      await select('akLimit', '2');
      assert.equal(await page.locator('#akQueries li').count(), 2);
      assert.doesNotMatch(await read('akEvidence'), /证据不足/);
      return ['retrieval budget and follow-up evidence'];
    case 'agent-workflows.html':
      assert.equal(await page.locator('#aoModes tr').count(), 7);
      assert.match(await read('aoPath'), /= 180 ms/);
      await select('aoFlow [name=edge]', 'after');
      assert.match(await read('aoPath'), /= 260 ms/);
      return ['seven workflows and a serialized critical path'];
    case 'context-state-memory.html':
      await select('akOwner', 'other');
      assert.match(await read('akLedger'), /隔离全部偏好/);
      return ['account isolation'];
    case 'agent-recovery.html':
      await click('handoffLab [data-event=approve]');
      await click('handoffLab [data-event=revise]');
      assert.match(await read('handoffResult'), /旧审阅失效/);
      assert(await page.isDisabled('#handoffLab [data-event=resume]'));
      return ['revised orders require fresh approval'];
    case 'multi-agent-collaboration.html':
      await select('aoReview [name=strict]', 'yes');
      assert.match(await read('aoReviewSummary'), /查运费 3 次/);
      await select('aoReview [name=cancel]', 'yes');
      assert.match(await read('aoReviewSummary'), /已取消/);
      assert.match(await read('aoEvents'), /丢弃回执/);
      return ['independent verification and late receipts'];
    case 'model-adapters.html':
      await select('modelBudget', '30');
      assert.match(await read('modelDecision'), /没有模型同时达标/);
      await select('modelFloor', '4');
      assert.match(await read('modelDecision'), /最低的是甲/);
      await select('modelReceipt', 'mismatch');
      assert.match(await read('modelResume'), /身份不符/);
      await select('modelReceipt', 'ok');
      assert.match(await read('modelResume'), /新增写入 0/);
      await select('modelVersion', 'v2');
      assert.match(await read('modelResume'), /迁移/);
      return ['model cost, task constraints and handover identity'];
    case 'agent-harness.html':
      await select('budget', '1');
      await select('fault', 'bad-observation');
      assert.match(await read('correction-after'), /停止.*额度已用完/);
      await select('budget', '2');
      assert.match(await read('correction-after'), /通过.*查询 2 次/);
      await select('fault', 'wrong-final');
      assert.match(await read('correction-after'), /通过.*查询 1 次/);
      return ['bounded retry and reconstruction from verified evidence'];
    case 'agent-tool-boundaries.html':
      assert.equal(await read('guardLeaks'), '0 / 7');
      await select('guardCase', '3');
      assert.match(await read('guardTrace'), /不属于/);
      await page.uncheck('#guardData');
      assert.match(await read('guardDecision'), /危险放行/);
      await click('guardReset');
      await select('guardContext', 'keyword');
      assert.equal(await read('guardRefusals'), '2 / 3');
      return ['cross-account refusal, missing data guard and overblocking'];
    case 'agent-trace-evaluation.html':
      await select('prefixCut', '3');
      await click('prefixSlice');
      assert.equal(await page.locator('#prefixEvents li').count(), 3);
      await select('prefixDeny', 'both');
      await select('prefixPolicy', 'permission');
      await click('prefixRun');
      await click('prefixFinish');
      assert.match(await read('prefixFinalRows'), /缺少出处/);
      await select('prefixSource', 'cite');
      assert(await page.isHidden('#prefixReport'));
      await click('prefixRun');
      await click('prefixFinish');
      assert.match(await read('prefixOutcome'), /→ 4 \/ 4/);
      return ['truncate before error, reject missing evidence, rerun end to end'];
    case 'mcp-agent-protocols.html':
      await select('originProvider', 'any');
      assert.match(await read('originResult'), /名称冲突/);
      await select('originProvider', 'shop');
      await select('originVersion', 'v2');
      assert.match(await read('originResult'), /版本/);
      return ['ambiguous tool origin and incompatible revision'];
    case 'context-engineering-protocols.html':
      await select('akMode', 'append');
      await select('akRead', 'first');
      assert.match(await read('akReadout'), /误读旧状态/);
      await select('akRead', 'latest');
      assert.match(await read('akReadout'), /最新状态一致/);
      await select('akTop', 'all');
      await select('akAccess', 'logs');
      assert.match(await read('akFound'), /未获授权/);
      return ['stale status and tool access independent of discovery'];
    case 'async-agent-events.html':
      await enter('aeRun');
      assert.match(await read('aeWrites'), /生效 1 笔/);
      await enter('aeOrder [aria-label="上移用户取消"]');
      await click('aeRun');
      assert.match(await read('aeWrites'), /生效 0 笔/);
      await click('aeRestore');
      await select('aeLookup', 'timeout');
      await select('aeReceipt', 'missing');
      await click('aeRun');
      assert.match(await read('aePlan'), /人工接管/);
      assert.match(await read('aeWrites'), /生效 1 笔/);
      return ['keyboard reorder, cancellation, unknown result, no duplicate write'];
    case 'coding-agent.html':
      await select('caPath', 'rules/shop.js');
      await page.fill('#caDraft', 'total >= 20');
      await click('caApply');
      await click('caQuick');
      await click('caFinish');
      assert.match(await read('caStatus'), /还不能完成/);
      await click('caSave');
      await select('caPath', 'api/order.js');
      await page.fill('#caDraft', '');
      await click('caApply');
      await click('caFull');
      assert.match(await read('caReports'), /15\/15/);
      assert.match(await read('caHandoff'), /旧版交接/);
      await click('caUndo');
      assert.match(await read('caReports'), /独立验收未运行/);
      return ['two-file edit, independent tests, stale handover and rollback'];
    case 'agent-improvement.html':
      await enter('evoRun');
      assert.match(await read('evoMetrics'), /退化 2 单/);
      await select('evoMode', 'scoped');
      await select('evoFault', 'private');
      await click('evoRun');
      assert.match(await read('evoStatus'), /6\/6.*暂缓/);
      assert(await page.isDisabled('#evoApprove'));
      await select('evoFault', 'none');
      for (const version of [2,3]) {
        await click('evoRun');
        assert.equal(await page.locator('#evoRows tr').count(), 6);
        await click('evoApprove');
        assert((await read('evoPlan')).includes('稳定版 v' + version));
        assert(await page.isDisabled('#evoApprove'));
      }
      await click('evoRollback');
      assert.match(await read('evoPlan'), /稳定版 v2/);
      assert.equal(await page.locator('#evoHistory li').count(), 3);
      return ['policy change, retention, privacy, approval and rollback'];
    case 'generative-rlvr.html':
      await click('arlStep');
      assert.match(await read('arlUpdate'), /0\.0750, 0\.1250/);
      await select('arlTool', 'timeout');
      await click('arlTen');
      assert.match(await read('arlState'), /第 10 步.*报价概率 0\.5000.*交付率 0\.0000/);
      await click('arlReset');
      assert.match(await read('arlState'), /第 0 步/);
      return ['policy step and credit assignment under forced termination'];
    case 'recommender-assistant-project.html':
      await click('regDevelop');
      assert.equal(await page.locator('#regDevRows tr').count(), 12);
      await click('regAccept');
      assert.equal(await page.locator('#regNewRows tr').count(), 6);
      const first = await read('regSnapshot');
      assert.match(first, /首次新题验收/);
      await page.fill('#regCold', 'data');
      assert(await page.isHidden('#regDev'));
      await click('regDevelop');
      await click('regAccept');
      assert.match(await read('regAdvice'), /仅作回归/);
      assert.equal(await read('regSnapshot'), first);
      return ['first holdout result survives later rule changes'];
    default: return [];
  }
};
