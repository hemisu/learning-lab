(function () {
  'use strict';

  const events = {
    budget: '用户改预算', old: '旧报价到达 · 第 1 版', check: '检查中止信号 A',
    fresh: '新报价到达 · 第 2 版', submit: '尝试提交预留', cancel: '用户取消',
    checkAgain: '检查中止信号 B', restart: '执行器重启', lookup: '按原键回查',
    result: '回查结束', receipt: '晚回执到达', copy: '同一回执再次投递'
  };
  const original = Object.keys(events);
  const defaults = { budget: 37, lookup: 'found', receipt: 'match' };
  const task = 'T19';
  const key = 'T19-R01-2';

  function initial() {
    return {
      task, version: 1, budget: 45, cancelled: false, worker: 1, quote: null,
      operation: null, phase: 'idle', seen: [], manual: false, finished: false
    };
  }

  const phases = {
    idle: '未提交', sent: '已提交，等待回执', unknown: '结果未知',
    checking: '回查中', confirmed: '已核实预留成功'
  };
  function workerText(s) {
    if (s.finished) return '执行已完成';
    if (!s.worker) return '执行已中止';
    const stopping = s.cancelled || s.worker !== s.version;
    return '第 ' + s.worker + ' 版' + (stopping ? '待中止' : s.operation ? '等待回执' : '执行中');
  }
  function nextAction(s) {
    if (s.phase === 'confirmed') {
      if (s.manual || s.cancelled || s.operation.version !== s.version) {
        return '告知已预留 2 本，交人工核对最新意愿。未执行撤销。';
      }
      return '向用户报告已核实的预留，结束写入。';
    }
    if (s.manual) return '人工接管，核对书店记录。保持结果未知，禁止补单。';
    if (s.phase === 'checking') return '等待回查结果或匹配的回执，不重复提交。';
    if (s.phase === 'unknown') return '只读回查原业务键，未查清前不补单。';
    if (s.phase === 'sent') return '等待回执。若丢失，按原键回查。';
    if (s.cancelled) return s.worker ? '等待执行器中止。已禁止新写入。' : '告知用户未提交，结束任务。';
    if (s.worker !== s.version) return '等旧执行器中止，再按新预算询价。';
    if (!s.quote) return '等待当前版本的报价。';
    return s.quote.total <= s.budget ? '提交前再次核对授权、版本和总价。' : '超出预算，请用户决定是否调整。';
  }

  // Only the simulated store knows whether a submitted reservation took effect.
  function receive(s, store, mode) {
    if (mode === 'missing') return '未收到回执，不能据此判断预留失败。';
    const message = mode === 'other'
      ? { task: 'T20', key: 'T20-R01-2', id: 'E8' }
      : { ...store, id: 'E8' };
    if (!message.key) return '书店还没有这笔预留，无法产生匹配回执。';
    if (message.task !== s.task || message.key !== s.operation?.key) {
      return '回执属于 ' + message.task + '，与本任务或业务键不符，隔离待核对。';
    }
    if (s.seen.includes(message.id)) return '回执 E8 已处理。跳过重复投递，不再登记预留。';
    s.seen.push(message.id);
    const known = s.phase === 'confirmed';
    s.phase = 'confirmed';
    return known ? '回执 E8 与回查一致，仍是原来一笔。' : '回执 E8 匹配任务和原业务键，确认已生效。';
  }

  function apply(s, store, event, options) {
    switch (event) {
      case 'budget':
        if (s.cancelled) return '任务已取消。迟到的预算更新不能重新授权。';
        s.budget = options.budget;
        s.version++;
        s.quote = null;
        return '已收到更新，旧报价立即失效。' + (s.operation ? '保留已发请求的原金额。' : '等待旧执行器停下。');
      case 'cancel':
        s.cancelled = true;
        s.quote = null;
        if (s.phase === 'sent') s.phase = 'unknown';
        return '已收到取消，立即禁止新写入。' + (s.operation ? '已发出的请求仍需核实，未撤销预留。' : '没有发出预留请求。');
      case 'check':
      case 'checkAgain':
        if (!s.worker) return '执行器已结束，无需再次中止。';
        if (s.cancelled) {
          s.worker = null;
          return '执行器确认中止。回执仍由独立的事件处理程序接收。';
        }
        if (s.worker === s.version) return '没有待处理的中止信号，继续当前版本。';
        s.worker = s.operation ? null : s.version;
        return '旧执行已中止。' + (s.operation ? '已有提交，禁止再开一笔。' : '启动新版询价。');
      case 'old':
      case 'fresh': {
        const version = event === 'old' ? 1 : 2;
        const total = (version === 1 ? 19 : 18) * 2;
        if (s.cancelled) return '已取消，忽略报价。';
        if (s.operation) return '已有预留请求，报价不能修改原请求。';
        if (version < s.version) return '第 1 版报价 38 元已过期，即使符合新预算也丢弃。';
        if (version !== s.worker || version !== s.version) return '尚未启动对应版本的询价，不采纳这份报价。';
        s.quote = { version, total };
        return '收到 ' + total + ' 元报价，' + (total > s.budget ? '超出预算。' : '符合当前预算。');
      }
      case 'submit':
        if (s.cancelled) return '取消已登记，即使执行器还没有停，也拦住写入。';
        if (s.operation) return '原业务键已提交，不再发出写请求。';
        if (s.worker !== s.version || s.quote?.version !== s.version) return '缺少当前版本的有效报价，拦住写入。';
        if (s.quote.total > s.budget) return '总价超过预算 ' + (s.quote.total - s.budget) + ' 元，拦住写入。';
        s.operation = { task: s.task, key, ...s.quote };
        s.phase = 'sent';
        Object.assign(store, s.operation);
        return '发出 1 次预留请求，共 ' + s.quote.total + ' 元。客户端尚未拿到回执。';
      case 'restart':
        s.worker = s.cancelled || s.operation ? null : s.version;
        if (s.phase === 'sent' || s.phase === 'checking') s.phase = 'unknown';
        return '从记录恢复 ' + s.task + '，已识别 ' + s.seen.length + ' 个回执编号。' +
          (s.operation ? '保留原业务键，不重发。' : s.cancelled ? '保持停止。' : '接续当前版本。');
      case 'lookup':
        if (!s.operation) return '尚无提交记录，没有可回查的业务键。';
        if (s.phase === 'confirmed') return '已经核实，无需再次回查。';
        s.phase = 'checking';
        return '只读查询 ' + s.operation.key + '，等待书店返回。';
      case 'result':
        if (s.phase !== 'checking') return '没有待处理的回查，忽略此事件，保留已有结论。';
        if (options.lookup === 'found' && store.task === s.task && store.key === s.operation.key) {
          s.phase = 'confirmed';
          return '书店按原键返回已生效记录，核实共 ' + store.total + ' 元。';
        }
        s.phase = 'unknown';
        s.manual = true;
        return '回查超时，达到本实验的一次查询上限。转交人工，继续接收证据。';
      case 'receipt':
      case 'copy':
        return receive(s, store, options.receipt);
    }
  }

  // Recompute a prefix so stepping back never reuses future knowledge.
  function replay(order = original, settings = {}) {
    const options = { ...defaults, ...settings };
    let state = initial();
    const store = {};
    let writes = 0;
    const log = [];
    for (const event of order) {
      if (event === 'restart') {
        const { worker, ...record } = state;
        state = JSON.parse(JSON.stringify(record));
      }
      const submitted = Boolean(state.operation);
      const reason = apply(state, store, event, options);
      if (!submitted && state.operation) writes++;
      if (state.phase === 'confirmed' && state.worker && !state.cancelled && state.worker === state.version) {
        state.finished = true;
        state.worker = null;
      }
      log.push({ event, reason, phase: state.phase, worker: workerText(state), cancelled: state.cancelled });
    }
    return { state, store, writes, log };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { replay, original, nextAction };
  if (typeof document === 'undefined') return;

  const el = id => document.getElementById(id);
  let order = [...original], position = 0;
  const list = el('aeOrder');
  const player = window.Lesson.attachPlayer({
    mount: '#aePlayer', label: '按当前顺序播放事件', intervalMs: 2600,
    total: () => order.length, current: () => position,
    step: () => show(position + 1), reset: () => show(0)
  });

  function show(index, note = '') {
    position = index;
    const { state: s, store, writes, log } = replay(order.slice(0, index), {
      budget: Number(el('aeBudget').value), lookup: el('aeLookup').value, receipt: el('aeReceipt').value
    });
    const last = log[index - 1];
    el('aeLast').textContent = last ? index + ' · ' + events[last.event] + '。' + last.reason :
      note + '第 1 版询价已发出，尚无预留。';
    el('aeNext').textContent = index === order.length ? '时间线结束' : '下一步 · ' + events[order[index]];
    el('aeRequest').textContent = '第 ' + s.version + ' 版 · ' + s.budget + ' 元' + (s.cancelled ? ' · 已取消' : '');
    el('aeWorker').textContent = workerText(s);
    el('aeQuote').textContent = s.quote ? s.quote.total + ' 元' : '无有效报价';
    el('aePhase').textContent = phases[s.phase];
    el('aePlan').textContent = nextAction(s);
    el('aeWrites').textContent = writes + ' 次提交 · ' + (store.key ? '生效 1 笔 · ' + store.total + ' 元' : '生效 0 笔');
    el('aeRecord').textContent = '任务 ' + s.task + ' · ' +
      (s.operation ? s.operation.key + '（第 ' + s.operation.version + ' 版，' + s.operation.total + ' 元）' : '无已提交业务键') +
      ' · 已处理回执 ' + (s.seen.join('、') || '无') + (s.manual ? ' · 已转人工' : '');
    el('aeBack').disabled = !index;
    el('aeStep').disabled = index === order.length;
    [...list.children].forEach((row, i) => {
      row.setAttribute('aria-current', i === index ? 'step' : 'false');
      row.querySelector('small').textContent = i < index ? '已过' : i === index ? '下一步' : '待处理';
    });
    el('aeLog').replaceChildren(...log.map(entry => {
      const li = document.createElement('li');
      li.textContent = events[entry.event] + '。' + entry.reason + '（' + entry.worker + ' · ' + phases[entry.phase] + '）';
      return li;
    }));
    player.sync();
  }

  function move(from, to, direction) {
    if (from === to || to < 0 || to >= order.length) return;
    player.stop();
    const [event] = order.splice(from, 1);
    order.splice(to, 0, event);
    renderOrder();
    show(0, events[event] + '已移到第 ' + (to + 1) + ' 步，已回到起点。');
    const buttons = list.children[to].querySelectorAll('button');
    const target = buttons[direction === 1 ? 1 : 0];
    (target.disabled ? [...buttons].find(button => !button.disabled) : target).focus();
  }

  function renderOrder() {
    let dragging = null;
    list.replaceChildren(...order.map((event, i) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = (i + 1) + '. ' + events[event];
      row.append(label, document.createElement('small'));
      for (const delta of [-1, 1]) {
        const button = document.createElement('button');
        button.className = 'btn';
        button.type = 'button';
        button.textContent = delta < 0 ? '↑' : '↓';
        button.setAttribute('aria-label', (delta < 0 ? '上移' : '下移') + events[event]);
        button.disabled = !order[i + delta];
        button.addEventListener('click', () => move(i, i + delta, delta));
        row.append(button);
      }
      row.draggable = true;
      row.addEventListener('dragstart', e => {
        player.stop();
        dragging = i;
        e.dataTransfer.setData('text/plain', event);
      });
      row.addEventListener('dragover', e => {
        if (dragging === null) return;
        e.preventDefault();
        row.classList.add('ae-drop');
      });
      row.addEventListener('dragleave', () => row.classList.remove('ae-drop'));
      row.addEventListener('dragend', () => { dragging = null; });
      row.addEventListener('drop', e => {
        e.preventDefault();
        row.classList.remove('ae-drop');
        if (dragging !== null) move(dragging, i);
      });
      return row;
    }));
  }

  function jump(index) {
    player.stop();
    show(index);
  }
  el('aeBack').onclick = () => jump(position - 1);
  el('aeStep').onclick = () => jump(position + 1);
  el('aeRun').onclick = () => jump(order.length);
  el('aeReset').onclick = () => jump(0);
  el('aeRestore').onclick = () => {
    order = [...original];
    el('aeBudget').value = defaults.budget;
    el('aeLookup').value = defaults.lookup;
    el('aeReceipt').value = defaults.receipt;
    renderOrder();
    jump(0);
  };
  for (const id of ['aeBudget', 'aeLookup', 'aeReceipt']) el(id).onchange = () => jump(0);
  renderOrder();
  show(0);
})();
