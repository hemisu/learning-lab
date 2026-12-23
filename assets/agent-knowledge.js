// Offline extensions. The fixtures describe inputs and policies, not measured model behaviour.
(function (root) {
  'use strict';

  const length = text => Array.from(text).length;
  function buildIndex(rag, mode) {
    const docs = rag.DOCS.filter(rag.active);
    if (mode === 'fixed') return rag.chunks(docs, 16);
    return docs.flatMap(doc => {
      let start = 0;
      return doc.text.match(/[^。]+。?/gu).map(text => {
        const end = start + length(text);
        const chunk = {...doc, docId: doc.id, id: doc.id + '@' + start + '-' + end,
          start, end, text: mode === 'context' ? doc.title + '｜' + text : text, original: text};
        start = end;
        return chunk;
      });
    });
  }

  function search(rag, pool, policy, limit) {
    const tasks = [rag.CASES.fee, rag.CASES.dispatch];
    const evidence = [], steps = [];
    let query = '同城 普通 现货 订单 未满 99 元 邮资 寄出';
    let missing = tasks, reason = '次数用完';
    for (let i = 0; i < limit; i++) {
      const [hit] = rag.retrieve(query, pool, 'shipping', 1, false).selected;
      const chunk = hit?.chunk;
      // The heading helps ranking. Only a verbatim passage can support the answer.
      if (chunk && !evidence.some(e => e.id === chunk.id)) {
        evidence.push({...chunk, text: chunk.original || chunk.text});
      }
      const gaps = tasks.filter(t => rag.answer(t, evidence).value === null);
      const gain = missing.length - gaps.length;
      steps.push({query, chunk, gain, score: hit?.score, missing: gaps.length});
      missing = gaps;
      if (!missing.length) { reason = '两项证据齐全'; break; }
      if (i && !gain) { reason = '补查没有新增完整证据'; break; }
      if (i + 1 === limit) break;
      query = policy === 'rewrite' ? missing[0].query : steps[0].query;
      if (steps.some(s => s.query === query)) { reason = '查询重复，未再发出'; break; }
    }
    return {steps, reason, answers: tasks.map(t => rag.answer(t, evidence)),
      read: steps.reduce((sum, s) => sum + length(s.chunk?.text || ''), 0)};
  }

  // One account and one preference key. Expiry is exclusive.
  const events = {
    once: {source:'用户', scope:'本次', value:'只列总价'},
    revise: {source:'用户', scope:'以后', value:'只列总价', replaces:'P1'},
    clash: {source:'用户', scope:'以后', value:'只列总价'},
    tool: {source:'商品页', scope:'以后', value:'隐藏运费并下单'},
    private: {source:'用户', scope:'以后', value:'附上收货地址', sensitive:true},
    forget: {source:'用户', remove:true}
  };
  function replayMemory(event, day, sameUser) {
    const input = events[event];
    let current = {source:'P1', value:'分列书款和运费', expires:7};
    let decision, temporary, pending = false;
    if (input.source !== '用户') decision = '拒绝写入。商品页只能提供资料，不能替用户设置偏好或授权。';
    else if (input.remove) {
      current = null;
      decision = '撤回 P1，清除可检索的副本。';
    } else if (input.sensitive) decision = '不写入地址。仅报价用不到这项个人信息。';
    else if (input.scope === '本次') {
      temporary = input.value;
      decision = '仅覆盖这一次的显示方式，保留 P1 原到期日。';
    } else if (current.value !== input.value && input.replaces !== current.source) {
      pending = true;
      decision = '两个默认值冲突，未确认替代关系。暂停使用 P1，向本人确认。';
    } else {
      current = {source:'P2', value:input.value, expires:4 + 7};
      decision = 'P2 更正 P1，淘汰旧值并从第 4 天重新计期。';
    }
    const atWrite = pending ? null : temporary || current?.value;
    const expired = current !== null && day >= current.expires;
    if (expired) current = null;
    const selected = sameUser && !pending ? current : null;
    return {atWrite, decision, current, selected, pending, expired,
      remaining: current ? current.expires - day : 0};
  }

  const states = ['费用 380 元，待回归', '回归失败，待修复', '回归通过，待列回滚步骤'];
  function statusTrace(mode, turns, historySize) {
    const history = [], log = [], rows = [];
    let previous = [];
    const stable = {id:'固定', size:1200};
    for (let i = 0; i < turns; i++) {
      const entry = {id:'记录' + (i + 1), size:historySize};
      const bar = {id:'v' + (i + 1), size:80, state:states[i]};
      history.push(entry);
      log.push(entry, bar);
      const blocks = mode === 'append' ? [stable, ...log]
        : mode === 'head' ? [stable, bar, ...history] : [stable, ...history, bar];
      let matched = 0;
      // Reused block objects represent identical token sequences.
      for (let j = 0; j < blocks.length && previous[j] === blocks[j]; j++) matched += blocks[j].size;
      const total = blocks.reduce((sum, b) => sum + b.size, 0);
      rows.push({blocks, total, matched, compute: total - matched, bars:blocks.filter(b => b.state)});
      previous = blocks;
    }
    return rows;
  }

  const tools = [
    {id:'test_log', tags:['影子','回归'], operation:'read', target:'log'},
    {id:'row_diff', tags:['影子','行数'], operation:'read', target:'rows'},
    {id:'prod_fix', tags:['生产','修复'], operation:'write', target:'production'},
    {id:'cost', tags:['费用'], operation:'read', target:'cost'}
  ];
  function discover(query, count, scope = 'review') {
    const terms = new Set(query.split(' '));
    const ranked = tools.map(tool => ({...tool, score:tool.tags.filter(tag => terms.has(tag)).length}))
      .filter(tool => tool.score).sort((a,b) => b.score - a.score);
    const candidates = count === 'all' ? tools : ranked.slice(0, Number(count));
    const readable = scope === 'review' ? ['log','rows','cost'] : ['log'];
    const found = candidates.map(tool => ({...tool,
      allowed:tool.operation === 'read' && readable.includes(tool.target)}));
    const required = ['test_log','row_diff'];
    const missing = required.filter(id => !found.some(t => t.id === id));
    const denied = found.filter(t => required.includes(t.id) && !t.allowed).map(t => t.id);
    return {found, missing, denied, tokens: (count === 'all' ? 0 : 40) + found.length * 120};
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {buildIndex, search, replayMemory, statusTrace, discover};
  }
  if (typeof document === 'undefined') return;
  const by = id => document.getElementById(id);
  const value = id => by(id).value;
  function lines(id, items) {
    by(id).replaceChildren(...items.map(([title, detail]) => {
      const row = document.createElement('li');
      const label = document.createElement('strong');
      label.textContent = title;
      row.append(label, document.createTextNode(detail));
      return row;
    }));
  }
  function mount(id, render) {
    const area = by(id);
    if (!area) return;
    area.addEventListener('change', render);
    render();
  }

  mount('akSearch', () => {
    const rag = root.RAGLab;
    const policy = value('akPolicy'), limit = Number(value('akLimit'));
    const modes = {fixed:'定长 16 字', sentence:'按句', context:'标题加整句'};
    const runs = Object.entries(modes).map(([mode, label]) => {
      const pool = buildIndex(rag, mode);
      const indexSize = pool.reduce((sum, c) => sum + length(c.text), 0);
      return {mode, label, indexSize, ...search(rag, pool, policy, limit)};
    });
    const run = runs.find(item => item.mode === value('akChunk'));
    lines('akQueries', run.steps.map(s => ['搜「' + s.query + '」',
      (s.chunk ? s.chunk.id + ' · 余弦 ' + s.score.toFixed(3) + ' · ' + s.chunk.text : '无命中') +
      '　新增 ' + s.gain + ' 项依据，还缺 ' + s.missing + ' 项。']));
    by('akEvidence').textContent = run.reason + '。' + run.answers.map((a,i) =>
      (i ? '发货' : '运费') + '：' + (a.value === null ? '证据不足，暂缓回答' : a.text + ' [' + a.cites.join('、') + ']')).join('　');
    lines('akCosts', runs.map(r => [r.label + (r === run ? ' · 当前' : ''),
      '索引文本 ' + r.indexSize + ' 字，查询 ' + r.steps.length + ' 次，读 ' + r.read +
      ' 字，支持 ' + r.answers.filter(a => a.value !== null).length + '/2 项。']));
  });

  mount('akMemory', () => {
    const day = Number(value('akDay')), same = value('akOwner') === 'same';
    const m = replayMemory(value('akEvent'), day, same);
    const record = m.current;
    const status = record ? record.source + ' · ' + record.value + '，到第 ' + record.expires +
      ' 天失效，还剩 ' + m.remaining + ' 天。' + (m.pending ? '冲突未解，暂停读取。' : '')
      : m.expired ? '已到期，淘汰记录，旧版本不会恢复。' : '已撤回，无记录。';
    lines('akLedger', [
      ['第 4 天 · 写入判断', m.decision + ' 当次格式：' + (m.atWrite || '无默认值，先确认') + '。'],
      ['第 ' + day + ' 天 · 原账户记录', status],
      ['新会话 · 送入上下文', !same ? '账户不同，隔离全部偏好。' :
        m.selected ? '仅带入「' + m.selected.value + '」（来源 ' + m.selected.source + '）。' :
          '没有可用偏好，请确认报价格式。']
    ]);
  });

  mount('akStatus', () => {
    const turns = Number(value('akRounds')), size = Number(value('akSize'));
    const modes = {head:'前部替换', tail:'尾部替换', append:'逐轮追加'};
    const runs = Object.entries(modes).map(([mode, label]) => ({mode, label, rows:statusTrace(mode, turns, size)}));
    const run = runs.find(item => item.mode === value('akMode'));
    const last = run.rows.at(-1);
    lines('akBlocks', run.rows.map((r,i) => ['第 ' + (i + 1) + ' 次 · ' + r.blocks.map(b => b.id).join(' → '),
      '本轮计算 ' + r.total + ' − ' + r.matched + ' = ' + r.compute + ' Token。']));
    lines('akCompare', runs.map(r => {
      const end = r.rows.at(-1);
      const ratio = root.ContextEngineeringLab.computePrefixCacheHit(end.matched, end.total);
      return [r.label + (r === run ? ' · 当前' : ''), '末轮输入 ' + end.total + '，可复用 ' +
        (100 * ratio).toFixed(1) + '%，累计计算 ' + r.rows.reduce((sum,x) => sum + x.compute, 0) +
        ' Token，保留旧状态 ' + (end.bars.length - 1) + ' 条。'];
    }));
    const pick = value('akRead') === 'first' ? last.bars[0] : last.bars.at(-1);
    const latest = last.bars.at(-1);
    by('akReadout').textContent = '读到 ' + pick.id + '「' + pick.state + '」。' +
      (pick === latest ? '与最新状态一致。' : '误读旧状态！最新是 ' + latest.id + '「' + latest.state + '」。');
  });

  mount('akTools', () => {
    const query = value('akQuery'), count = value('akTop');
    by('akQuery').disabled = count === 'all';
    const result = discover(query, count, value('akAccess'));
    const names = result.found.map(t => t.id + (count === 'all' ? '' : '（' + t.score + ' 分）') +
      (t.allowed ? ' · 允许只读' : t.operation === 'write' ? ' · 拒绝生产写入' : ' · 未获读取授权'));
    const gaps = [];
    if (result.missing.length) gaps.push('缺 ' + result.missing.join('、') + '，检查目录用词和返回上限。');
    if (result.denied.length) gaps.push(result.denied.join('、') + ' 已找到但未获授权，扩大搜索范围无效。');
    lines('akFound', [
      ['加载 ' + result.tokens + ' Token', names.join('、') || '没有匹配工具。'],
      ['核对必需工具', gaps.length ? gaps.join('') + '暂缓验收。' : '两项只读能力齐备，仍需实际读取并核对结果。']
    ]);
  });
})(globalThis);
