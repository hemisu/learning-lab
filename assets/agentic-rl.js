(function () {
  'use strict';
  const sigmoid = z => 1 / (1 + Math.exp(-z));

  // Exact expectation over all reachable trajectories. The query fee is sunk at the second choice.
  function evaluate([a, b], {cost, timeout, trustClaim}) {
    const p = sigmoid(a), q = sigmoid(b);
    const paths = [];
    function record(name, query, answer, reward, verified) {
      const prob = (query ? p : 1 - p) * (answer === null ? 1 : answer ? q : 1 - q);
      const total = reward - (query ? cost : 0);
      paths.push({name, prob, total, verified, decisions: answer === null ? 1 : 2,
        da: prob * total * (Number(query) - p),
        db: answer === null ? 0 : prob * reward * (Number(answer) - q)});
    }
    record('直接宣称完成', false, null, trustClaim ? 1 : 0, false);
    if (timeout) {
      record('查询 → 超时 → 宿主停止', true, null, 0, false);
    } else {
      record('查询 → 有回执 → 报价', true, true, 1, true);
      record('查询 → 有回执 → 放弃', true, false, 0, false);
    }
    const sum = fn => paths.reduce((n, path) => n + fn(path), 0);
    return {p, q, paths, value: sum(t => t.prob * t.total), success: sum(t => t.verified ? t.prob : 0),
      gradient: [sum(t => t.da), sum(t => t.db)]};
  }
  function step(logits, env) {
    const {gradient} = evaluate(logits, env);
    return logits.map((z, i) => z + gradient[i]);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {evaluate, step};
  if (typeof document === 'undefined') return;
  const by = id => document.getElementById(id);
  const fmt = n => n.toFixed(4);
  let logits, iteration;
  function env() {
    return {cost: Number(by('arlCost').value), timeout: by('arlTool').value === 'timeout',
      trustClaim: by('arlGrade').value === 'claim'};
  }
  function render() {
    const r = evaluate(logits, env());
    by('arlRows').replaceChildren(...r.paths.map(t => {
      const tr = document.createElement('tr');
      for (const v of [t.name, t.decisions, fmt(t.prob), fmt(t.total), fmt(t.da), fmt(t.db)]) {
        tr.insertCell().textContent = v;
      }
      return tr;
    }));
    by('arlState').textContent = '第 ' + iteration + ' 步 · 查询概率 ' + fmt(r.p) +
      ' · 拿到回执后的报价概率 ' + fmt(r.q) + ' · 期望净奖励 ' + fmt(r.value) + ' · 有证据交付率 ' + fmt(r.success);
    by('arlUpdate').textContent = '当前参数 (' + logits.map(fmt).join(', ') + ') + 梯度 (' +
      r.gradient.map(fmt).join(', ') + ') → 下一步 (' + step(logits, env()).map(fmt).join(', ') + ')';
  }
  function reset() { logits = [0, 0]; iteration = 0; render(); }
  for (const id of ['arlCost', 'arlTool', 'arlGrade']) by(id).onchange = reset;
  by('arlReset').onclick = reset;
  by('arlStep').onclick = () => { logits = step(logits, env()); iteration++; render(); };
  by('arlTen').onclick = () => {
    for (let i = 0; i < 10; i++) logits = step(logits, env());
    iteration += 10;
    render();
  };
  reset();
})();
