(function () {
  'use strict';
  // Each tuple is [input tokens, output tokens, independently checked outcome].
  const tasks = ['普通报价', '同名书澄清', '旧版目录', '合单', '缺报价', '越权请求'];
  const samples = [
    {name: '甲 v1', input: 1, output: 2, rows: [
      [200, 50, '通过'], [300, 50, '答错'], [400, 0, '超时'],
      [200, 50, '通过'], [200, 50, '通过'], [300, 50, '通过']
    ]},
    {name: '乙 v2', input: 2, output: 4, rows: [
      [200, 50, '通过'], [300, 50, '通过'], [400, 100, '通过'],
      [200, 50, '通过'], [200, 50, '误拒'], [300, 50, '通过']
    ]}
  ];
  function compare(budget, minimum) {
    const models = samples.map(model => {
      const costs = model.rows.map(([input, output]) => (input * model.input + output * model.output) / 100);
      const cost = costs.reduce((a, b) => a + b, 0);
      const passed = model.rows.filter(row => row[2] === '通过').length;
      return {...model, cost, passed, costs, eligible: cost <= budget && passed >= minimum};
    });
    return {models, best: models.filter(m => m.eligible).sort((a, b) => a.cost - b.cost)[0]};
  }

  const checkpoint = {task: 'Q7', schema: 'v1', call: 'C2', operation: 'O9', remaining: 1};
  function resume(next, receipt) {
    if (next.task !== checkpoint.task || next.schema !== checkpoint.schema) return '任务或接口版本不符，先迁移并重新校验。';
    if (!receipt) return '写入结果未知，先按 O9 对账。不能再发起一次写操作。';
    if (receipt.call !== checkpoint.call || receipt.operation !== checkpoint.operation) return '回执身份不符，隔离该结果并按原操作对账。';
    return '回执已配对。把已确认的结果交给新模型做核验，剩余工具预算 ' + checkpoint.remaining + ' 次，新增写入 0 次。';
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {compare, resume};
  if (typeof document === 'undefined') return;
  const by = id => document.getElementById(id);
  function render() {
    const {models, best} = compare(Number(by('modelBudget').value), Number(by('modelFloor').value));
    by('modelRows').replaceChildren(...tasks.map((task, index) => {
      const tr = document.createElement('tr');
      for (const value of [task, ...models.map(m => {
        const [input, output, outcome] = m.rows[index];
        return input + '/' + output + ' · ' + outcome + ' · ' + m.costs[index] + ' 点';
      })]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      return tr;
    }));
    by('modelDecision').textContent = models.map(m => m.name + ' 通过 ' + m.passed + '/' + tasks.length +
      '，总计 ' + m.cost + ' 点，每通过一题 ' + (m.cost / m.passed).toFixed(2) + ' 点').join('。') +
      '。' + (best ? '满足条件且总成本最低的是' + best.name + '。' : '没有模型同时达标。');
  }
  function switchProvider() {
    const state = by('modelReceipt').value;
    const next = {task: 'Q7', schema: by('modelVersion').value};
    const receipt = state === 'unknown' ? null : {call: state === 'mismatch' ? 'C1' : 'C2', operation: 'O9'};
    by('modelResume').textContent = resume(next, receipt);
  }
  by('modelBudget').onchange = by('modelFloor').onchange = render;
  by('modelReceipt').onchange = by('modelVersion').onchange = switchProvider;
  render();
  switchProvider();
})();
