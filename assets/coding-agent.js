(function () {
  'use strict';

  const shop = 'rules/shop.js';
  const bulk = 'rules/bulk.js';
  const cart = 'api/cart.js';
  const order = 'api/order.js';
  const wholesale = 'api/bulk.js';
  const rule = [
    'export function freeShipping(total) {',
    '  return total > 20;',
    '}'
  ].join('\n');

  function entry(name, module, guard) {
    const lines = [
      "import { freeShipping } from '../rules/" + module + ".js';",
      '',
      'export function ' + name + '(total) {'
    ];
    if (guard) lines.push('  if (' + guard + ') return 6;');
    return [...lines, '  return freeShipping(total) ? 0 : 6;', '}'].join('\n');
  }

  const baseline = Object.freeze({
    [shop]: rule, [bulk]: rule,
    [cart]: entry('cartFee', 'shop'),
    [order]: entry('orderFee', 'shop', 'total <= 20'),
    [wholesale]: entry('bulkFee', 'bulk')
  });

  // Only the five fixed teaching files are supported. No entered text is executed.
  function importedRule(source) {
    return source.match(/from '\.\.\/(rules\/\w+\.js)'/)?.[1];
  }

  function search(files, mode, query) {
    const term = query.trim().toLowerCase();
    const hits = [];
    for (const [path, source] of Object.entries(files)) {
      const symbol = source.match(/export function (\w+)\(/)[1];
      const target = importedRule(source);
      let text = path;
      let line = 1;
      if (mode === 'symbol') {
        text = symbol;
        line = source.split('\n').findIndex(s => s.startsWith('export function')) + 1;
      } else if (mode === 'caller') {
        if (!target) continue;
        text = 'freeShipping ' + target;
        line = source.split('\n').findIndex(s => s.includes('return freeShipping(')) + 1;
        if (!line) continue;
      }
      if (text.toLowerCase().includes(term)) hits.push({path, line, symbol, target});
    }
    return hits;
  }

  function condition(files, path) {
    if (path === shop) return files[path].match(/return (.+);/)[1];
    if (path === order) return files[path].match(/if \((.+)\) return 6;/)?.[1] || '';
    return null;
  }

  const comparison = /^total (>=|>|<=|<) (0|[1-9][0-9]?)$/;
  function patch(files, path, input) {
    const before = condition(files, path);
    if (before === null) throw new Error('只读文件。请确认调用方和授权范围。');
    const next = input.trim().replace(/\s+/g, ' ');
    if (!(path === order && !next) && !comparison.test(next)) {
      throw new Error('请输入 total、比较符和 0 到 99 的整数，用空格分开。只支持 >、>=、<、<=。');
    }
    if (before === next) return files;
    const source = path === order ? entry('orderFee', 'shop', next) :
      files[path].replace('return ' + before + ';', 'return ' + next + ';');
    return {...files, [path]: source};
  }

  // One editable line per file. Show the common context even for insertions/deletions.
  function diff(from, to) {
    const chunks = [];
    for (const path of Object.keys(from)) {
      if (from[path] === to[path]) continue;
      const oldLines = from[path].split('\n');
      const newLines = to[path].split('\n');
      const index = path === shop ? 1 : 3;
      const lines = ['--- a/' + path, '+++ b/' + path,
        '@@ -1,' + oldLines.length + ' +1,' + newLines.length + ' @@',
        ...oldLines.slice(0, index).map(line => ' ' + line)];
      if (condition(from, path)) lines.push('-' + oldLines[index]);
      if (condition(to, path)) lines.push('+' + newLines[index]);
      lines.push(...newLines.slice(index + Number(Boolean(condition(to, path)))).map(line => ' ' + line));
      chunks.push(lines.join('\n'));
    }
    return chunks.join('\n\n');
  }

  function compare(expression, total) {
    const [, op, value] = expression.match(comparison);
    const n = Number(value);
    switch (op) {
      case '>': return total > n;
      case '>=': return total >= n;
      case '<': return total < n;
      case '<=': return total <= n;
    }
  }

  function quote(files, path, total) {
    const source = files[path];
    const guard = condition(files, path);
    if (guard && compare(guard, total)) {
      return {actual: 6, trace: path + ':4 提前返回 6，未调用 freeShipping'};
    }
    const target = importedRule(source);
    const expression = files[target].match(/return (.+);/)[1];
    const free = compare(expression, total);
    return {actual: free ? 0 : 6, trace: path + ' → ' + target + ':2，' + expression + ' 为' + (free ? '真' : '假')};
  }

  // Fixed expectations come from the task, never from either implementation.
  const amounts = [0, 19.5, 20, 20.5, 30];
  const checks = [
    [cart, '购物车', [6, 6, 0, 0, 0]],
    [order, '结算', [6, 6, 0, 0, 0]],
    [wholesale, '批发', [6, 6, 6, 0, 0]]
  ];

  function check(files, quick) {
    const results = [];
    for (const [path, name, fees] of checks) {
      amounts.forEach((total, i) => {
        if (quick && (path !== cart || total !== 20)) return;
        const {actual, trace} = quote(files, path, total);
        results.push({path, name, total, expected: fees[i], actual, trace, pass: actual === fees[i]});
      });
    }
    return results;
  }

  function report(title, rows) {
    if (!rows) return title + '未运行';
    const failures = rows.filter(row => !row.pass);
    const summary = title + '通过 ' + (rows.length - failures.length) + '/' + rows.length;
    return [summary, ...failures.map(row => row.name + ' ' + row.total + ' 元，预期运费 ' +
      row.expected + ' 元，实际 ' + row.actual + ' 元。' + row.trace)].join('\n');
  }

  class Workspace {
    constructor() {
      this.files = baseline;
      this.history = [];
      this.revision = 0;
      this.quick = null;
      this.full = null;
      this.handoff = null;
    }
    update(files) {
      this.files = files;
      this.revision++;
      this.quick = this.full = null;
    }
    apply(path, input) {
      const next = patch(this.files, path, input);
      if (next === this.files) return false;
      this.history.push(this.files);
      this.update(next);
      return true;
    }
    undo() {
      if (!this.history.length) return false;
      this.update(this.history.pop());
      return true;
    }
    run(quick) {
      const rows = check(this.files, quick);
      if (quick) this.quick = rows;
      else this.full = rows;
      return rows;
    }
    verdict() {
      if (!this.full) return '还不能完成。请对当前版本运行独立验收。';
      if (this.full.some(row => !row.pass)) return '还不能完成。请沿失败用例的调用路径排查，修复后重验。';
      return '本次模拟的 15 项验收均通过，可以交给人复核差异。真实仓库尚未验证。';
    }
    snapshot() {
      this.handoff = {
        revision: this.revision,
        text: [
          '练习仓库 v' + this.revision + ' · 零售满 20 元包邮，批发保持原规则。',
          '只可改 rules/shop.js 和 api/order.js。接手先核对版本和下方差异。',
          report('购物车快测', this.quick),
          report('独立验收', this.full),
          this.verdict(),
          diff(baseline, this.files) || '没有改动。'
        ].join('\n')
      };
      return this.handoff;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {Workspace, baseline, search, patch, diff, check, quote, condition};
    return;
  }

  const el = id => document.getElementById('ca' + id);
  const work = new Workspace();
  const current = () => el('Path').value;
  const draft = () => el('Draft').value;
  const version = () => 'v' + work.revision;
  const status = text => { el('Status').textContent = text; };

  function preview() {
    const path = current();
    let pending = false;
    if (path && condition(work.files, path) !== null) {
      try {
        const next = patch(work.files, path, draft());
        pending = next !== work.files;
        el('Preview').textContent = diff(work.files, next) || '条件未变。修改上面的表达式，预览单次差异。';
        el('Apply').disabled = !pending;
      } catch (error) {
        pending = true;
        el('Preview').textContent = error.message;
        el('Apply').disabled = true;
      }
    }
    for (const id of ['Quick', 'Full', 'Finish', 'Save']) el(id).disabled = pending;
    el('Pending').hidden = !pending;
  }

  function selectFile() {
    const path = current();
    const value = condition(work.files, path);
    el('Source').textContent = path ? path + ' · ' + version() + '\n' +
      work.files[path].split('\n').map((line, index) => (index + 1) + '  ' + line).join('\n') : '没有匹配项。清空关键词可查看这一类的全部结果。';
    el('Readonly').textContent = path && value === null ? '只读。可查看调用关系，不能修改此文件。' : '';
    el('Editor').hidden = value === null;
    el('Draft').value = value || '';
    el('GuardNote').hidden = path !== order;
    preview();
  }

  let query = el('Query').value;
  function find(preferred) {
    const hits = search(work.files, el('Mode').value, query);
    el('Path').replaceChildren();
    for (const hit of hits) {
      const option = new Option(hit.path + ':' + hit.line, hit.path);
      option.selected = hit.path === preferred;
      el('Path').add(option);
    }
    if (hits.length && !current()) el('Path').selectedIndex = 0;
    el('Path').disabled = !hits.length;
    el('Count').textContent = hits.length + ' 处匹配';
    selectFile();
  }

  function refresh() {
    find(current());
    el('Version').textContent = '当前 ' + version() + ' · 相对初始 v0';
    el('Changes').textContent = diff(baseline, work.files) || '没有改动。';
    el('Undo').disabled = !work.history.length;
    el('Reports').textContent = version() + ' · ' + report('购物车快测', work.quick) + '\n' + report('独立验收', work.full);
    el('Cases').hidden = !work.full;
    el('Rows').textContent = (work.full || []).map(row =>
      (row.pass ? '通过' : '失败') + ' · ' + row.name + ' ' + row.total + ' 元 · 预期 ' + row.expected +
      '，实际 ' + row.actual + ' 元\n' + row.trace).join('\n\n');
    if (work.handoff) {
      const stale = work.handoff.revision !== work.revision;
      el('Handoff').textContent = (stale ? '旧版交接，当前已是 ' + version() + '，请重新核对。\n' : '交接时的快照，不随测试自动更新。\n') + work.handoff.text;
    }
  }

  function submitSearch() {
    query = el('Query').value;
    find();
  }
  el('Search').addEventListener('submit', event => {
    event.preventDefault();
    submitSearch();
  });
  el('Mode').addEventListener('change', submitSearch);
  el('Path').addEventListener('change', selectFile);
  el('Draft').addEventListener('input', preview);
  el('Cancel').addEventListener('click', selectFile);
  el('Editor').addEventListener('submit', event => {
    event.preventDefault();
    if (el('Apply').disabled) return;
    work.apply(current(), draft());
    refresh();
    el('Draft').focus();
    status('已应用至 ' + version() + '，请重新测试。');
  });
  el('Undo').addEventListener('click', () => {
    work.undo();
    refresh();
    status('已回滚上一次编辑。当前为 ' + version() + '，需重新测试。');
  });
  for (const id of ['Quick', 'Full']) {
    el(id).addEventListener('click', () => {
      work.run(id === 'Quick');
      refresh();
      status(work.verdict());
    });
  }
  el('Finish').addEventListener('click', () => status('申报结果 · ' + work.verdict()));
  el('Save').addEventListener('click', () => {
    work.snapshot();
    el('Mode').value = 'file';
    query = el('Query').value = '';
    refresh();
    status('交接单已生成，已重置检索。请对照下方快照和当前文件继续。');
    el('Packet').open = true;
  });
  refresh();
})();
