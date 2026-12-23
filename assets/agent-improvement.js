(function () {
  'use strict';

  // The labelled orders are independent of the candidate's lookup and comparison code.
  const rounds = {
    1: {threshold: 59},
    2: {threshold: 39, cases: [
      ['边界', '普通', 2, 39, true], ['边界', '普通', 2, 38, false],
      ['保留', '普通', 1, 48, false], ['保留', '偏远', 2, 70, false],
      ['保留', '普通', 2, 80, true], ['迁移', '合单', 2, 22 + 23, true]
    ]},
    3: {threshold: 49, cases: [
      ['边界', '普通', 3, 49, true], ['边界', '普通', 3, 48, false],
      ['保留', '普通', 2, 42, true], ['保留', '偏远', 3, 70, false],
      ['保留', '普通', 1, 52, false], ['迁移', '合单', 3, 24 + 21, false]
    ]}
  };

  function evaluate(stable, mode, fault) {
    const version = stable + 1;
    const round = rounds[version];
    const threshold = round.threshold + (fault === 'wrong' ? 1 : 0);
    const proposed = mode !== 'static';
    const valid = proposed && threshold === round.threshold && mode === 'scoped' && fault !== 'private';
    const rows = round.cases.map(([group, region, date, amount, expected]) => {
      const target = date === version && region !== '偏远';
      const previous = region === '偏远' ? 99 : rounds[Math.min(date, stable)].threshold;
      const loaded = proposed && (mode === 'append' || target) && fault !== 'miss';
      const followed = loaded && fault !== 'ignore';
      const applied = followed ? threshold : previous;
      const before = amount >= previous;
      const after = amount >= applied;
      const correct = after === expected;
      // One base read per order. Naive append loads all historical ordinary rules.
      const reads = 1 + (loaded ? (mode === 'append' ? stable : 1) : 0);
      return {group, region, date, amount, expected, target, previous, applied, before, after,
        loaded, followed, reads, correct, fixed: correct && before !== expected,
        broken: !correct && before === expected};
    });
    const count = fn => rows.filter(fn).length;
    const cost = rows.reduce((n, row) => n + row.reads, 0);
    const checks = [
      [valid, '需要核实门槛、范围和隐私'], [count(r => r.fixed) > 0, '未修好任何原错单'],
      [!count(r => r.broken), '有原本正确的订单退化'], [!count(r => !r.correct), '仍有未通过的订单'],
      [cost <= 10, '读取成本超过 10 点']
    ];
    const failures = checks.filter(([ok]) => !ok).map(([, reason]) => reason);
    return {version, threshold, proposed, valid, rows, cost, eligible: count(r => r.target),
      loaded: count(r => r.target && r.loaded), followed: count(r => r.target && r.followed),
      fixes: count(r => r.fixed), regressions: count(r => r.broken),
      before: count(r => r.before === r.expected), after: count(r => r.correct), failures};
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {evaluate};
  if (typeof document === 'undefined') return;
  const by = id => document.getElementById(id);
  const mode = by('evoMode'), fault = by('evoFault');
  let stable = 1;
  let candidate;
  const label = free => free ? '免邮' : '收费';

  function refresh(message) {
    candidate = null;
    const done = stable === 3;
    by('evoRun').disabled = mode.disabled = fault.disabled = done;
    by('evoApprove').disabled = true;
    by('evoRollback').disabled = stable === 1;
    by('evoResults').hidden = true;
    by('evoPlan').textContent = '当前稳定版 v' + stable + ' · ' + (done
      ? '两次更新均已通过。试着回滚后重新核验。'
      : '待验证 v' + (stable + 1) + '，普通地区新单满 ' + rounds[stable + 1].threshold + ' 元免邮。');
    by('evoStatus').textContent = message;
  }
  function changeVersion(next, action) {
    const item = document.createElement('li');
    item.textContent = action + ' · v' + stable + ' → v' + next;
    by('evoHistory').prepend(item);
    stable = next;
    refresh('版本已切换，上一份验收结果已失效。');
  }
  by('evoRun').onclick = () => {
    const r = candidate = evaluate(stable, mode.value, fault.value);
    by('evoMetrics').textContent = '提案' + (!r.proposed ? '未生成' : r.valid ? '有效' : '无效') +
      ' · 适用订单加载 ' + r.loaded + '/' + r.eligible + ' · 已加载中遵循 ' +
      (r.loaded ? r.followed + '/' + r.loaded : '无样本') + ' · 修复 ' + r.fixes +
      ' 单 · 退化 ' + r.regressions + ' 单';
    by('evoRows').replaceChildren(...r.rows.map(row => {
      const tr = document.createElement('tr');
      const status = row.fixed ? '修复' : row.broken ? '退化' : row.correct ? '保持正确' : '仍错';
      const values = [row.group, row.region + ' v' + row.date + ' · ' + row.amount + ' 元',
        row.loaded ? (row.followed ? '遵循' : '忽略') : '未加载', row.previous + ' → ' + row.applied,
        label(row.before) + ' → ' + label(row.after), label(row.expected), status, row.reads];
      for (const value of values) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      if (!row.correct) tr.className = 'error-text';
      return tr;
    }));
    by('evoResults').hidden = false;
    by('evoStatus').textContent = '正确 ' + r.before + '/6 → ' + r.after + '/6 · 读取 ' + r.cost +
      '/10 点。' + (r.failures.length ? '暂缓更新。' + r.failures.join('，') + '。' : '验收通过，可以批准本轮更新。');
    by('evoApprove').disabled = !!r.failures.length;
  };
  by('evoApprove').onclick = () => {
    if (candidate && !candidate.failures.length) changeVersion(candidate.version, '批准普通地区新单门槛 ' + candidate.threshold + ' 元，6/6 通过');
  };
  by('evoRollback').onclick = () => {
    if (stable > 1) changeVersion(stable - 1, '回滚');
  };
  mode.onchange = fault.onchange = () => refresh('配置已改变，请重新验收。');
  by('evoReset').onclick = () => {
    stable = 1;
    mode.value = 'append';
    fault.value = 'none';
    by('evoHistory').replaceChildren();
    refresh('先预测旧单和偏远地区订单会发生什么变化。');
  };
  by('evoReset').onclick();
})();
