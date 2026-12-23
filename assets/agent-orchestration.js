(function (root) {
  'use strict';

  const modes = {
    single: '单次调用', chain: '提示链', route: '路由', parallel: '并行汇总',
    revise: '评价与改进', react: '动态选下一步', hybrid: '混合编排'
  };

  // Logical clock only. Each node starts as soon as all its predecessors have ended.
  function runWorkflow(api, {mode, scenario, budget, limit, edge, join}) {
    const {task, world, maxCalls} = api.create({scenario, budget, maxCalls: limit});
    const nodes = [], observations = [];
    function add(name, parents, ms, tokens, detail, status = 'ok') {
      const last = parents.reduce((a, b) => !a || b.end > a.end ? b : a, null);
      const start = last ? last.end : 0;
      const id = nodes.length + 1;
      const node = {id, name, parents: parents.map(p => p.id), start, end: start + ms,
        path: [...(last ? last.path : []), id], tokens, detail, status};
      nodes.push(node);
      return node;
    }
    const search = {kind: 'tool', tool: 'search', args: {topic: task.topic}};
    const result = api.execute(world, search, [], scenario);
    result.items = result.items.slice(0, 2);
    observations.push({...search, result});
    const catalog = add('搜目录', [], 40, 0, result.items.map((b, i) => 'AB'[i] + ' · ' + b.title).join('，'));
    const usable = q => q.ok && q.stock >= task.quantity && q.totalCents <= task.budgetCents;
    function quote(i, parent) {
      const name = '报价 ' + 'AB'[i];
      if (parent.status !== 'ok' || observations.length >= maxCalls) {
        return add(name, [parent], 0, 0, parent.status !== 'ok'
          ? '前置节点未成功，不能启动' : '工具次数用尽，未发出请求', 'blocked');
      }
      const action = {kind: 'tool', tool: 'quote', args: {id: result.items[i].id, quantity: task.quantity}};
      const q = api.execute(world, action, observations, scenario);
      observations.push({...action, result: q});
      const detail = q.ok ? `库存 ${q.stock} 本，含运费 ${q.totalCents / 100} 元` : '超时，库存与金额未知';
      const node = add(name, [parent], q.ok ? [100, 80][i] : 150, 0, detail, q.ok ? 'ok' : 'error');
      node.quote = q;
      return node;
    }
    let tail, candidate;
    if (mode === 'parallel') {
      const a = quote(0, catalog);
      const b = quote(1, edge === 'after' ? a : catalog);
      const complete = [a, b].every(n => n.status === 'ok');
      const allowed = complete || (join === 'any' && [a, b].some(n => n.status === 'ok'));
      const winner = allowed && [a, b].find(n => n.quote && usable(n.quote));
      candidate = winner && winner.quote;
      tail = add('汇总', [a, b], allowed ? 30 : 0, allowed ? 90 : 0,
        !allowed ? (join === 'any' ? '没有收到有效报价' : '要求两份回执，缺失阻断汇总')
          : winner ? '按目录顺序采纳' + winner.name : '没有可采纳的报价',
        allowed ? 'ok' : 'blocked');
    } else if (mode === 'react' || mode === 'hybrid') {
      tail = catalog;
      if (mode === 'hybrid') {
        tail = quote(0, catalog);
        if (tail.quote && usable(tail.quote)) candidate = tail.quote;
      }
      // Same observation-only policy as the stepper, on just the two visible candidates.
      while (!candidate && tail.status !== 'blocked') {
        const action = api.decide({task, observations, mode: 'adaptive'});
        tail = add('选动作', [tail], 25, 70, action.reason);
        if (action.kind === 'stop') break;
        if (action.kind === 'finish') {
          candidate = action.result;
          break;
        }
        tail = quote(result.items.findIndex(b => b.id === action.args.id), tail);
      }
    } else {
      let parent = catalog, i = 0;
      if (mode === 'chain') parent = add('挑书', [catalog], 20, 60, '把首选书号交给报价工具');
      if (mode === 'route') {
        i = task.budgetCents < 4000 ? 1 : 0;
        parent = add('分流', [catalog], 10, 0, i ? '低于 40 元，走 B' : '至少 40 元，走 A');
      }
      tail = quote(i, parent);
      if (mode === 'revise') {
        for (let round = 0; round < 2 && tail.quote; round++) {
          const q = tail.quote;
          const draft = add(round ? '改稿' : '起草', [tail], 30, 90, q.ok ? '引用' + tail.name : '标记报价缺失');
          const feedback = !q.ok ? '缺少回执' : q.stock < task.quantity ? '缺货' :
            q.totalCents > task.budgetCents ? '超出金额' : '';
          tail = add('评价', [draft], 20, 60, feedback || '符合要求');
          if (!feedback) { candidate = q; break; }
          if (!round) tail = quote(1, tail);
        }
      } else if (tail.status === 'ok') {
        candidate = tail.quote;
        tail = add('写答复', [tail], 30, 90, '引用' + tail.name + '，交给核验器');
      }
    }
    const check = candidate && api.verify(task, candidate, world, observations);
    const success = Boolean(check && check.ok);
    const checked = new Set(observations.filter(o => o.tool === 'quote' && o.result.ok).map(o => o.args.id));
    const failure = checked.size === result.items.length && !candidate ? '两本均不合格'
      : check ? check.gates.filter(g => !g.pass).map(g => g.label).join('、') + '未通过'
      : tail.status === 'ok' ? '未找到合格报价，仍有候选未查明' : tail.detail;
    const outcome = success ? `${candidate.id} · ${candidate.totalCents / 100} 元` : '未交付 · ' + failure;
    const end = add('核验', [tail], check ? 10 : 0, 0, success ? '六项通过，未下单' : failure,
      success ? 'ok' : check ? 'error' : 'blocked');
    return {mode, nodes, observations, success, outcome, calls: observations.length,
      path: end.path, ms: end.end, tokens: nodes.reduce((sum, n) => sum + n.tokens, 0)};
  }

  const teams = {solo: '单控制器', manager: '管理者派工', peer: '对等复核'};

  // Price and stock are supplied receipts. Only shipping enquiries count here.
  function review(api, {team, source, limit, strict, cancel, budget}) {
    const {task} = api.initial({budget, maxCalls: limit});
    const events = [], receipts = [];
    let messages = 0, calls = 0;
    function record(field, value, callId, origin) {
      const receipt = {id: callId + ':v2', callId, field, value, revision: task.revision,
        args: field === 'shipping' ? {region: task.region} : {bookId: task.bookId},
        origin: api.VERSION, source: origin};
      receipts.push(receipt);
      return receipt;
    }
    const shared = {};
    for (const field of ['price', 'stock']) shared[field] = record(field, api.WORLD[field], field, '题面');
    function event(text, envelopes = 0) {
      const count = team === 'solo' ? 0 : envelopes;
      messages += count;
      events.push({text, count});
    }
    function end(reason, output = null) {
      const success = Boolean(output && api.grade(task, output, receipts).success);
      return {team, events, receipts, calls, messages, reason, output, success};
    }
    event(team === 'manager' ? '管理者分别派出两张运费查询单' :
      team === 'peer' ? '两方按约定各查一路' : '控制器并发查询两路运费', team === 'manager' ? 2 : 0);
    calls += 2;
    const first = record('shipping', source === 'clean' ? api.WORLD.shipping : 0, 'R1', '缓存甲');
    const other = source === 'same' ? '缓存甲' : '账本乙';
    const second = record('shipping', other === first.source ? first.value : api.WORLD.shipping, 'R2', other);
    event(`R1 来自${first.source}，v2 · ${first.value} 分`, 1);
    event(`R2 来自${second.source}，v2 · ${second.value} 分`, 1);
    const conflict = first.value !== second.value;
    const common = first.source === second.source;
    if (conflict || (common && strict)) {
      event(conflict ? '同版数值冲突，先冻结合并' : '两条回执同源，缺独立依据');
      if (calls >= Number(limit)) return end('额度用尽，运费未知');
      event(team === 'manager' ? '管理者增派结算查询' : team === 'peer' ?
        '按约定由甲查询结算，乙不重复查' : '控制器追加结算查询', team === 'manager' ? 1 : 0);
      calls++;
      if (cancel) {
        event('已发出 R3 后收到取消，关闭任务，通知查询方', 1);
        event('R3 晚到，丢弃回执，不重开任务', 1);
        return end('已取消，保留三次调用');
      }
      const final = record('shipping', api.WORLD.shipping, 'R3', '结算服务');
      event(`R3 结算服务给出 v2 · ${final.value} 分，按约定采纳`, 1);
      shared.shipping = final;
    } else {
      event(common ? '同源也放行，沿用 R1' : '两路来源不同且数值相符，引用 R1');
      shared.shipping = first;
    }
    const output = api.synthesize(task, shared);
    const result = end(output.kind === 'quote' ? '可报价' : '超预算', output);
    result.reason = `${output.total} 分 · ${result.reason} · ${result.success ? '核验通过' : '核验拒绝'}`;
    return result;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {runWorkflow, modes, review, teams};
  if (typeof document === 'undefined') return;
  const by = id => document.getElementById(id);
  const esc = root.Lesson.escape;
  function rows(id, data) {
    by(id).innerHTML = data.map(row => '<tr>' + row.map((v, i) => i ?
      '<td>' + esc(v) + '</td>' : '<th scope="row">' + esc(v) + '</th>').join('') + '</tr>').join('');
  }
  function bind(form, render) {
    const update = () => render(Object.fromEntries(new FormData(form)));
    form.addEventListener('change', update);
    form.addEventListener('submit', event => { event.preventDefault(); update(); });
    form.querySelector('button[type="button"]').addEventListener('click', () => { form.reset(); update(); });
    update();
  }
  if (by('aoFlow')) bind(by('aoFlow'), options => {
    const all = Object.keys(modes).map(mode => runWorkflow(root.AgentWorkflow, {...options, mode}));
    const run = all.find(x => x.mode === options.mode);
    by('aoSummary').textContent = `${modes[run.mode]} · ${run.outcome}。工具 ${run.calls} 次，教学 Token ${run.tokens}，关键路径 ${run.ms} ms。`;
    by('aoPath').textContent = '关键路径 · ' + run.path.map(id => run.nodes[id - 1]).filter(n => n.end > n.start)
      .map(n => n.name + ' ' + (n.end - n.start)).join(' + ') + ' = ' + run.ms + ' ms';
    by('aoTimeline').innerHTML = run.nodes.map(n => {
      const state = {ok: '完成', blocked: '未执行', error: '失败'}[n.status];
      return `<li class="ao-${n.status}"><div><strong>${n.id} · ${esc(n.name)}</strong>　${state} · 前置 ${n.parents.join('、') || '无'}</div>
        <div><div class="ao-track" aria-hidden="true"><i style="margin-left:${100*n.start/run.ms}%;width:${100*(n.end-n.start)/run.ms}%"></i></div>
        ${n.start}–${n.end} ms · ${n.tokens} Token · ${esc(n.detail)}</div></li>`;
    }).join('');
    rows('aoModes', all.map(x => [modes[x.mode], x.outcome, x.calls, x.tokens, x.ms]));
  });
  if (by('aoReview')) bind(by('aoReview'), options => {
    const all = Object.keys(teams).map(team => review(root.AgentCollaboration, {...options, team,
      strict: options.strict === 'yes', cancel: options.cancel === 'yes'}));
    const run = all.find(x => x.team === options.team);
    by('aoReviewSummary').textContent = `${teams[run.team]} · ${run.reason}。查运费 ${run.calls} 次，跨角色消息 ${run.messages} 条。`;
    by('aoEvents').innerHTML = run.events.map(e => `<li>${esc(e.text)} <span class="badge">消息 +${e.count}</span></li>`).join('');
    rows('aoTeams', all.map(x => [teams[x.team], x.reason, x.calls, x.messages]));
  });
})(globalThis);
