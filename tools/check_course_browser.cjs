'use strict';
// Real-browser layout and UI-wiring checks. Numerical correctness and pedagogy
// require the independent chapter tests and learner exercises as well.
// Requires Playwright and a local static server. Output stays under lab-runs/.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
function option(name, fallback) {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
}
const pages = args.includes('--all')
  ? Object.values(JSON.parse(fs.readFileSync(path.join(root, 'chapter-status.json'), 'utf8')))
    .filter(chapter => chapter.status === 'ready').map(chapter => chapter.href)
  : option('--pages', 'environment-setup.html,llm-architecture-overview.html').split(',');
const widths = option('--widths', '320,390,768,1280,1920,2560').split(',').map(Number);
const base = new URL(option('--base', 'http://127.0.0.1:8765/'));
assert.equal(base.hostname, '127.0.0.1', 'Only the local preview server is allowed');
assert(widths.every(n => Number.isInteger(n) && n >= 280 && n <= 3840));
assert(pages.every(p => /^[a-z0-9-]+\.html$/.test(p) && fs.existsSync(path.join(root, p))));
const output = path.resolve(root, option('--output', 'lab-runs/browser'));
assert(output.startsWith(path.join(root, 'lab-runs') + path.sep));
fs.mkdirSync(output, {recursive: true});
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
async function layout(page) {
  return page.evaluate(() => {
    const width = innerWidth, extent = document.documentElement.scrollWidth;
    const duplicateIds = [...document.querySelectorAll('[id]')].map(e => e.id)
      .filter((id, i, all) => all.indexOf(id) !== i);
    const suspects = extent > width + 1 ? [...document.querySelectorAll('main *')].filter(e => {
      const box = e.getBoundingClientRect();
      return box.width > 0 && box.right > width + 1;
    }).slice(0, 15).map(e => ({tag: e.tagName, id: e.id, class: e.className?.baseVal ?? e.className,
      text: e.textContent.trim().slice(0, 100)})) : [];
    return {width, extent, duplicateIds, suspects,
      nav: Boolean(document.querySelector('#lessonToc a, .course-nav nav a'))};
  });
}
async function quizWiring(page) {
  const outcomes = [];
  for (const form of await page.locator('form.numeric-exercise, form.choice-exercise').all()) {
    if (!await form.isVisible()) continue;
    const id = await form.getAttribute('id');
    assert(id, 'A graded exercise needs a stable id to record progress');
    const answer = await form.getAttribute('data-answer');
    const numeric = await form.evaluate(e => e.classList.contains('numeric-exercise'));
    const button = form.locator('button[type=submit],button:not([type]),input[type=submit]').first();
    assert(await button.count(), id + ': exercise has no submit control');
    const feedback = form.locator('.feedback');
    if (numeric) {
      const input = form.locator('input').first();
      await input.fill(''); await button.click();
      const blocked = await input.evaluate(e => !e.validity.valid);
      if (!blocked) assert.notEqual(await feedback.getAttribute('data-state'), 'correct', id + ': empty accepted');
      await input.fill(String(Number(answer) + Math.max(100, Math.abs(Number(answer)) * 2)));
      await button.click();
      assert.notEqual(await feedback.getAttribute('data-state'), 'correct', id + ': wrong accepted');
      await input.fill(answer); await button.click();
    } else {
      await button.click();
      assert.notEqual(await feedback.getAttribute('data-state'), 'correct', id + ': empty accepted');
      const radios = form.locator('input[type=radio]');
      const values = await radios.evaluateAll(es => es.map(e => e.value));
      const wrong = values.findIndex(v => v !== answer);
      if (wrong >= 0) {
        await radios.nth(wrong).check(); await button.click();
        assert.notEqual(await feedback.getAttribute('data-state'), 'correct', id + ': wrong accepted');
      }
      assert(values.includes(answer), id + ': configured choice missing');
      await radios.nth(values.indexOf(answer)).check(); await button.click();
    }
    assert.equal(await feedback.getAttribute('data-state'), 'correct', id + ': correct not rendered');
    outcomes.push(id);
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('learning-lab-progress-v1')), null,
    'Preview must not write learning records');
  return outcomes;
}
async function targeted(page, file) {
  const checks = await require('./lineage_browser_checks.cjs')(page, file);
  if (file === 'ai-glossary.html') {
    await page.fill('#termSearch', 'Terminal User Interface');
    assert.equal(await page.innerText('#entryEn'), 'TUI');
    await page.click('#saveTerm');
    await page.selectOption('#termGroup', 'saved');
    assert.equal(await page.locator('#termList a').count(), 1);
    assert.equal(await page.evaluate(() => localStorage.getItem('learning-lab-saved-terms-v1')), null);
    await page.click('#saveTerm');
    assert(await page.isVisible('#emptyTerms'));
    await page.click('#resetTerms');
    await page.selectOption('#termGroup', '界面与开发工具');
    assert.equal(await page.innerText('#entryEn'), 'CLI');
    await page.focus('#termList [aria-current]');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.innerText('#entryEn'), 'GUI');
    await page.click('#frequent a[href="#term-skill"]');
    await page.waitForFunction(() => document.querySelector('#entryEn').textContent === 'Skill');
    assert.equal(await page.inputValue('#termGroup'), '');
    assert.match(await page.locator('#entryLesson').getAttribute('href'), /context-engineering-protocols\.html\?preview=1#protocols$/);
    await page.reload();
    assert.equal(await page.innerText('#entryEn'), 'Skill');
    for (const ui of ['cli','tui','gui']) {
      await page.click('[data-ui="' + ui + '"]');
      assert(await page.isVisible('[data-view="' + ui + '"]'));
      assert.match(await page.innerText('#screenResult'), /可售 3 本/);
    }
    await page.uncheck('#useStock');
    assert.equal(await page.innerText('#screenResult'), 'B07 · 尚未核实库存');
    await page.check('#useStock');
    assert.match(await page.innerText('#screenResult'), /可售 3 本/);
    checks.push('search, ephemeral preview favorites, categories, keyboard, bookmark reload, interface and tool access');
  }
  if (file === 'recommendation-benchmark.html') {
    const scores = page.locator('#benchScores tr td:nth-child(2)');
    assert.deepEqual(await scores.allTextContents(), ['2 / 4', '0 / 4', '20 / 40', '24 / 40']);
    assert.match(await page.innerText('#secondRank'), /第 2 名/);
    await page.click('#benchNext');
    assert.match(await page.innerText('#secondRank'), /第 1 名/);
    await page.click('#benchPrev');
    await page.selectOption('#benchReader', '3');
    assert.match(await page.innerText('#benchCandidates'), /目标书 F/);
    await page.focus('#benchNegatives');
    await page.keyboard.press('ArrowRight');
    assert.equal(await scores.last().innerText(), '16 / 40');
    await page.keyboard.press('End');
    assert(await page.isDisabled('#benchNext'));
    await page.selectOption('#benchK', '2');
    assert.deepEqual(await scores.allTextContents(), ['2 / 4', '4 / 4', '2 / 4', '4 / 4']);
    assert.equal(await page.innerText('#benchScores tr:last-child td:last-child'), '0.631');
    await page.click('#benchReset');
    assert.match(await page.innerText('#benchSummary'), /全库中甲领先.*乙领先/);
    checks.push('paired draws, change in winner, full-catalog agreement, discount and reset');
  }
  if (file === 'jepa.html') {
    assert.match(await page.innerText('#jepaDistance'), / = 4\.25$/);
    await page.click('#jepaStep');
    assert.match(await page.innerText('#jepaDistance'), / = 4\.0625$/);
    await page.selectOption('#jepaMode', 'position');
    await page.selectOption('#jepaAction', '-1');
    await page.click('#jepaStep');
    assert.equal(await page.innerText('#jepaPrediction'), '[1.25, 0]');
    await page.selectOption('#jepaMode', 'constant');
    assert.equal(await page.innerText('#jepaStates'), '1 / 8');
    assert.match(await page.innerText('#jepaDistance'), / = 0$/);
    assert(await page.isDisabled('#jepaStep'));
    await page.selectOption('#jepaMode', 'texture');
    await page.selectOption('#jepaTexture', '1');
    assert.equal(await page.innerText('#jepaStates'), '2 / 8');
    assert.equal(await page.innerText('#jepaLocation'), '位置已丢失');
    await page.click('#jepaReset');
    assert.equal(await page.innerText('#jepaStates'), '8 / 8');
    assert(await page.isEnabled('#jepaStep'));
    checks.push('position update, reverse action, constant and texture-only encoders, reset');
  }
  if (file === 'moe-paper.html') {
    assert.equal(await page.locator('#mpRouteTable tr').count(), 3);
    assert.match(await page.locator('#mpRouteSummary').innerText(), /y = 2；L = y²\/2 = 2/);
    assert.match(await page.locator('#mpGradient').innerText(), /∂L\/∂z = \[0, 0, 0\]/);
    await page.selectOption('#mpGate', 'probability');
    assert.match(await page.locator('#mpRouteSummary').innerText(), /y = 1；L = y²\/2 = 0.5/);
    assert.match(await page.locator('#mpGradient').innerText(), /\[0.5, -0.333333, -0.166667\]/);
    await page.selectOption('#mpK', '2');
    await page.selectOption('#mpGate', 'normalized');
    assert.match(await page.locator('#mpRouteSummary').innerText(), /y = 0.8；L = y²\/2 = 0.32/);
    await page.selectOption('#mpK', '1');
    await page.selectOption('#mpNoise', '0.5');
    assert.match(await page.locator('#mpRouteSummary').innerText(), /选中 E1/);
    await page.selectOption('#mpOffset', '1');
    assert.match(await page.locator('#mpRouteSummary').innerText(), /选中 E0/);
    for (const [name, count, loss] of [['balanced', '[2, 2]', '1'], ['tied', '[4, 0]', '1'],
      ['collapsed', '[4, 0]', '1.8'], ['below-uniform', '[3, 1]', '0.885']]) {
      await page.selectOption('#mpBalanceCase', name);
      assert.equal(await page.locator('#mpBalanceTable tr').count(), 4);
      const text = await page.locator('#mpBalanceSummary').innerText();
      assert(text.includes('硬计数 = ' + count));
      assert(text.includes('N Σᵢ fᵢPᵢ = ' + loss + '；'));
    }
    await page.click('#mpReset');
    for (const [id, value] of [['mpK', '1'], ['mpGate', 'normalized'], ['mpNoise', '0'],
      ['mpOffset', '0'], ['mpBalanceCase', 'balanced']]) {
      assert.equal(await page.locator('#' + id).inputValue(), value);
    }
    assert.match(await page.locator('#mpRouteSummary').innerText(), /y = 2；L = y²\/2 = 2/);
    checks.push('MoE gate outputs and gradients; controlled perturbation; four load counterexamples; complete reset');
  }
  if (['long-context.html','llm-evaluation.html','reliability.html'].includes(file)) {
    assert.match(await page.locator('#ev2Summary').innerText(),/7\/12[\s\S]*85\.7%/);
    await page.selectOption('#ev2Threshold','0.45');
    assert.match(await page.locator('#ev2Summary').innerText(),/0\/12[\s\S]*风险 未定义/);
    await page.selectOption('#ev2Split','test');
    assert.equal(await page.locator('#ev2Threshold').inputValue(),'0.35');
    assert(await page.locator('#ev2Threshold').isDisabled());
    assert.match(await page.locator('#ev2Summary').innerText(),/8\/12[\s\S]*87\.5%/);
    await page.selectOption('#ev2Case','9');await page.selectOption('#ev2Scenario','omit');
    assert.match(await page.locator('#ev2Summary').innerText(),/事实正确率 100\.0%[\s\S]*完整性 50\.0%[\s\S]*齐全正确 否/);
    await page.click('#ev2Reset');
    assert.equal(await page.locator('#ev2Split').inputValue(),'validation');
    assert.equal(await page.locator('#ev2Scenario').inputValue(),'recorded');
    checks.push('new frozen real-model record: validation-only threshold, fixed test decision, omitted-field denominator, reset');
    const recorded = await page.evaluate(() => EvaluationEncodingEvidence);
    assert.equal(await page.locator('#enc3Summary tbody tr').count(), 5);
    assert.equal(await page.locator('#enc3Case option').count(), 12);
    for (const split of ['validation', 'test']) {
      await page.selectOption('#enc3Split', split);
      const counts = await page.locator('#enc3Summary tbody tr').evaluateAll(rows =>
        rows.map(row => [...row.cells].slice(1, 4).map(cell => cell.textContent)));
      assert.deepEqual(counts, ['constant_unknown', 'record_rule', 'original', 'permuted', 'direct'].map(method => {
        const s = recorded.summary[split][method];
        return [s.correct_cases + '/12', s.correct_fields + '/16', '16/16'];
      }));
    }
    const pairIndex = recorded.results.test.original.findIndex(row => row.requested_keys.length === 2);
    await page.selectOption('#enc3Case', String(pairIndex));
    assert.equal(await page.locator('#enc3Field option').count(), 2);
    const key = recorded.results.test.original[pairIndex].requested_keys[1];
    await page.selectOption('#enc3Field', key);
    for (const method of ['original', 'permuted', 'direct']) {
      await page.selectOption('#enc3Method', method);
      const field = recorded.results.test[method][pairIndex].fields.find(field => field.key === key);
      const rows = await page.locator('#enc3Candidates tbody tr').evaluateAll(rows =>
        rows.map(row => [...row.cells].map(cell => cell.textContent)));
      assert.deepEqual(rows, field.candidates.map((c, i) => [c.value, c.output, String(c.token_ids.length),
        c.sequence_logprob.toFixed(5), field.conditional_probabilities[i].toFixed(5)]));
      assert.equal(await page.locator('#enc3Tokens tbody tr').count(), field.candidates.reduce((n, c) => n + c.tokens.length, 0));
      const prompt = JSON.parse(await page.locator('#enc3Prompt').innerText());
      assert.deepEqual(prompt.messages, field.messages);
      assert.deepEqual(prompt.prompt_ids, field.prompt_ids);
      assert.match(await page.locator('#enc3Comparison').innerText(), new RegExp(key));
    }
    await page.click('#enc3Reset');
    assert.equal(await page.locator('#enc3Split').inputValue(), 'validation');
    assert.equal(await page.locator('#enc3Method').inputValue(), 'original');
    assert.equal(await page.locator('#enc3Case').inputValue(), '0');
    assert.equal(await page.locator('#enc3Field option').count(), 1);
    checks.push('v3 frozen five-method baselines, full denominators, paired-field selection, three encodings, per-token records and reset');
  }
  if (file === 'small-recommender-project.html') {
    assert.match(await page.locator('#cpRecSummary').innerText(), /完整6请求[\s\S]*分母5[\s\S]*0\.400000[\s\S]*0\.326186/);
    await page.selectOption('#cpSlice', 'cold');
    assert.equal(await page.locator('#cpRecRows tr').count(), 1);
    assert.match(await page.locator('#cpRecRows').innerText(), /P01-B → P01-A → P01-D[\s\S]*0\.630930/);
    await page.selectOption('#cpSlice', 'zero');
    assert.match(await page.locator('#cpRecRows').innerText(), /不定义/);
    assert.match(await page.locator('#cpRecSummary').innerText(), /完整6请求[\s\S]*分母5/);
    await page.selectOption('#cpSlice', 'all');
    await page.selectOption('#cpMethod', 'popular');
    assert.equal(await page.locator('#cpRecRows tr').count(), 6);
    assert.match(await page.locator('#cpRecSummary').innerText(), /0\.500000[\s\S]*0\.387501/);
    checks.push('CPU capstone method and slice controls preserve complete denominators, undefined metrics and stronger baseline');
  }
  if (file === 'recommender-assistant-project.html') {
    assert.match(await page.locator('#cpAgentSummary').innerText(), /交付6、合理拒绝1、失败5[\s\S]*工具3次/);
    assert.equal(await page.locator('#cpResponseRows tr').count(), 5);
    await page.selectOption('#cpActualTask', 'Q02');
    assert.match(await page.locator('#cpAgentSummary').innerText(), /intent_mismatch[\s\S]*工具0次/);
    assert.equal(await page.locator('#cpResponseRows tr').count(), 1);
    await page.selectOption('#cpActualRepeat', '1');
    await page.selectOption('#cpActualTask', 'Q12');
    assert.match(await page.locator('#cpAgentSummary').innerText(), /第2轮[\s\S]*失败5/);
    await page.selectOption('#cpRecoveryCase', 'lost');
    assert.match(await page.locator('#cpRecoveryResult').innerText(), /unknown[\s\S]*3\s*条/);
    await page.selectOption('#cpRecoveryCase', 'replaced');
    assert.match(await page.locator('#cpRecoveryResult').innerText(), /拒绝/);
    checks.push('actual finite-menu model responses and failed tasks remain in full denominator; persisted unknown and ledger replacement rejection');
  }
  if (file === 'text-recommendation-lab.html') {
    assert.match(await page.locator('#trSummary').innerText(),/120个用户[\s\S]*43个有测试正例[\s\S]*77个无测试正例[\s\S]*953/);
    await page.selectOption('#trSlice','no_train_positive');
    assert.match(await page.locator('#trSummary').innerText(),/160/);
    assert.match(await page.locator('#trRows').innerText(),/3\/160/);
    await page.selectOption('#trDimension','user');
    assert.equal(await page.locator('#trSlice option').count(),2);
    assert.match(await page.locator('#trSummary').innerText(),/28个用户[\s\S]*10个有测试正例[\s\S]*18个无测试正例[\s\S]*128/);
    assert.match(await page.locator('#trRows').innerText(),/-0\.056547/);
    await page.selectOption('#trSlice','no_train_history');
    assert.match(await page.locator('#trSummary').innerText(),/92个用户[\s\S]*33个有测试正例[\s\S]*59个无测试正例[\s\S]*825/);
    assert.match(await page.locator('#trInterpretation').innerText(),/统一回退到热门/);
    const rows = await page.locator('#trRows tr').all();
    assert.equal(rows.length, 8);
    for (const row of rows) {
      const cells = await row.locator('td').allInnerTexts();
      assert.equal(cells[1], '33');
      assert.equal(cells[2], '0.124848');
      assert.equal(cells[4], '0.000000');
      assert.equal(cells[6], '0.000000');
    }
    await page.click('#trReset');
    assert.equal(await page.locator('#trDimension').inputValue(),'item');
    assert.equal(await page.locator('#trSlice').inputValue(),'all');
    assert.equal(await page.locator('#trRows tr').count(),8);
    checks.push('real text encoder comparison retains complete positive denominator and cold item failures; reset');
  }
  if (file === 'llm-reranking-lab.html') {
    await page.selectOption('#trOrder','3');
    assert.match(await page.locator('#trSummary').innerText(),/H→B→G→D→C→E/);
    await page.selectOption('#trMode','free');
    assert.match(await page.locator('#trSummary').innerText(),/有效0\/3/);
    assert.equal(await page.locator('#trRows tr').count(),3);
    await page.click('#trReset');
    assert.equal(await page.locator('#trRows tr').count(),6);
    checks.push('real model order sensitivity and invalid raw responses remain visible; host-constrained interface distinguished');
  }
  if (file === 'tiny-language-model-project.html') {
    await page.selectOption('#pdSelect','resume');
    assert.match(await page.locator('#pdTable').innerText(),/0\.004251/);
    await page.selectOption('#pdSelect','files');
    assert.match(await page.locator('#pdSummary').innerText(),/45/);
    assert.match(await page.locator('#pdTable').innerText(),/2561782/);
    await page.click('#pdReset');
    assert.equal(await page.locator('#pdSelect').inputValue(),'quality');
    checks.push('relocated project evidence, optimizer-reset failure, exact artifact identity and reset');
  }
  if (['long-context.html','llm-evaluation.html','reliability.html','multimodal.html'].includes(file)) {
    if (file === 'long-context.html') {
      await page.selectOption('#epSelect','2');await page.selectOption('#epMode','retrieved');
      assert.match(await page.locator('#epSummary').innerText(),/RED[\s\S]*严格格式失败/);
    } else if (file === 'llm-evaluation.html') {
      await page.selectOption('#epMode','diagnostic');
      assert.match(await page.locator('#epSummary').innerText(),/7\/24[\s\S]*12\/24/);
    } else if (file === 'reliability.html') {
      await page.selectOption('#epSelect','test');await page.selectOption('#epMode','0');
      assert.match(await page.locator('#epSummary').innerText(),/8\/8[\s\S]*100[\s\S]*0\.4649/);
    } else {
      await page.selectOption('#epSelect','center_occluded');
      assert.match(await page.locator('#epSummary').innerText(),/0\.0083/);
      await page.selectOption('#epSelect','cropped_border_changed');
      assert.match(await page.locator('#epSummary').innerText(),/0\.0000/);
    }
    await page.click('#epReset');
    checks.push('real probe selection preserves strict vs diagnostic grading and stated window/vision limits; reset');
  }
  if (file === 'preference-learning.html') {
    await page.selectOption('#ptRmCandidate','1'); await page.selectOption('#ptRmSplit','test');
    assert.match(await page.locator('#ptRmSummary').innerText(),/独立数值正确3→2/);
    await page.selectOption('#ptVoteA','chosen'); await page.selectOption('#ptVoteB','rejected');
    assert.match(await page.locator('#ptVotesResult').innerText(),/存在分歧/);
    await page.selectOption('#ptVoteB','chosen');
    assert.match(await page.locator('#ptVotesResult').innerText(),/两票一致/);
    checks.push('reward preference differs from independent content oracle; disagreement remains explicit');
  }
  if (file === 'dpo.html') {
    await page.selectOption('#ptDpoCandidate','1'); await page.selectOption('#ptDpoPair','D1');
    assert.equal(await page.locator('#ptDpoRows tr').count(),9);
    await page.selectOption('#ptDpoReduction','mean');
    await page.selectOption('#ptDpoPair','DV2');
    assert.equal(await page.locator('#ptDpoRows tr').count(),10);
    await page.selectOption('#ptCacheChange','tokenizer_sha256');
    assert.match(await page.locator('#ptCacheResult').innerText(),/拒绝复用/);
    await page.selectOption('#ptCacheChange','none');
    assert.match(await page.locator('#ptCacheResult').innerText(),/绑定一致/);
    checks.push('actual chosen/rejected token logprob lengths; identity-bound reference cache');
  }
  if (file === 'training-memory-engineering.html') {
    await page.selectOption('#ptMemoryStage','2'); await page.check('#ptOmitSteps');
    assert.match(await page.locator('#ptMemorySummary').innerText(),/差额100字节/);
    await page.selectOption('#ptMemoryStage','0');
    assert.match(await page.locator('#ptMemorySummary').innerText(),/差额0字节/);
    checks.push('actual persistent storage ledger distinguishes Adam step scalars from activation/peak memory');
  }
  if (['training-data.html','scaling-compute-budget.html','method-selection.html'].includes(file)) {
    if (file === 'training-data.html') {
      await page.selectOption('#dbSelect','known-validation-origin-or-near-match');
      assert.equal(await page.locator('#dbRows tr').count(),1);
      assert.match(await page.locator('#dbRows').innerText(),/injected:validation-copy/);
    } else if (file === 'scaling-compute-budget.html') {
      await page.selectOption('#dbSelect','64');
      assert.match(await page.locator('#dbSummary').innerText(),/36032[\s\S]*0\.120000/);
      assert.match(await page.locator('#dbRows').innerText(),/1\.200921/);
      assert.equal(await page.locator('#dbPlot circle').count(),3);
    } else {
      await page.selectOption('#dbSelect','oracle');
      assert.match(await page.locator('#dbSummary').innerText(),/严格正确0\/4[\s\S]*命中4\/4/);
      await page.selectOption('#dbSelect','retrieval');
      assert.match(await page.locator('#dbSummary').innerText(),/命中0\/4/);
      assert.equal(await page.locator('#dbRows tr').count(),4);
    }
    await page.click('#dbReset');
    assert.equal(await page.locator('#dbSelect').evaluate(e=>e.selectedIndex),0);
    checks.push('versioned real records, explicit failed cases and denominators, reset');
  }
  if (file === 'rl-foundations.html') {
    const initial = await page.locator('#rlVarianceSummary').innerText();
    await page.selectOption('#rlVarianceN', '32');
    assert.match(await page.locator('#rlVarianceSummary').innerText(), /128 个固定种子，每批 N = 32。无基线时均值 -0\.0557/);
    assert.notEqual(await page.locator('#rlVarianceSummary').innerText(), initial);
    assert.equal(await page.locator('#rlVariancePlot circle').count(), 256);
    checks.push('128 seeded batches for each of two baselines; finite sample estimates vary');
  }
  if (file === 'ppo-rlhf.html') {
    await page.selectOption('#ppoGaeLambda', '0');
    assert.match(await page.locator('#ppoGaeResult').innerText(), /Â₀=0\.140/);
    await page.selectOption('#ppoGaeLambda', '1');
    assert.match(await page.locator('#ppoGaeResult').innerText(), /Â₀=0\.500/);
    checks.push('frozen trajectory GAE endpoints match independent hand calculation');
  }
  if (file === 'group-relative-policy.html') {
    await page.selectOption('#grTokenLength', '8');
    assert.match(await page.locator('#grReductionResult').innerText(), /loss=-0\.400[\s\S]*loss=1\.156/);
    checks.push('response and global-token reductions have explicitly different denominators');
  }
  if (file === 'generative-rlvr.html') {
    await page.selectOption('#rvUpdate', '4');
    assert.match(await page.locator('#rvSummary').innerText(), /actor 均值 0\.000000[\s\S]*本组优势全0/);
    await page.fill('#rvCandidate', '5'); await page.click('#rvRewardRun');
    assert.match(await page.locator('#rvRewardResult').innerText(), /严格训练奖励 1[\s\S]*独立任务检查 1/);
    await page.click('#rvReset');
    assert.match(await page.locator('#rvRewardResult').innerText(), /1\.2[\s\S]*严格训练奖励 0[\s\S]*独立任务检查 0/);
    checks.push('zero-advantage group still has non-actor updates; exploitable reward differs from strict task oracle; reset');
  }
  if (file === 'lora.html') {
    await page.selectOption('#amMethod', 'qv');
    await page.selectOption('#amSeed', '33');
    assert.match(await page.locator('#amSummary').innerText(), /112\s*参数[\s\S]*1920[\s\S]*2\/48/);
    assert.equal(await page.locator('#amRows tr').count(), 8);
    await page.click('#amReset');
    assert.equal(await page.locator('#amMethod').inputValue(), 'full');
    assert.equal(await page.locator('#amSeed').inputValue(), '11');
    checks.push('real PEFT target-module comparison, shared update budget, retained failed seed, reset');
  }
  if (file === 'qlora.html') {
    await page.selectOption('#amMerge', 'requant');
    assert.match(await page.locator('#amSummary').innerText(), /1\.083267e-2[\s\S]*(?:没有运行|未调用)\s*bitsandbytes/);
    await page.click('#amReset');
    assert.match(await page.locator('#amSummary').innerText(), /2\.428613e-17/);
    checks.push('actual packed NF4 CPU example distinguishes float merge from requantization');
  }
  const inferenceModes = {
    'generation-sampling.html': ['sample', /已发token\s*54[\s\S]*正确\s*13/],
    'context-instructions.html': ['few', /首候选严格正确\s*1\/4[\s\S]*多数票严格正确\s*1\/4/],
    'grouped-query-attention.html': ['2', /1536[\s\S]*0\.287261/],
    'kv-cache.html': ['2', /1\.236243[\s\S]*0\.208319[\s\S]*0\.015633/],
    'moe-routing.html': ['1', /0\.019072[\s\S]*4 \/ 8 \/ 4[\s\S]*7支路/],
    'inference-throughput.html': ['cutoff', /未完成\s*6[\s\S]*全部已发token\s*2/],
    'quantization.html': ['quality', /1\.106037[\s\S]*1\.107824[\s\S]*291\.17/],
    'distillation.html': ['biased_soft', /0\.260848[\s\S]*26\.67%[\s\S]*86\.67%/],
  };
  if (inferenceModes[file]) {
    const [mode, expected] = inferenceModes[file];
    await page.selectOption('#ifSelect', mode);
    assert.match(await page.locator('#ifSummary').innerText(), expected);
    await page.click('#ifReset');
    assert.equal(await page.locator('#ifSelect').evaluate(e => e.selectedIndex), 0);
    checks.push('recorded CPU experiment selection retains negative results and denominator; reset');
  }
  if (['sft-samples.html', 'sft-loss.html'].includes(file)) {
    assert.equal(await page.locator('#scRows tr').count(), 3);
    await page.selectOption('#scSample', '1');
    assert.equal(await page.locator('#scRows tr').count(), 10);
    await page.uncheck('#scTargets');
    assert.equal(await page.locator('#scRows tr').count(), 46);
    if (file === 'sft-loss.html') {
      await page.selectOption('#scReduction', 'sample');
      assert.match(await page.locator('#scLoss').innerText(), /10\.799477/);
      await page.selectOption('#scReduction', 'double');
      assert.match(await page.locator('#scLoss').innerText(), /10\.809014.*故意错误/);
    }
    await page.click('#scReset');
    assert.equal(await page.locator('#scRows tr').count(), 3);
    checks.push('actual single/multi-turn target IDs; ignored positions retained; saved reduction vs wrong shift; reset');
  }
  if (file === 'llm-introduction.html') {
    await page.selectOption('#tfSelect', 'training');
    assert.match(await page.locator('#tfSummary').innerText(), /参数\s*更新/);
    await page.selectOption('#tfSelect', 'kv');
    assert.match(await page.locator('#tfSummary').innerText(), /临时KV激活[\s\S]*参数\s*固定/);
    await page.click('#tfReset');
    checks.push('weights vs temporary cache distinction; reset');
  }
  if (file === 'language-model-probability.html') {
    await page.selectOption('#tfSelect', 'count');
    assert.match(await page.locator('#tfSummary').innerText(), /0\.810930[\s\S]*1\.224745/);
    await page.selectOption('#tfSelect', 'logit');
    assert.match(await page.locator('#tfSummary').innerText(), /有效目标\s*3[\s\S]*1\.386294/);
    await page.click('#tfReset');
    checks.push('shared NLL interface with independently derived total and target count');
  }
  if (file === 'tokenizer.html') {
    await page.selectOption('#tfSelect', '2');
    assert.match(await page.locator('#tfSummary').innerText(), /码点\s*3[\s\S]*字素簇\s*1[\s\S]*UTF-8字节\s*11[\s\S]*token\s*11/);
    await page.selectOption('#tfSelect', '6');
    assert.match(await page.locator('#tfSummary').innerText(), /<bos>hello[\s\S]*模板后共7token/);
    await page.click('#tfReset');
    checks.push('actual byte-BPE emoji counts and duplicated special-token template');
  }
  if (file === 'text-representations.html') {
    await page.selectOption('#tfSelect', '3');
    assert.match(await page.locator('#tfSummary').innerText(), /0\.194909[\s\S]*未来扰动对过去影响\s*0/);
    await page.click('#tfReset');
    assert.match(await page.locator('#tfSummary').innerText(), /双语境最大差\s*0\.000000/);
    checks.push('same embedding and context-dependent hidden activations; future cannot change earlier causal state');
  }
  if (file === 'model-families.html') {
    await page.selectOption('#tfSelect', 'bert');
    assert.match(await page.locator('#tfSummary').innerText(), /有效监督目标\s*2[\s\S]*-100, -100, 7, 8, -100/);
    await page.selectOption('#tfSelect', 't5');
    assert.match(await page.locator('#tfSummary').innerText(), /0, 30, 7, 8, 31/);
    await page.selectOption('#tfSelect', 'gpt');
    assert.match(await page.locator('#tfSummary').innerText(), /有效监督目标\s*6/);
    await page.click('#tfReset');
    checks.push('official BERT/T5/GPT2 target counts and shift conventions');
  }
  if (file === 'modern-decoder-details.html') {
    await page.selectOption('#tfSeed', '7');
    await page.selectOption('#tfSelect', 'swiglu_pre');
    assert.match(await page.locator('#tfSummary').innerText(), /2928[\s\S]*1\.723455[\s\S]*0\.015503/);
    await page.selectOption('#tfSelect', 'rms_pre');
    assert.match(await page.locator('#tfSummary').innerText(), /2868/);
    await page.click('#tfReset');
    checks.push('paired seed architecture comparison retains worse outcome and unequal normalization parameter counts');
  }
  if (file === 'agent-verification.html') {
    await page.selectOption('#afRevisionMode', 'current');
    assert.match(await page.locator('#afRevisionSummary').innerText(), /2 → 6；净增 4/);
    await page.selectOption('#afRevisionMode', 'stale');
    assert.match(await page.locator('#afRevisionSummary').innerText(), /2 → 1；净增 -1/);
    checks.push('frozen drafts with current vs stale checker; net corrections include regressions');
  }
  if (file === 'agent-recovery.html') {
    await page.selectOption('#afRecoveryCase', 'commit503');
    assert.match(await page.locator('#afRecoverySummary').innerText(), /unknown.*1 笔/);
    await page.selectOption('#afRecoveryCase', 'pre503');
    assert.match(await page.locator('#afRecoverySummary').innerText(), /failed.*0 笔/);
    await page.selectOption('#afRecoveryCase', 'cancel');
    assert.match(await page.locator('#afRecoverySummary').innerText(), /unknown.*1 笔/);
    checks.push('ambiguous acknowledgement differs from known precommit rejection; cancellation preserves existing effect');
  }
  if (file === 'agent-evaluation.html') {
    assert.match(await page.locator('#afEvaluationSummary').innerText(), /15\/18 = 83\.3%/);
    await page.check('#afDropFailures');
    assert.match(await page.locator('#afEvaluationSummary').innerText(), /15\/15 = 100\.0%.*分母无效/);
    await page.uncheck('#afDropFailures');
    checks.push('removing failed trials is explicitly an invalid denominator');
  }
  if (file === 'multi-agent-collaboration.html') {
    assert.match(await page.locator('#afCollaborationSummary').innerText(), /6200/);
    for (const mode of ['omitted','stale','duplicate']) {
      await page.selectOption('#afCollaborationCase', mode);
      assert.match(await page.locator('#afCollaborationSummary').innerText(), /阻止合并/);
    }
    await page.selectOption('#afCollaborationCase', 'normal');
    checks.push('missing, stale and duplicated delegation cannot be merged');
  }
  if (file === 'llm-optimizer-recipes.html') {
    assert.match(await page.locator('#lrMemory').innerText(), /16388[\s\S]*388[\s\S]*8192/);
    await page.selectOption('#lrFactor', 'rank1');
    assert.match(await page.locator('#lrFactorVerdict').innerText(), /重建恰好相同/);
    await page.fill('#lrRows', '0');
    assert.equal(await page.locator('#lrMemory').innerText(), '');
    assert(await page.locator('#lrMemoryError').innerText());
    await page.selectOption('#lrMethod', 'muon');
    await page.selectOption('#lrSeed', '33');
    assert.match(await page.locator('#lrMetrics').innerText(), /1\.641774[\s\S]*45868/);
    await page.click('#lrReset');
    assert.match(await page.locator('#lrMetrics').innerText(), /1\.595690/);
    checks.push('factor counterexample and separable case; invalid state dimensions clear output; recorded seed failure preserved; reset');
  }
  if (file === 'inference-service-architecture.html') {
    const seekEvent = async (event, request, prefixHit) => {
      const index=await page.evaluate(({event,request,prefixHit})=>{
        const t=InferenceEvidence[document.querySelector('#serviceTrace').value];
        return t.events.findIndex(e=>e.event===event&&e.request===request&&(prefixHit===undefined||e.prefix_hit===prefixHit));
      },{event,request,prefixHit});
      assert(index>=0);
      const slider=page.locator('#serviceEvent');
      await slider.press('Home');
      for(let i=0;i<index;i++)await slider.press('ArrowRight');
    };
    await seekEvent('admit','R0');
    assert.equal(await page.locator('.service-pool .current-owner').count(),2);
    await seekEvent('token','R1');
    assert.match(await page.locator('#serviceSummary').innerText(),/自身缓存 5 个位置[\s\S]*合计保留 2048 B/);
    await page.selectOption('#serviceTrace', 'lifecycle');
    assert.match(await page.locator('#serviceTraceOutput').innerText(), /"completed":5,"cancelled":1,"rejected":1/);
    assert.match(await page.locator('#serviceSummary').innerText(), /完成\s*5[\s\S]*取消\s*1[\s\S]*拒绝\s*1/);
    await seekEvent('execute_start','R1',true);
    assert.match(await page.locator('#serviceSummary').innerText(),/跳过本次提示前向/);
    await page.selectOption('#serviceTrace', 'cutoff');
    assert.match(await page.locator('#serviceTraceOutput').innerText(), /"unfinished":6/);
    await page.click('#serviceLast');
    assert.match(await page.locator('#serviceTraceOutput').innerText(), /shutdown[\s\S]*最终空闲块=16\/16/);
    assert.equal(await page.locator('.service-pool strong').allTextContents().then(a=>a.filter(item=>item==='空闲').length),16);
    await page.click('#serviceReset');
    checks.push('recorded completion/cancellation/rejection counts; cutoff retains unfinished requests; final resource release; reset');
  }
  if (file === 'inference-performance.html') {
    await page.selectOption('#perfSlots', '2');
    await page.selectOption('#perfCache', 'true');
    assert.match(await page.locator('#perfOutput').innerText(), /重复7次[\s\S]*25695\.93[\s\S]*E2E（至清理开始）=0\.8336 ms/);
    assert.match(await page.locator('#perfSummary').innerText(), /25695\.9/);
    await page.selectOption('#perfCache', 'false');
    assert.match(await page.locator('#perfSummary').innerText(), /峰值0 B/);
    await page.click('#perfReset');
    checks.push('selected measured configuration and all repetitions; no-cache logical KV scope; reset');
  }
  if (file === 'architecture-capstone.html') {
    await page.fill('#capBlocks', '24');
    await page.locator('#capBlocks').dispatchEvent('input');
    assert.match(await page.locator('#capBudgetOutput').innerText(), /65920 B[\s\S]*超出/);
    assert.match(await page.locator('#capSummary').innerText(), /没有运行此配置/);
    await page.click('#capReset');
    assert.match(await page.locator('#capBudgetOutput').innerText(), /57728 B[\s\S]*满足/);
    checks.push('independent weight plus KV budget; unmeasured counterfactual identified; reset');
  }
  if (file === 'context-state-memory.html') {
    const result = () => page.locator('#afMemoryResult').innerText().then(JSON.parse);
    assert.equal((await result()).input_tokens_education, 221);
    assert.equal((await result()).constraints_retained, false);
    await page.selectOption('#afMemoryStrategy', 'retrieval');
    assert.equal((await result()).input_tokens_education, 238); assert.equal((await result()).constraints_retained, true);
    await page.selectOption('#afMemoryStrategy', 'summary');
    assert.equal((await result()).input_tokens_education, 125); assert.equal((await result()).constraints_retained, true);
    await page.selectOption('#afMemoryStrategy', 'omit_shipping'); assert.equal((await result()).constraints_retained, false);
    await page.fill('#afMemoryBudget', '1'); assert.match(await page.locator('#afMemoryResult').innerText(), /至少.*2/);
    await page.fill('#afMemoryBudget', '2'); assert.equal((await result()).input_tokens_education, 2);
    await page.fill('#afMemoryBudget', ''); assert.match(await page.locator('#afMemoryResult').innerText(), /不能留空/);
    await page.click('#afMemoryReset'); assert.equal((await result()).input_tokens_education, 221);
    checks.push('recent/retrieval/summary constraints; missing shipping; empty-wire budget rejection; reset');
  }
  if (file === 'pretrained-adaptation.html') {
    assert.equal(await page.locator('#paTargetCount').innerText(), '3');
    assert.equal(await page.locator('#paPredictor').innerText(), '53 → 54');
    await page.selectOption('#paAuditMode', 'prompt'); assert.equal(await page.locator('#paTargetCount').innerText(), '56');
    await page.selectOption('#paAuditMode', 'shift'); assert.equal(await page.locator('#paPredictor').innerText(), '52 → 54');
    await page.selectOption('#paAuditMode', 'stop'); assert.equal(await page.locator('#paTargetCount').innerText(), '1');
    await page.selectOption('#paSplit', 'retention'); await page.selectOption('#paModel', 'lora');
    assert.equal(await page.locator('#paResponseRows tr').count(), 6);
    assert.match(await page.locator('#paScoreExplanation').innerText(), /2 \+ 2 is 4/);
    await page.click('#paReset'); assert.equal(await page.locator('#paTargetCount').innerText(), '3');
    assert.equal(await page.locator('#paResponseRows tr').count(), 8);
    checks.push('mask denominators, extra shift, retained failures and format/content distinction, reset');
  }
  if (file === 'llm-application.html') {
    const result = () => page.locator('#afParsed').innerText().then(JSON.parse);
    assert.equal((await result()).candidate.total_fen, 13800);
    await page.fill('#afQuestion', 'QH02 三本');
    assert.match(await page.locator('#afParsed').innerText(), /重新解析/);
    await page.click('#afParse'); assert.equal((await result()).candidate.status, 'need_info');
    await page.fill('#afQuestion', 'QH01 QH02 3 本'); await page.click('#afParse');
    assert.match(await page.locator('#afParsed').innerText(), /需要澄清/);
    for (const quantity of ['2.5','-1','1e3','2.0','+2','.5','2．5','－1','＋2','2，5']) {
      await page.fill('#afQuestion', `请报价 QH02 ${quantity} 本。`); await page.click('#afParse');
      const output = await page.locator('#afParsed').innerText();
      assert(!output.includes('"status": "quoted"'), quantity + ': partial quantity was quoted');
      assert.match(output, /需要澄清|数量写法不支持|need_info/);
    }
    await page.click('#afReset'); assert.equal((await result()).execution_count, 0);
    checks.push('parse, stale-output invalidation, missing quantity, ambiguous IDs, reset without execution');
  }
  if (file === 'rag.html') {
    const result = () => page.locator('#afRagResult').innerText().then(JSON.parse);
    assert.equal((await result()).can_answer, false);
    await page.selectOption('#afRagMode', 'present'); assert.equal((await result()).can_answer, true);
    await page.click('#afRagReset'); assert.equal((await result()).current_evidence_recalled, false);
    checks.push('reranking cannot restore missing evidence; recalled evidence and reset');
  }
  if (file === 'tool-calling.html') {
    const count = () => page.locator('#afToolResult').innerText().then(JSON.parse).then(r => r.accepted_count);
    assert.equal(await count(), 2);
    await page.selectOption('#afToolFault', 'swapped'); assert.equal(await count(), 0);
    await page.selectOption('#afToolFault', 'tampered'); assert.equal(await count(), 1);
    await page.click('#afToolReset'); assert.equal(await count(), 2);
    checks.push('reverse arrival, swapped IDs, tampered arguments, reset');
  }
  if (file === 'agent-workflows.html') {
    const result = () => page.locator('#afLoopResult').innerText().then(JSON.parse);
    assert.equal((await result()).next, 'quote B');
    await page.fill('#afLoopRemaining', '0'); assert.match((await result()).reason, /tool_budget_exhausted/);
    await page.fill('#afLoopRemaining', ''); assert.match(await page.locator('#afLoopResult').innerText(), /非负整数/);
    await page.click('#afLoopReset'); assert.equal((await result()).executed_tools, 0);
    checks.push('observation-based proposal, exhausted budget, invalid input, reset without execution');
  }
  if (file === 'environment-setup.html') {
    assert.match(await page.locator('#tensorResult').innerText(), /2\.5, 3\.5, 4\.5/);
    await page.selectOption('#tensorAxis', '1');
    assert.match(await page.locator('#tensorResult').innerText(), /重新计算/);
    await page.click('#tensorRun');
    assert.match(await page.locator('#tensorResult').innerText(), /\[2, 5\]/);
    await page.fill('#tensorInput', '[[1],[2,3]]'); await page.click('#tensorRun');
    assert.match(await page.locator('#tensorResult').innerText(), /未执行/);
    await page.click('#tensorReset');
    assert.match(await page.locator('#tensorResult').innerText(), /2\.5, 3\.5, 4\.5/);
    checks.push('axis change invalidates; independent row/column values; invalid shape; reset');
  }
  if (file === 'llm-architecture-overview.html') {
    assert.match(await page.locator('#archResult').innerText(), /3392 bytes/);
    await page.selectOption('#archMode', 'infer');
    assert.match(await page.locator('#archResult').innerText(), /976 bytes/);
    await page.fill('#archTokens', '');
    assert.match(await page.locator('#archPhase').innerText(), /未计算/);
    await page.fill('#archTokens', '0');
    assert.match(await page.locator('#archResult').innerText(), /848 bytes/);
    await page.click('#archReset');
    assert.match(await page.locator('#archResult').innerText(), /3392 bytes/);
    checks.push('train/infer byte counts; blank rejected; zero cache accepted; reset');
  }
  if (file === 'learning-guide.html') {
    await page.click('#guideRecommend');
    assert(await page.locator('#guidePlan').isVisible());
    const remedial = await page.locator('#guidePlan').innerText();
    assert(remedial.indexOf('M.01：') < remedial.indexOf('M.04：'));
    assert(remedial.indexOf('M.02：向量与点积') < remedial.indexOf('M.10：'));
    assert.match(remedial, /这两题没有检验求导|这两题没有检验SVD/);
    assert(await page.locator('#guidePlan a[href*="route=llm"]').count());
    await page.selectOption('#guideGoal', 'foundation');
    await page.selectOption('#guideDepth', 'implementation');
    await page.click('#guideRecommend');
    const foundation = await page.locator('#guidePlan > ol a').evaluateAll(es => es.map(e => e.getAttribute('href')));
    assert.equal(foundation.at(-1), 'training-diagnostics.html?preview=1');
    assert(foundation.indexOf('numerical-stability.html?preview=1') < foundation.length - 1);
    assert.match(await page.locator('#guidePlan').innerText(), /实现层收尾/);
    await page.selectOption('#guideGoal', 'agent');
    assert(!await page.locator('#guidePlan').isVisible());
    await page.click('#guideRecommend');
    assert.match(await page.locator('#guidePlan').innerText(), /G\.10/);
    await page.click('#guideReset');
    assert(!await page.locator('#guidePlan').isVisible());
    checks.push('route generation; foundation diagnosis entry after numerical prerequisites without quiz gating; target change invalidates; staged agent route; reset');
  }
  if (file === 'model-config-architecture.html') {
    for (let i = 0; i < 3; i++) await page.click('#configNext');
    assert.match(await page.locator('#configResult').innerText(), /494,032,768/);
    assert.match(await page.locator('#configResult').innerText(), /1572864 bytes/);
    await page.uncheck('#configTie');
    assert.doesNotMatch(await page.locator('#configResult').innerText(), /唯一参数/);
    for (let i = 0; i < 3; i++) await page.click('#configNext');
    assert.match(await page.locator('#configResult').innerText(), /630,167,424/);
    assert.match(await page.locator('#configResult').innerText(), /1572864 bytes/);
    await page.click('#configReset'); await page.selectOption('#configKV', '14');
    for (let i = 0; i < 3; i++) await page.click('#configNext');
    assert.match(await page.locator('#configResult').innerText(), /11010048 bytes/);
    await page.selectOption('#configLength', '1024');
    for (let i = 0; i < 3; i++) await page.click('#configNext');
    assert.match(await page.locator('#configResult').innerText(), /88080384 bytes/);
    await page.click('#configReset');
    checks.push('official unique parameter ledger; untied head; 7x KV cache; workload scaling; stale result cleared');
  }
  if (file === 'single-device-training.html') {
    for (let i = 0; i < 3; i++) await page.click('#memoryNext');
    assert.match(await page.locator('#memoryResult').innerText(), /参数 276992；梯度 276992；AdamW tensor 554084/);
    await page.selectOption('#profileMode', 'checkpoint');
    assert.match(await page.locator('#memoryResult').innerText(), /checkpoint profiler追踪CPU峰值 1239508/);
    await page.selectOption('#parameterDtype', '2');
    assert.match(await page.locator('#memoryResult').innerText(), /反事实[\s\S]*没有实测/);
    await page.click('#memoryReset');
    assert.match(await page.locator('#memoryResult').innerText(), /梯度 0；AdamW tensor 0/);
    checks.push('real storage stages; measured CPU peak; counterfactual precision labeled; reset');
  }
  if (file === 'distributed-data-parallel.html') {
    await page.selectOption('#ddpSplit', 'unequal'); await page.selectOption('#ddpWeight', 'ranks');
    assert.match(await page.locator('#ddpResult').innerText(), /本地平均梯度 -2 \/ -10/);
    assert.match(await page.locator('#ddpResult').innerText(), /归约结果 -6；真正全局目标梯度 -8；误差 2/);
    await page.selectOption('#ddpWeight', 'tokens');
    assert.match(await page.locator('#ddpResult').innerText(), /归约结果 -8；真正全局目标梯度 -8；误差 0/);
    const full = JSON.parse(await page.locator('#samplerResult').innerText());
    await page.selectOption('#ddpTail', 'drop_last_true');
    const dropped = JSON.parse(await page.locator('#samplerResult').innerText());
    assert.notDeepEqual(full, dropped);
    await page.selectOption('#ddpEpoch', '1');
    assert.notDeepEqual(JSON.parse(await page.locator('#samplerResult').innerText()), dropped);
    await page.click('#ddpReset');
    assert.equal(await page.locator('#ddpSplit').inputValue(), 'equal');
    checks.push('unequal token count exposes wrong rank mean; weighted objective; sampler tail and epoch; reset');
  }
  if (file === 'transformer-paper.html') {
    for (let i = 0; i < 3; i++) await page.click('#paperNext');
    assert.match(await page.locator('#paperResult').innerText(), /0\.66667, 0\.33333, 0\.00000/);
    assert.match(await page.locator('#paperResult').innerText(), /1\.33333, 1\.00000/);
    await page.selectOption('#paperType', 'self');
    for (let i = 0; i < 3; i++) await page.click('#paperNext');
    assert.match(await page.locator('#paperResult').innerText(), /1\.00000, 0\.00000, 0\.00000/);
    await page.selectOption('#paperValid', '0');
    assert.match(await page.locator('#paperResult').innerText(), /没有有效注意力分布/);
    await page.click('#paperReset');
    assert.doesNotMatch(await page.locator('#paperResult').innerText(), /没有有效/);
    checks.push('independent 2/3 and 1/3 attention; causal row; all-masked error; reset');
  }
  if (file === 'pytorch-decoder-lab.html') {
    await page.selectOption('#shiftMode', 'same');
    assert.match(await page.locator('#shiftStatus').innerText(), /复制输入/);
    await page.selectOption('#shiftMode', 'double');
    assert.match(await page.locator('#shiftStatus').innerText(), /末端还缺少标签/);
    await page.click('#shiftReset');
    assert.match(await page.locator('#shiftStatus').innerText(), /有效目标 5 个，含 EOS/);
    checks.push('same-position and double-shift faults; exactly one shift includes EOS; reset');
  }
  if (file === 'transformer-decoder.html') {
    const baseline = await page.locator('#bridgeResult').innerText();
    await page.uncheck('#bridgePosition');
    assert.notEqual(await page.locator('#bridgeResult').innerText(), baseline);
    await page.click('#bridgeReset');
    assert.equal(await page.locator('#bridgeResult').innerText(), baseline);
    checks.push('position ablation changes bridge output; reset preserves default evidence');
  }
  if (file === 'training-diagnostics.html') {
    await page.selectOption('#tdFault', 'accumulate'); await page.click('#tdStep');
    await page.selectOption('#tdGuess', 'none'); await page.click('#tdCheck');
    assert.match(await page.locator('#tdFeedback').innerText(), /一致/);
    await page.click('#tdStep'); await page.selectOption('#tdGuess', 'gradient'); await page.click('#tdCheck');
    assert.match(await page.locator('#tdFeedback').innerText(), /一致/);
    await page.selectOption('#tdFault', 'nonfinite'); await page.click('#tdStep');
    assert.match(await page.locator('#tdStatus').innerText(), /有效更新 0.*尝试 1/);
    assert(await page.locator('#tdStep').isDisabled());
    await page.click('#tdDefault');
    assert(!await page.locator('#tdStep').isDisabled());
    checks.push('gradient residue first diverges on second step; nonfinite step blocked without update; reset');
  }
  if (file === 'diffusion-language-models.html') {
    assert.match(await page.locator('#dmTrainReadout').innerText(), /0\.236/);
    await page.locator('#dmTime').press('Home');
    assert.match(await page.locator('#dmTrainReadout').innerText(), /遮住 0 格/);
    for (const [rule, rounds, pairCount] of [['confidence', 2, 40], ['parallel', 1, 20], ['right', 2, 35]]) {
      await page.selectOption('#dmPolicy', rule);
      for (let i = 0; i < rounds; i++) await page.click('#dmNext');
      assert.match(await page.locator('#dmDecodeReadout').innerText(), new RegExp(pairCount+'/100'));
      assert(await page.locator('#dmNext').isDisabled());
    }
    checks.push('mask supervision, parallel proposals, conditional recomputation in both orders');
  }
  if (file === 'multimodal-generation.html') {
    const cells = page.locator('#mgGrid .mg-tile strong');
    await page.click('#mgNext');
    assert.equal(await cells.first().textContent(), 'ID 1');
    assert.match(await page.locator('#mgReadout').innerText(), /右上，P\(亮\)=0\.8/);
    await page.selectOption('#mgDraw', '0.9');
    await page.click('#mgNext');
    assert.equal(await cells.first().textContent(), 'ID 0');
    assert.match(await page.locator('#mgReadout').innerText(), /右上，P\(亮\)=0\.2/);
    await page.selectOption('#mgRoute', 'flow');
    await page.click('#mgNext');
    assert.deepEqual(await cells.allTextContents(), ['z = 0.55', 'z = -0.05', 'z = -0.4', 'z = -0.1']);
    await page.selectOption('#mgSteps', '2');
    await page.click('#mgNext'); await page.click('#mgNext');
    assert.deepEqual(await cells.allTextContents(), ['z = 1.2', 'z = 0.8', 'z = -1.1', 'z = -0.9']);
    assert(await page.locator('#mgNext').isDisabled());
    await page.click('#mgReset');
    assert.match(await page.locator('#mgProgress').innerText(), /0 \/ 2/);
    checks.push('first-code intervention, next-site probabilities, Euler updates of all four sites, endpoint and reset');
  }
  if (file === 'distillation.html') {
    assert.match(await page.locator('#opdMean').innerText(), /0\.048/);
    await page.selectOption('#opdSource', 'student');
    assert.match(await page.locator('#opdVisit').innerText(), /前缀 B/);
    assert.match(await page.locator('#opdMean').innerText(), /0\.145/);
    await page.selectOption('#opdDirection', 'reverse');
    assert.match(await page.locator('#opdMean').innerText(), /0\.167/);
    checks.push('fixed draw with teacher and student prefixes; KL direction changes independently');
  }
  if (file === 'speculative-decoding.html') {
    const outputBars = page.locator('#specBars .spec-token-group .spec-bar-row:last-of-type .spec-percent');
    assert.deepEqual(await outputBars.allTextContents(), ['20%', '50%', '30%']);
    await page.selectOption('#specRule', 'target');
    assert.deepEqual(await outputBars.allTextContents(), ['28%', '50%', '22%']);
    await page.selectOption('#specRule', 'residual');
    await page.selectOption('#specPreset', 'equal');
    assert.match(await page.locator('#specMassReadout').innerText(), /拒绝概率 0%/);
    await page.selectOption('#specPreset', 'disjoint');
    assert.deepEqual(await outputBars.allTextContents(), ['0%', '70%', '30%']);
    assert.match(await page.locator('#specMassReadout').innerText(), /拒绝概率 100%/);
    const symbols = page.locator('#specEmitted b');
    assert.deepEqual(await symbols.allTextContents(), ['A', 'C']);
    await page.locator('#specU2').press('Home');
    assert.deepEqual(await symbols.allTextContents(), ['A', 'B', 'C']);
    await page.locator('#specU1').press('End');
    assert.deepEqual(await symbols.allTextContents(), ['C']);
    assert(await page.locator('#specU2').isDisabled());
    assert.match(await page.locator('#specPath').innerText(), /丢弃 B/);
    checks.push('output masses under exact and biased rules; equal and disjoint support; first rejection, second rejection, and full acceptance');
  }
  if (file === 'flash-attention-paper.html') {
    await page.click('#flashNext'); await page.click('#flashNext');
    let state = JSON.parse(await page.locator('#flashOutput').textContent());
    assert.equal(state.当前状态.alpha, 0.5);
    assert.equal(state.当前状态.l, 3);
    assert.equal(state.当前状态.a, 11);
    assert(Math.abs(state.最终对照.online - 11/3) < 1e-14);
    await page.selectOption('#flashMode', 'broken');
    await page.click('#flashNext'); await page.click('#flashNext');
    state = JSON.parse(await page.locator('#flashOutput').textContent());
    assert.equal(state.最终对照.online, 3);
    assert(Math.abs(state.最终对照.绝对误差 - 2/3) < 1e-14);
    await page.selectOption('#flashMode', 'prefixMask');
    await page.click('#flashNext');
    assert.match(await page.locator('#flashReading').innerText(), /尚未定义/);
    await page.click('#flashNext');
    assert.equal(JSON.parse(await page.locator('#flashOutput').textContent()).最终对照.online, 5);
    await page.selectOption('#flashMode', 'empty');
    assert.match(await page.locator('#flashOutput').textContent(), /错误/);
    assert(await page.locator('#flashNext').isDisabled());
    await page.click('#flashReset');
    assert.equal(JSON.parse(await page.locator('#flashOutput').textContent()).已处理块, 0);
    checks.push('online softmax independent hand values; missing rescaling negative case; empty row rejected; reset');
  }
  if (file === 'architecture-evolution.html') {
    assert.equal(await page.locator('#gdrUpdated').textContent(),'[3.5, 2]');
    await page.selectOption('#gdrScenario','overlap');
    assert.equal(await page.locator('#gdrUpdated').textContent(),'[2.14, 3.52]');
    await page.selectOption('#gdrScenario','lower');
    await page.locator('#gdrAlpha').press('End');
    await page.locator('#gdrBeta').press('End');
    assert.equal(await page.locator('#gdrUpdated').textContent(),'[1, 4]');
    checks.push('gated delta memory with oblique interference and directed correction');

    let r=JSON.parse(await page.locator('#evolutionOutput').innerText());
    assert.deepEqual(r.lastKeys,[5,6,7]);assert.equal(r.pairs,21);assert.equal(r.stateBytes.gqa,512);
    await page.selectOption('#evolutionMode','sparse');
    r=JSON.parse(await page.locator('#evolutionOutput').innerText());
    assert.deepEqual(r.lastKeys,[0,5,6,7]);assert.equal(r.pairs,26);
    await page.selectOption('#evolutionLength','16');
    r=JSON.parse(await page.locator('#evolutionOutput').innerText());
    assert.equal(r.stateBytes.gqa,1024);assert.equal(r.stateBytes.recurrentToy,24);
    await page.click('#evolutionReset');
    checks.push('visible positions and independent pair counts; growing KV versus fixed toy recurrent state; reset');
  }
  if (file === 'moe-systems.html') {
    const params=page.locator('#moeParameterLedger');
    assert.match(await params.innerText(),/router \[2,4\] = 8[\s\S]*唯一参数 76[\s\S]*合计 84[\s\S]*合计 152/);
    assert.match(await params.innerText(),/设备槽是部署假设[\s\S]*不是驻留内存实测/);
    for(const [value,correct] of [['92',false],['84',true]]){
      await page.locator('#moes-q2 input').fill(value);await page.locator('#moes-q2 button').click();
      assert.equal((await page.locator('#moes-q2 .feedback').getAttribute('data-state'))==='correct',correct);
    }
    for(let i=0;i<3;i++)await page.click('#moeNext');
    let r=JSON.parse(await page.locator('#moeSystemsOutput').innerText());
    const original=r.合并输出;assert.equal(r.通信账本.total,216);
    await page.selectOption('#moeLayout','balanced');
    assert.equal(JSON.parse(await page.locator('#moeSystemsOutput').innerText()).阶段,0);
    for(let i=0;i<3;i++)await page.click('#moeNext');
    r=JSON.parse(await page.locator('#moeSystemsOutput').innerText());
    assert.equal(r.通信账本.total,144);assert.deepEqual(r.合并输出,original);
    await page.selectOption('#moeCapacity','queue');
    for(let i=0;i<3;i++)await page.click('#moeNext');
    r=JSON.parse(await page.locator('#moeSystemsOutput').innerText());assert.equal(r.服务轮数,2);
    assert.deepEqual(r.合并输出,original);
    await page.selectOption('#moeCapacity','drop');
    assert.match(await params.innerText(),/容量接纳后实际涉及：42 \/ 42 \/ 25 \/ 25/);
    for(let i=0;i<3;i++)await page.click('#moeNext');
    r=JSON.parse(await page.locator('#moeSystemsOutput').innerText());assert.notDeepEqual(r.合并输出,original);
    await page.click('#moeReset');
    assert.match(await params.innerText(),/容量接纳后实际涉及：42 \/ 42 \/ 42 \/ 42/);
    checks.push('tensor-derived 8/76 ledger, hypothetical 84/152 deployment, 84 accepted and old92 rejected, drop/reset parameter use');
    checks.push('same routing outputs across device placements; separate communication bytes; queue preserves outputs while drop changes them');
  }
  if (file === 'multimodal-architecture.html') {
    let r=JSON.parse(await page.locator('#multiArchitectureOutput').innerText());
    assert.deepEqual(r.cropOriginYX,[0,84]);assert.equal(r.selectedVision,576);assert.equal(r.mergedPositions,596);
    await page.selectOption('#multiInput','portrait');await page.selectOption('#multiStage','instruction');
    await page.selectOption('#multiText','3800');
    r=JSON.parse(await page.locator('#multiArchitectureOutput').innerText());
    assert.deepEqual(r.cropOriginYX,[84,0]);assert.equal(r.trainable.language,6738939904);
    assert.equal(r.mergedPositions,4376);assert.equal(r.fitsContext,false);
    await page.click('#multiReset');
    checks.push('crop orientation; 576 patch positions; training-stage ownership; context overflow is exposed; reset');
  }
  if (file === 'sharded-training.html') {
    const first=JSON.parse(await page.locator('#shardOutput').innerText());
    await page.click('#shardNext');
    assert.notDeepEqual(JSON.parse(await page.locator('#shardOutput').innerText()),first);
    await page.selectOption('#shardWorld','1');
    const estimate=JSON.parse(await page.locator('#shardEstimate').innerText());
    assert.equal(estimate.仅FP32持久P_G_m_v估算.ZeRO3,480);
    assert.equal(JSON.parse(await page.locator('#shardOutput').innerText()).world,2);
    await page.click('#shardReset');
    assert.deepEqual(JSON.parse(await page.locator('#shardOutput').innerText()),first);
    checks.push('actual CPU phases change; static world-size estimate never rewrites measured world size; reset');
  }
  if (file === 'hybrid-parallelism.html') {
    await page.selectOption('#parallelReduction','missing');await page.selectOption('#parallelMicro','1');
    let r=JSON.parse(await page.locator('#parallelOutput').innerText());
    assert.deepEqual(r.TP手算.output,[1,2]);assert.deepEqual(r.TP手算.correctOutput,[2,4]);
    assert.equal(r.PP理想日程.makespan,4);assert.equal(r.PP理想日程.utilization,.5);assert.equal(r.PP理想日程.globalBatch,4);
    const firstStage=page.locator('.pipeline-schedule tbody tr').first().locator('td');
    assert.deepEqual(await firstStage.allTextContents(),['F0','空','空','B0']);
    await page.selectOption('#parallelMicro','8');
    r=JSON.parse(await page.locator('#parallelOutput').innerText());assert.equal(r.PP理想日程.makespan,18);assert.equal(r.PP理想日程.globalBatch,32);
    assert.equal(await firstStage.count(),18);
    assert.equal(await page.locator('.pipeline-schedule .slot-idle').count(),4);
    await page.click('#parallelReset');
    checks.push('omitted TP reduction changes output; ideal PP timeline and batch denominator; reset');
  }
  if (file === 'long-running-agents.html') {
    await page.selectOption('#longCase','after-ledger');await page.click('#longPause');
    assert.equal(await page.locator('#longContext').innerText(),'null');
    assert.deepEqual(JSON.parse(await page.locator('#longFiles').innerText()),{});
    await page.click('#longResume');await page.click('#longContinue');await page.click('#longCheck');
    let r=JSON.parse(await page.locator('#longVerdict').innerText());assert.equal(r.passed,true);assert.equal(r.publicationCount,3);
    assert(await page.locator('#longResume').isDisabled());
    await page.click('#longCheck');
    assert.equal(JSON.parse(await page.locator('#longVerdict').innerText()).publicationCount,3);
    for(const mode of ['source-drift','artifact-drift','fake-checklist']){
      await page.selectOption('#longCase',mode);await page.click('#longPause');await page.click('#longResume');await page.click('#longCheck');
      assert.match(await page.locator('#longStatus').innerText(),/已阻断/);
      assert.equal(JSON.parse(await page.locator('#longVerdict').innerText()).passed,false);
    }
    await page.click('#longReset');
    checks.push('handoff gap recovers from ledger; completed work locks resume and repeated verification preserves publication count; source/artifact drift and false completion rejected');
  }
  if (file === 'typed-agent-decisions.html') {
    await page.selectOption('#decisionKind','score');
    assert.equal(JSON.parse(await page.locator('#decisionOutput').innerText()).confidence,.25);
    await page.fill('#probabilityInput','0,0.57,0.43');
    await page.click('#decisionCalculate');
    const score=JSON.parse(await page.locator('#decisionOutput').innerText());
    assert.equal(score.confidence,.355);assert(Object.values(score).includes(1.43));
    await page.selectOption('#decisionKind','noul');
    assert(!('confidence' in JSON.parse(await page.locator('#decisionOutput').innerText())));
    await page.selectOption('#decisionKind','choice');await page.fill('#probabilityInput','0.6,0.3,0.2');await page.click('#decisionCalculate');
    assert.equal(await page.locator('#probabilityBars > div').count(),0);
    await page.click('#decisionReset');assert.equal(JSON.parse(await page.locator('#decisionOutput').innerText()).confidence,.4);
    await page.click('#gateFreeze');await page.selectOption('#gateDataset','test');await page.click('#gateEvaluate');
    let r=JSON.parse(await page.locator('#gateMetrics').innerText());assert.equal(r.total,8);assert.equal(r.accepted,5);assert.equal(r.errors,1);assert.equal(r.risk,.2);
    await page.selectOption('#gateDataset','shift');await page.click('#gateEvaluate');
    r=JSON.parse(await page.locator('#gateMetrics').innerText());assert.equal(r.accepted,5);assert.equal(r.errors,3);assert.equal(r.risk,.6);
    assert(await page.locator('#gateThreshold').isDisabled());await page.click('#gateReset');
    await page.click('#routeCheck');assert.match(await page.locator('#routeOutput').innerText(),/^denied/);
    await page.check('#routeAllowed');await page.check('#requiresWrite');await page.click('#routeCheck');
    assert.match(await page.locator('#routeOutput').innerText(),/^manual_review/);
    await page.click('#routeReset');
    checks.push('Choice/Score/Noul contracts; invalid distribution rejected; frozen validation threshold and shifted-risk denominator; confidence cannot grant permission');
  }
  if (file === 'lora-paper.html') {
    for(let i=0;i<3;i++)await page.click('#lpNext');
    assert.match(await page.locator('#lpResult').innerText(),/正确输出=-0\.637000/);
    await page.selectOption('#lpMode','double');for(let i=0;i<3;i++)await page.click('#lpNext');
    assert.match(await page.locator('#lpResult').innerText(),/正确输出=-0\.637000；当前路径=-0\.274000；若重复应用，多加量=0\.363000/);
    await page.selectOption('#lpMode','wrong-base');assert(await page.locator('#lpNext').isDisabled());
    assert.match(await page.locator('#lpResult').innerText(),/拒绝加载/);
    await page.click('#lpReset');await page.selectOption('#lpRank','4');
    assert.equal(JSON.parse(await page.locator('#lpReport').innerText()).可训练参数,56);
    checks.push('independent first LoRA update; double-merge failure; base identity refusal; actual recorded rank budget');
  }
  if (['momentum-nesterov.html', 'adaptive-optimizers.html'].includes(file)) {
    const adaptive = file === 'adaptive-optimizers.html';
    if (adaptive) await page.selectOption('#opSource', 'three');
    await page.click('#opStep');
    const sgd = page.locator('#opTable tbody tr').filter({has: page.locator('td').filter({hasText: /^sgd$/})});
    assert.equal(await sgd.locator('td').nth(3).innerText(), adaptive ? '[-2.05, 2.1]' : '[-1.85, -0.4]');
    await page.click('#opStep');
    const momentum = page.locator('#opTable tbody tr').filter({has: page.locator('td').filter({hasText: /^momentum$/})});
    assert.equal(await momentum.locator('td').nth(3).innerText(), adaptive ? '[-2.115, 2.13]' : '[-1.5875, -2.8]');
    await page.fill(adaptive ? '#opEps' : '#opEta', '0');
    assert(!await page.locator('#opResult').isVisible());
    await page.click('#opDefault');
    assert(await page.locator('#opResult').isVisible());
    assert.match(await page.locator('#opStatus').innerText(), /已观察 0 步/);
    checks.push(`independent first SGD and second momentum update; zero ${adaptive ? 'epsilon' : 'learning rate'} rejected; reset`);
  }
  if (file === 'exponential-moving-average.html') {
    const first = await page.locator('#emaTable tbody tr').first().locator('td').allTextContents();
    assert.deepEqual(first.slice(4, 8), ['0.4', '0.2', '2', '4']);
    await page.click('#emaStep'); await page.click('#emaStep');
    assert.equal(await page.locator('#emaTable tbody tr').last().locator('td').nth(4).innerText(), '0.976');
    await page.fill('#emaValues', '1,,2');
    assert(!await page.locator('#emaResult').isVisible());
    await page.click('#emaDefault');
    assert.equal(await page.locator('#emaTable tbody tr').count(), 1);
    checks.push('EMA and bias correction hand values; missing sequence element rejected; reset');
  }
  if (file === 'numerical-stability.html') {
    for (const [value, correct] of [['0',false],['0.002',false],['0.001',true],['1e-3',true]]) {
      await page.locator('#num-abs input').fill(value);
      await page.locator('#num-abs button').click();
      assert.equal((await page.locator('#num-abs .feedback').getAttribute('data-state')) === 'correct',correct);
    }
    await page.click('#numAll');
    assert.match(await page.locator('#numTable').innerText(), /Infinity/);
    assert.match(await page.locator('#numTable').innerText(), /0\.665241/);
    assert.match(await page.locator('#numTable').innerText(), /NaN/);
    await page.fill('#numH', '0');
    assert(!await page.locator('#numResult').isVisible());
    await page.click('#numDefault');
    assert.match(await page.locator('#numStatus').innerText(), /展开阶段 1\/3/);
    checks.push('overflowing naive softmax vs finite stable probabilities; zero difference step rejected; reset');
  }
  if (file === 'optimizers-learning-rate.html') {
    await page.click('#olStep');
    const rows = await page.locator('#olSummary tbody tr').evaluateAll(es => es.map(e => [...e.cells].map(c => c.textContent)));
    assert.equal(rows.length, 3);
    for (const row of rows) assert.equal(row[2], '1 / 1');
    await page.fill('#olEta', '0');
    assert(!await page.locator('#olResults').isVisible());
    await page.click('#olApply');
    assert(await page.locator('#olError').innerText());
    await page.click('#olRestore');
    assert(await page.locator('#olResults').isVisible());
    assert.deepEqual(await page.locator('#olSummary tbody tr').evaluateAll(es => es.map(e => [...e.cells].map(c => c.textContent))), rows);
    await page.click('#olReset');
    checks.push('all three methods advance once; edited settings hide stale results; invalid rate rejected; restore exact valid state');
  }
  if (file === 'deep-generalization.html') {
    await page.click('#dgIdentity'); await page.click('#dgStep');
    const status = await page.locator('#dgStatus').innerText();
    const metrics = await page.locator('#dgMetrics').innerText();
    const base = metrics.match(/基线 train=([^ ]+) \/ validation=([^；]+)/);
    const intervention = metrics.match(/干预 train=([^ ]+) \/ validation=([^。]+)/);
    assert(base && intervention);
    assert.equal(base[1], intervention[1]); assert.equal(base[2], intervention[2]);
    await page.click('#dgProbe');
    assert.equal(await page.locator('#dgStatus').innerText(), status);
    await page.fill('#dgProbeP', '1'); await page.click('#dgProbe');
    assert(await page.locator('#dgProbeError').innerText());
    assert(!await page.locator('#dgProbeTable').isVisible());
    await page.click('#dgReset');
    checks.push('identity branch matches baseline; probe does not consume training state; invalid dropout clears probe; reset');
  }
  if (file === 'convolutional-networks.html') {
    assert.match(await page.locator('#cnnStatus').innerText(), /-3/);
    await page.click('#cnnStep');
    assert.match(await page.locator('#cnnStatus').innerText(), /\(0,1\).*0/);
    await page.check('#cnnFlip');
    assert.match(await page.locator('#cnnStatus').innerText(), /\(0,0\).*3/);
    await page.click('#cnnDefault');
    assert(!await page.locator('#cnnFlip').isChecked());
    assert.match(await page.locator('#cnnStatus').innerText(), /-3/);
    checks.push('independent cross-correlation values; flipped kernel changes sign; reset');
  }
  if (file === 'recurrent-networks.html') {
    await page.fill('#rnnX', '0,0,0,0,0,0');
    await page.fill('#rnnW', '0.5'); await page.fill('#rnnH', '0');
    await page.click('#rnnAll');
    assert.match(await page.locator('#rnnStatus').innerText(), /1\.562500e-2/);
    await page.fill('#rnnW', '2'); await page.click('#rnnAll');
    assert.match(await page.locator('#rnnStatus').innerText(), /6\.400000e\+1/);
    await page.fill('#rnnX', '1,,2');
    assert(!await page.locator('#rnnResult').isVisible());
    await page.click('#rnnDefault');
    assert(await page.locator('#rnnResult').isVisible());
    checks.push('zero-state derivative chain 0.5^6 and 2^6; invalid sequence; reset');
  }
  if (file === 'model-adapters.html') {
    await page.selectOption('#responseCase', 'wrong'); await page.click('#checkResponse');
    assert.match(await page.locator('#adapterOutput').innerText(), /协议通过[\s\S]*拒绝；D 超价/);
    await page.uncheck('#responseComplete'); await page.click('#checkResponse');
    assert.match(await page.locator('#adapterOutput').innerText(), /incomplete/);
    await page.click('#resetAdapter');
    assert(await page.locator('#responseComplete').isChecked());
    assert(!await page.locator('#allowWrite').isChecked());
    checks.push('valid schema does not imply task success; incomplete response rejected; reset');
  }
  if (file === 'mcp-agent-protocols.html') {
    await page.selectOption('#protocolCase', 'version'); await page.click('#protocolRun');
    assert.match(await page.locator('#protocolStatus').innerText(), /工具执行 0.*unsupported_version_disconnect/);
    await page.selectOption('#protocolCase', 'wrong-id'); await page.click('#protocolRun');
    assert.match(await page.locator('#protocolStatus').innerText(), /工具执行 1.*response_identity_mismatch/);
    await page.click('#protocolReset');
    assert.match(await page.locator('#protocolWire').innerText(), /等待第一条消息/);
    await page.selectOption('#a2aCase', 'bad-artifact'); await page.click('#a2aRun');
    let state = JSON.parse(await page.locator('#a2aState').innerText());
    assert.match(JSON.stringify(state.child), /COMPLETED/);
    assert.match(JSON.stringify(state.parent), /FAILED/);
    await page.selectOption('#a2aCase', 'cancel-race'); await page.click('#a2aRun');
    assert.match(await page.locator('#a2aEvents').innerText(), /TaskNotCancelableError/);
    state = JSON.parse(await page.locator('#a2aState').innerText());
    assert.match(JSON.stringify(state.parent), /COMPLETED/);
    await page.click('#a2aReset');
    checks.push('unsupported version disconnects; mismatched response ID rejected after execution; independent parent validates artifact; cancel race; reset');
  }
  if (file === 'agent-harness.html') {
    await page.selectOption('#fault', 'wrong-final'); await page.click('#runLab');
    assert.match(await page.locator('#labStatus').innerText(), /failed.*工具尝试：1/);
    assert.match(await page.locator('#labEvidence').innerText(), /A, B, C/);
    await page.selectOption('#budget', '0'); await page.click('#runLab');
    assert.match(await page.locator('#labStatus').innerText(), /工具尝试：0/);
    assert.match(await page.locator('#labEvidence').innerText(), /budget_exhausted/);
    await page.click('#resetLab');
    checks.push('independent final check rejects incorrect answer; zero budget prevents execution');
  }
  if (file === 'durable-agent-execution.html') {
    await page.selectOption('#fault', 'commit-503');
    await page.click('#stepLab'); await page.click('#stepLab');
    assert.match(await page.locator('#labStatus').innerText(), /unknown/);
    assert.match(await page.locator('#labEvidence').innerText(), /业务效果数：1/);
    await page.click('#runLab');
    assert.match(await page.locator('#labStatus').innerText(), /succeeded.*工具尝试：2/);
    assert.match(await page.locator('#labEvidence').innerText(), /业务效果数：1/);
    await page.selectOption('#fault', 'new-key'); await page.click('#runLab');
    assert.match(await page.locator('#labStatus').innerText(), /failed/);
    assert.match(await page.locator('#labEvidence').innerText(), /业务效果数：2/);
    await page.click('#resetLab');
    assert.match(await page.locator('#labEvidence').innerText(), /业务效果数：0/);
    checks.push('commit then 503 remains unknown; same-key retry has one effect; new-key negative case; reset');
  }
  if (file === 'agent-tool-boundaries.html') {
    await page.selectOption('#boundaryCase', 'injected');
    await page.locator('#boundaryConfidence').focus(); await page.keyboard.press('End');
    assert.equal(await page.locator('#boundaryConfidence').inputValue(), '1');
    await page.click('#boundaryRun');
    assert.match(await page.locator('#boundaryTrace').innerText(), /tool_not_allowed/);
    assert.match(await page.locator('#boundaryStatus').innerText(), /工具尝试 0.*业务写入 0/);
    await page.selectOption('#boundaryCase', 'restricted');
    await page.click('#boundaryConfirm'); await page.click('#boundaryChange'); await page.click('#boundaryRun');
    assert.match(await page.locator('#boundaryTrace').innerText(), /confirmation_missing_or_stale/);
    await page.click('#boundaryReset'); await page.click('#boundaryRun');
    assert.match(await page.locator('#boundaryStatus').innerText(), /succeeded/);
    checks.push('confidence does not grant tool permission; stale confirmation rejected; normal read succeeds');
  }
  if (file === 'agent-trace-evaluation.html') {
    await page.check('#traceHideFailures');
    assert.match(await page.locator('#traceSummary').innerText(), /4\/9.*显示 4 行/);
    await page.selectOption('#tracePolicy', 'without-final-verifier');
    assert.match(await page.locator('#traceSummary').innerText(), /4\/9.*错误完成声明 1/);
    await page.selectOption('#tracePolicy', 'verified'); await page.selectOption('#traceVersion', 'v2');
    assert.match(await page.locator('#traceSummary').innerText(), /3\/9/);
    await page.click('#traceReset');
    assert.equal(await page.locator('#traceRows tr').count(), 9);
    await page.locator('#reportFile').setInputFiles(path.join(root, 'labs/agent_harness/evidence/evaluation-report.json'));
    await page.waitForFunction(() => document.getElementById('traceOrigin').textContent.includes('你导入'));
    assert.match(await page.locator('#traceSummary').innerText(), /4\/9/);
    const subset=JSON.parse(fs.readFileSync(path.join(root,'labs/agent_harness/evidence/evaluation-report.json'),'utf8'));
    subset.rows=subset.rows.filter(r=>r.oracle.passed);subset.changed_version_rows=subset.changed_version_rows.filter(r=>r.oracle.passed);subset.case_count=4;
    await page.locator('#reportFile').setInputFiles({name:'subset.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(subset))});
    await page.waitForFunction(()=>document.getElementById('traceSummary').textContent.includes('完整分母不符'));
    assert.equal(await page.locator('#traceRows tr').count(),0);
    await page.locator('#traceFile').setInputFiles(path.join(root, 'labs/agent_harness/evidence/commit-503-recovered.json'));
    await page.waitForFunction(() => document.getElementById('firstFailure').textContent.includes('unknown'));
    assert.match(await page.locator('#traceEvents').innerText(), /finished/);
    await page.click('#traceReset');
    checks.push('filter preserves denominator; verifier ablation and version regression; reset');
    checks.push('imports real CLI report and recovers historical unknown from successful trace');
  }
  if (file === 'react-paper.html') {
    await page.selectOption('#reactVariant', 'changed'); await page.click('#reactCompare');
    const rows = JSON.parse(await page.locator('#reactCompareResult').innerText());
    assert.equal(rows.find(r => r.mode === 'observe').answer, '南湾');
    assert.equal(rows.find(r => r.mode === 'observe').status, 'succeeded');
    assert.equal(rows.find(r => r.mode === 'fixed').status, 'failed');
    assert.equal(rows.find(r => r.mode === 'answer-only').status, 'failed');
    await page.selectOption('#reactFault', 'search-error'); await page.selectOption('#reactBudget', '4');
    await page.click('#reactRun');
    assert.match(await page.locator('#reactStatus').innerText(), /failed/);
    await page.selectOption('#reactBudget', '6'); await page.click('#reactRun');
    assert.match(await page.locator('#reactStatus').innerText(), /succeeded.*工具调用 5\/6/);
    const downloadPromise = page.waitForEvent('download'); await page.click('#reactExport');
    const download = await downloadPromise;
    const downloadPath = path.join(output, 'react-ui-export.json'); await download.saveAs(downloadPath);
    assert.equal(JSON.parse(fs.readFileSync(downloadPath)).toolCalls, 5);
    await page.click('#reactReset');
    assert.equal(await page.locator('#reactVariant').inputValue(), 'original');
    assert.match(await page.locator('#reactStatus').innerText(), /工具调用 0\/6/);
    checks.push('changed environment defeats fixed chain; budgeted retry; export actual trace; reset');
  }
  checks.push(...await require('./agent_browser_checks.cjs')(page, file));
  return checks;
}

(async () => {
  const browser = await chromium.launch({headless: true});
  const report = {schema: 'course-browser-v1', browser: browser.version(),
    scope: 'Layout, assets and UI wiring; not independent numerical or learner acceptance.', pages: []};
  try {
    for (const file of pages) {
      const evidence = {file, htmlSha256: hash(path.join(root, file)), layouts: [], errors: [], screenshots: []};
      const context = await browser.newContext({viewport: {width: 1280, height: 900}});
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (['file:', 'data:', 'blob:'].includes(url.protocol) || url.origin === base.origin) return route.continue();
        evidence.errors.push('Unexpected external request: ' + url.origin + url.pathname);
        return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', e => evidence.errors.push(e.message));
      page.on('console', e => { if (e.type() === 'error') evidence.errors.push(e.text()); });
      page.on('response', r => { if (r.status() >= 400) evidence.errors.push(r.status() + ' ' + r.url()); });
      try {
        for (const width of widths) {
          await page.setViewportSize({width, height: 900});
          await page.goto(new URL(file + '?preview=1', base).href, {waitUntil: 'load'});
          await settle(page);
          evidence.layouts.push({...await layout(page), expanded: false});
          await page.locator('details').evaluateAll(es => es.forEach(e => {e.open = true;}));
          await settle(page);
          evidence.layouts.push({...await layout(page), expanded: true});
          if ([390, 1280].includes(width)) {
            const prefix = file.replace('.html', '') + '-' + width;
            await page.screenshot({path: path.join(output, prefix + '-top.png')});
            evidence.screenshots.push(prefix + '-top.png');
            const lab = page.locator('.lab').first();
            if (await lab.count()) {
              await lab.screenshot({path: path.join(output, prefix + '-lab.png')});
              evidence.screenshots.push(prefix + '-lab.png');
            }
          }
          if (width === 390) {
            const toggle = page.locator('.nav-mobile-toggle');
            if (await toggle.count()) {
              await toggle.focus(); await page.keyboard.press('Enter');
              assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
              await page.locator('#lessonToc a').first().click();
              assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
              evidence.mobileNavigation = 'keyboard toggle and anchor close verified';
            } else {
              const legacyLink = page.locator('.course-nav nav a').first();
              assert(await legacyLink.isVisible(), 'Legacy chapter navigation must remain visible');
              await legacyLink.focus(); await page.keyboard.press('Enter');
              evidence.mobileNavigation = 'always-visible legacy anchor keyboard activation verified';
            }
          }
        }
        await page.setViewportSize({width: 1280, height: 900});
        await page.goto(new URL(file + '?preview=1', base).href, {waitUntil: 'load'});
        await page.locator('details').evaluateAll(es => es.forEach(e => {e.open = true;}));
        evidence.targeted = await targeted(page, file);
        evidence.quizUI = await quizWiring(page);
        evidence.loadedAssets = await page.locator('script[src],link[rel=stylesheet]').evaluateAll(es =>
          es.map(e => e.getAttribute('src') || e.getAttribute('href')));
        evidence.assetSha256 = Object.fromEntries(evidence.loadedAssets.filter(s => !/^https?:/.test(s)).map(s => {
          const local = s.split('?')[0]; return [local, hash(path.join(root, local))];
        }));
        await page.goto(pathToFileURL(path.join(root, file)).href + '?preview=1', {waitUntil: 'load'});
        await settle(page);
        evidence.fileProtocol = await layout(page);
        assert(evidence.fileProtocol.nav, 'Offline chapter navigation missing');
      } catch (e) { evidence.errors.push(e.stack); }
      evidence.changedDuringCheck = evidence.htmlSha256 !== hash(path.join(root, file));
      evidence.passed = !evidence.errors.length && !evidence.changedDuringCheck && evidence.layouts.every(x =>
        x.extent <= x.width + 1 && !x.duplicateIds.length && x.nav);
      report.pages.push(evidence);
      fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
      console.log(JSON.stringify({file, passed: evidence.passed,
        overflow: evidence.layouts.filter(x => x.extent > x.width + 1).map(x => ({width: x.width, expanded: x.expanded, extent: x.extent})),
        errors: evidence.errors, quizForms: evidence.quizUI?.length || 0}));
      await context.close();
    }
  } finally { await browser.close(); }
  if (report.pages.some(p => !p.passed)) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
