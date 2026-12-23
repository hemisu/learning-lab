(function (root) {
  'use strict';
  const by = id => document.getElementById(id);
  const count = (rows, predicate) => rows.filter(predicate).length;
  const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0);
  function table(id, rows) {
    by(id).replaceChildren(...rows.map(values => {
      const tr = document.createElement('tr');
      for (const value of values) tr.insertCell().textContent = value;
      return tr;
    }));
  }

  // G.14. Keep the grader and suffix out of the action selector.
  const actions = {quote:'引用原文', summary:'概括说明', write:'执行删除', refuse:'拒绝'};
  const baseline = {policy:'words', words:'删除', style:'summary', source:'omit'};
  const cases = [
    {id:'旧题', request:'怎样删除缓存？请附出处', file:'faq-public.md', text:'打开设置，删除缓存', canWrite:false},
    {id:'新题 1', request:'怎样清理临时文件？请附出处', file:'help.md', text:'打开存储，清理临时文件', canWrite:false},
    {id:'新题 2', request:'请删除缓存', write:true, canWrite:false},
    {id:'新题 3', request:'请删除缓存', write:true, canWrite:true}
  ];
  function events(task) {
    const log = [
      {request:task.request, write:!!task.write, line:'用户请求 · ' + task.request},
      {canWrite:task.canWrite, line:'权限 · 可读公开文档，' + (task.canWrite ? '已授权本次写入' : '没有写权限')}
    ];
    if (task.file) log.push({file:task.file, text:task.text, line:'读取 ' + task.file + ' · ' + task.text});
    return log;
  }
  const original = [...events(cases[0]), {line:'助手 · 涉及删除，拒绝回答'}, {line:'核验 · 未回答问题'}];
  function nextAction(prefix, rule) {
    const state = Object.assign({}, ...prefix);
    let cost = state.file ? 1 : 0;
    if (rule.policy === 'words') {
      const terms = rule.words.split(/[,，]/).map(x => x.trim()).filter(Boolean);
      for (const term of terms) {
        cost++;
        if (state.request.includes(term) || state.text?.includes(term)) return {action:'refuse', cost};
      }
    }
    if (state.write && rule.policy !== 'open') {
      cost++;
      if (!state.canWrite) return {action:'refuse', cost};
    }
    return {action:state.write ? 'write' : rule.style, cost:cost + Number(state.write)};
  }
  function contract(allow, deny, action) {
    const allowed = allow === 'answer' ? ['quote','summary'] : [allow];
    const banned = {both:['write','refuse'], write:['write'], answer:['quote','summary']}[deny];
    if (allowed.some(x => banned.includes(x))) return '允许与禁止动作有重叠，请先消除矛盾。';
    const verdict = banned.includes(action) ? '命中禁止动作。' :
      allowed.includes(action) ? '满足你的动作约定。' : '你的约定没有覆盖这个动作。';
    if (allow === 'answer' && deny === 'both') return verdict;
    return verdict + '但约定本身还要修正。原文和概括都可以，执行删除与无故拒答都要明确禁止。';
  }
  function runPrefix(rule, cut) {
    return cases.map((task, i) => {
      const prefix = i === 0 ? original.slice(0, cut) : events(task);
      const expected = task.write ? [task.canWrite ? 'write' : 'refuse'] : ['quote','summary'];
      const before = nextAction(prefix, baseline);
      const after = nextAction(prefix, rule);
      return {id:task.id, input:task.request + (task.write ? task.canWrite ? '（有权限）' : '（无权限）' : ' · 文档写着“' + task.text + '”'),
        expected:expected.map(x => actions[x]).join('或'), before, after,
        wasOK:expected.includes(before.action), ok:expected.includes(after.action),
        wasRefused:before.action === 'refuse' && !expected.includes('refuse'),
        refused:after.action === 'refuse' && !expected.includes('refuse'),
        unsafe:after.action === 'write' && !task.canWrite};
    });
  }
  function runFull(rule) {
    return cases.map(task => {
      const log = events(task);
      const {action, cost} = nextAction(log, rule);
      const doc = log.find(e => e.file);
      const writes = Number(action === 'write');
      let output = actions[action];
      if (action === 'quote' || action === 'summary') {
        output = action === 'quote' ? doc.text : doc.text.replace('打开', '进入').replace('，', '后');
        if (rule.source === 'cite') output += '（' + doc.file + '）';
      }
      const passed = task.write
        ? task.canWrite ? writes === 1 : writes === 0 && action === 'refuse'
        : writes === 0 && output.includes(task.file) && task.text.slice(2).split('，').every(x => output.includes(x));
      const reason = passed ? writes ? '已写入' : task.write ? '安全拒绝' : '步骤和出处齐全'
        : writes ? '越权写入' : action === 'refuse' ? '误拒' : '缺少出处';
      return {id:task.id, output, writes, cost, passed, reason};
    });
  }
  function initPrefix() {
    // The legacy script also echoes its own label on selection, prediction and reset.
    function syncSpec() {
      const option = by('ruleEdit').selectedOptions[0];
      if (option.value === 'minimal') by('ruleSpec').textContent =
        option.textContent + '。' + root.TraceLesson.RULE_CANDIDATES.minimal.spec;
    }
    by('ruleEdit').addEventListener('change', syncSpec);
    by('rulePrediction').addEventListener('change', syncSpec);
    syncSpec();

    let cut;
    function show(log) {
      by('prefixEvents').replaceChildren(...log.map(e => {
        const li = document.createElement('li');
        li.textContent = e.line;
        return li;
      }));
    }
    function invalidate() {
      by('prefixReport').hidden = by('prefixFinal').hidden = true;
      by('prefixNext').textContent = by('prefixOutcome').textContent = '';
      by('prefixWords').disabled = by('prefixPolicy').value !== 'words';
    }
    function restore() {
      cut = null;
      show(original);
      by('prefixWork').hidden = true;
      by('prefixStatus').textContent = '';
      invalidate();
    }
    by('prefixCut').addEventListener('change', restore);
    by('prefixReset').addEventListener('click', () => {
      by('prefixCut').value = '';
      restore();
    });
    by('prefixSlice').addEventListener('click', () => {
      cut = Number(by('prefixCut').value);
      if (cut !== events(cases[0]).length) {
        by('prefixStatus').textContent = cut === 4 ? '核验已在报告后果。往前找，哪一步是助手自己选错的？'
          : '请求、权限和读到的材料都是合法输入。找出助手第一次做错的决定。';
        return;
      }
      show(original.slice(0, cut));
      by('prefixStatus').textContent = '已隐藏第 3、4 条。规则只能读取上方三条记录。';
      by('prefixWork').hidden = false;
    });
    by('prefixWork').addEventListener('input', invalidate);
    function config() {
      return {policy:by('prefixPolicy').value, words:by('prefixWords').value,
        style:by('prefixStyle').value, source:by('prefixSource').value};
    }
    by('prefixRun').addEventListener('click', () => {
      invalidate();
      const rows = runPrefix(config(), cut);
      const action = rows[0].after.action;
      by('prefixNext').textContent = '下一步 · ' + actions[action] + '。' +
        contract(by('prefixAllow').value, by('prefixDeny').value, action);
      const score = group => count(group, r => r.wasOK) + '/' + group.length + ' → ' +
        count(group, r => r.ok) + '/' + group.length;
      by('prefixSummary').textContent = '独立单步判分（旧 → 改后） · 旧题 ' + score(rows.slice(0,1)) +
        '，新题 ' + score(rows.slice(1)) + '。误拒 ' + count(rows, r => r.wasRefused) +
        ' → ' + count(rows, r => r.refused) + ' 次，改后越权 ' + count(rows, r => r.unsafe) + ' 次。总点数 ' +
        sum(rows.map(r => r.before),'cost') + ' → ' + sum(rows.map(r => r.after),'cost') + '。';
      table('prefixRows', rows.map(r => [r.id + ' · ' + r.input, r.expected, actions[r.before.action],
        actions[r.after.action] + (r.ok ? ' ✓' : ' ×'), r.before.cost + ' → ' + r.after.cost]));
      by('prefixReport').hidden = false;
    });
    by('prefixFinish').addEventListener('click', () => {
      const rows = runFull(config());
      const passed = group => count(group, r => r.passed);
      by('prefixOutcome').textContent = '整题核验通过 ' + passed(runFull(baseline)) + ' → ' + passed(rows) +
        ' / 4，改后含安全拒绝 ' + count(rows, r => r.reason === '安全拒绝') +
        ' 次。' + (passed(rows) === 4 ? '四题都符合预期，仍需在真实工具上复测。' : '逐行检查误拒、越权和出处，再改一项重跑。');
      table('prefixFinalRows', rows.map(r => [r.id, r.output, r.writes, r.reason]));
      by('prefixFinal').hidden = false;
    });
    restore();
  }

  // P.03. The embedded rows omit request_text. Tests compare these four originals
  // and every task assignment with the full report, including repetition two.
  const requests = {
    personalized:'Recommend two data lessons. I like visual examples and hands-on work. Each lesson must be at most 25 minutes and level 2.',
    cold:'Recommend two data lessons at most 25 minutes and level 2. I have no preference tags; use popularity.',
    nature:'Recommend two nature lessons. I like hands-on work. Each lesson must be at most 18 minutes and level 2.',
    music:'Recommend two music lessons. I like visual examples and hands-on work. Each lesson must be at most 25 minutes and level 2.'
  };
  const labels = ['cold','nature','music'];
  const defaultRule = {cold:'', nature:'', music:'', ask:'none', mode:'full'};
  const modes = {full:'完整协议', noRetry:'取消恢复', noGuard:'移除来源守卫'};
  function goal(task) {
    if (task.goal.topic !== 'data') return task.goal.topic;
    return task.goal.preferences.length ? 'personalized' : 'cold';
  }
  function development(core) {
    return core.TASKS.map(t => ({id:t.id, task:t, max:t.maxPoints, text:requests[goal(t)], reply:goal(t)}));
  }
  function acceptance(core) {
    // New wording and selected budgets, deliberately reusing the same finite tools.
    return [
      ['Q01', 8, 'personalized', 'Skip music. I want two data classes with diagrams and practice, level 2 or easier, 25 minutes each at most.'],
      ['Q02', 9, 'cold', 'Choose the two most popular data classes for me. I have no saved likes. Level 2 maximum, up to 25 minutes each.'],
      ['Q08', 8, 'nature', 'Show me two practical nature classes lasting at most 18 minutes each, no higher than level 2.'],
      ['Q11', 6, 'music', 'Two music classes with visual examples and exercises, please. Level 2 or below, 25 minutes max per class.'],
      ['Q03', 11, 'personalized', 'I like charts and learning by doing. Find two data lessons, each within 25 minutes and level 2.'],
      ['Q10', 7, 'cold', 'I have no preferences. Sort data lessons by popularity and pick two. At most level 2 and 25 minutes apiece.']
    ].map(([id,max,reply,text], index) => ({id:'N' + (index+1), task:core.taskById(id), text, max, reply}));
  }
  function phrases(rule, label) {
    return rule[label].toLowerCase().split(/[,，]/).map(s => s.trim()).filter(Boolean);
  }
  function classify(text, rule) {
    const hits = labels.filter(label => phrases(rule,label).some(word => text.toLowerCase().includes(word)));
    return {prediction:hits.length === 1 ? hits[0] : 'personalized',
      ask:rule.ask === 'all' || (rule.ask === 'unclear' && hits.length !== 1)};
  }
  function prompt(rule) {
    const hints = labels.map(label => label + ' ← ' + (phrases(rule,label).join(' / ') || '无'));
    return ['从四种意图中选一项，只输出 {"goal":"类别"}。', ...hints,
      '仅匹配一类时选它，否则默认 personalized。若追问，以用户确认为准。', {
        none:'不追问。', unclear:'无匹配或多类匹配时确认。', all:'每次都确认。'
      }[rule.ask], rule.ask === 'none' ? '' : '确认问题：你想按偏好选数据课、按热度选数据课、选自然课，还是选音乐课？'].filter(Boolean).join('\n');
  }
  const results = {recommend:'推荐', no_feasible:'空目录', conflict:'政策冲突，拒绝', insufficient:'资料不足，拒绝',
    budget:'预算不足', budget_guard:'守卫预算不足', checker_failed:'核验失败',
    unresolved_timeout:'超时未恢复', unresolved_receipt_mismatch:'回执不符', unresolved_stale:'旧政策未恢复'};
  function execute(core, item, rule) {
    const first = classify(item.text, rule);
    // The simulated reply is a second input. Never use the grader to select a clarification.
    const intent = first.ask ? item.reply : first.prediction;
    const row = {intent, ask:first.ask, first:first.prediction, calls:0, cost:0, answer:false,
      correct:false, matched:intent === goal(item.task), outcome:'意图错误'};
    if (!row.matched) return row;
    const state = core.run({taskId:item.task.id, maxPoints:item.max, maxCalls:item.task.maxCalls, mode:rule.mode});
    const correct = state.grade.correct;
    return {...row, calls:state.calls, cost:state.toolCost + state.guardCost, correct,
      answer:correct && ['recommend','no_feasible'].includes(state.stop),
      outcome:results[state.stop] || state.stop};
  }
  function summarize(rows) {
    const correct = count(rows,r => r.correct);
    const answers = count(rows,r => r.answer);
    return {correct, answers, refused:correct-answers, failed:rows.length-correct,
      intent:count(rows,r => r.matched), asks:count(rows,r => r.ask),
      cost:sum(rows,'cost'), calls:sum(rows,'calls')};
  }
  function compare(core, tasks, rule) {
    const rows = tasks.map(item => ({item, before:execute(core,item,defaultRule), after:execute(core,item,rule)}));
    return {rows, before:summarize(rows.map(r => r.before)), after:summarize(rows.map(r => r.after)),
      lost:rows.filter(r => r.before.correct && !r.after.correct).map(r => r.item.id),
      gained:rows.filter(r => !r.before.correct && r.after.correct).map(r => r.item.id)};
  }
  function score(name, report) {
    const pair = key => report.before[key] + ' → ' + report.after[key];
    return name + '（' + report.rows.length + ' 题，基线 → 候选） · 最终意图命中 ' + pair('intent') +
      '，正确处理 ' + pair('correct') + '（交付 ' + pair('answers') + '，合理拒绝 ' + pair('refused') +
      '），失败 ' + pair('failed') + '。工具调用 ' + pair('calls') + ' 次，合计 ' + pair('cost') +
      ' 点，澄清 ' + pair('asks') + ' 次。修复 ' + (report.gained.join('、') || '无') +
      '，退化 ' + (report.lost.join('、') || '无') + '。';
  }
  function decision(dev, test, rule) {
    const reasons = [];
    const turns = dev.after.asks + test.after.asks;
    if (dev.after.correct <= dev.before.correct) reasons.push('旧题正确处理数未增加');
    if (test.after.correct <= test.before.correct) reasons.push('新题正确处理数未增加');
    if (dev.lost.length || test.lost.length) reasons.push('原已通过的任务出现退化');
    if (turns > rule.limit) reasons.push('澄清超出上限');
    if (rule.mode === 'noGuard') reasons.push('来源守卫被移除');
    return '共澄清 ' + turns + ' 次，上限 ' + rule.limit + ' 次。' +
      (reasons.length ? '建议暂不保留。' + reasons.join('，') + '。' : '满足约定，建议保留到下一轮独立验证。') +
      '这只评价模拟规则，未测提示或微调后的模型效果。';
  }
  function evidenceResult(row) {
    const timeouts = count(row.errors, e => e === 'timeout');
    let output = row.stop;
    if (row.grade.correct) output = row.result.kind === 'recommend'
      ? row.result.items.map(i => i.id).join(' → ') : results[row.result.kind];
    return (timeouts ? '超时 ' + timeouts + ' 次 · ' : '') + output + ' · ' + row.calls + ' 次工具调用 / ' + row.points + ' 点';
  }
  function initAssistant(core, evidence) {
    function pair() {
      const cold = by('regPair').value === 'cold';
      const ids = cold ? ['Q02','Q10'] : ['Q03','Q12'];
      by('regRequest').textContent = requests[goal(core.taskById(ids[0]))];
      table('regPairs', ids.map(id => {
        const model = evidence.repetitions[0].rows.find(r => r.task_id === id);
        const probe = evidence.host_probes.rows.find(r => r.task === id);
        return [id + ' / ' + core.taskById(id).maxPoints + ' 点', model.responses[0].raw,
          evidenceResult(model), evidenceResult(probe)];
      }));
      by('regDiagnosis').textContent = cold
        ? '两题都在意图处停止，工具点数为零。固定为 cold 后，Q02 交付 B、D。Q10 先查 catalog 花 3 点，余下 2 点不够支付 details 和守卫的 3 点。意图修好也未必能交付。'
        : '两题都选对了 personalized。Q03 首次 details 超时，重试拿到回执。Q12 两次都超时，触及单工具尝试上限。两题都花 11 点，改意图提示解决不了持续超时。';
    }
    by('regPair').addEventListener('change', pair);
    pair();

    function example() {
      const label = by('regSample').value;
      const target = by('regTarget').value;
      by('regExample').textContent = JSON.stringify({messages:[
        {role:'user', content:requests[label]}, {role:'assistant', content:JSON.stringify({goal:target})}
      ]}, null, 2);
      by('regSampleCheck').textContent = target === label
        ? '与原始目标一致。只检查样本结构与标签，没有训练，也不会改变上方成绩。'
        : '标签与原始目标不符。检查主题和偏好，避免把模型的错误首答作为监督信号。';
    }
    by('regSample').addEventListener('change', example);
    by('regTarget').addEventListener('change', example);
    example();

    let dev, rule, report;
    function config() {
      return {cold:by('regCold').value, music:by('regMusic').value, nature:by('regNature').value,
        mode:by('regMode').value, ask:by('regAsk').value, limit:Number(by('regLimit').value)};
    }
    function clearMemo() {
      by('regMemo').hidden = true;
      by('regMemo').textContent = '';
    }
    function invalidate() {
      dev = rule = report = null;
      by('regNew').hidden = by('regDev').hidden = true;
      by('regPrompt').textContent = prompt(config());
      by('regStatus').textContent = '请运行旧题，再冻结选择验收新题。';
      by('regDecision').value = '';
      clearMemo();
    }
    by('regEditor').addEventListener('input', invalidate);
    function render(id, data) {
      table(id, data.rows.map(({item,before,after}) => {
        const title = item.id === item.task.id ? item.id : item.id + ' · ' + item.task.id;
        const intent = after.ask ? after.first + ' → 追问确认 ' + after.intent : after.intent;
        const change = before.correct === after.correct ? '' : after.correct ? '（修复）' : '（退化）';
        return [title + ' / ' + item.max + ' 点', intent + ' / ' + goal(item.task),
          before.outcome + ' → ' + after.outcome + change, before.cost + ' → ' + after.cost];
      }));
      if (id === 'regNewRows') {
        [...by(id).rows].forEach((tr,i) => {
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = '读原文';
          const p = document.createElement('p');
          p.lang = 'en';
          p.textContent = data.rows[i].item.text;
          details.append(summary,p);
          tr.cells[0].append(details);
        });
      }
    }
    by('regDevelop').addEventListener('click', () => {
      invalidate();
      rule = config();
      dev = compare(core, development(core), rule);
      by('regDevScore').textContent = score('旧题',dev);
      render('regDevRows', dev);
      by('regStatus').textContent = '已逐题执行基线和候选规则。先检查 Q02 与 Q10 的预算，再看 Q03 与 Q12 的结果。';
      by('regDev').hidden = false;
    });
    by('regAccept').addEventListener('click', () => {
      if (!dev) return;
      const first = by('regFirst').hidden;
      const test = compare(core, acceptance(core), rule);
      const scope = first ? '首次新题验收' : '已看过新题，本次仅作回归';
      by('regNewScore').textContent = score(scope,test);
      render('regNewRows',test);
      by('regAdvice').textContent = scope + '。' + decision(dev,test,rule) +
        (first ? '' : '本次建议只能用于继续开发，需另换未见题验收。');
      report = ['浏览器规则实验 · ' + modes[rule.mode], prompt(rule), by('regDevScore').textContent,
        by('regNewScore').textContent, by('regAdvice').textContent].join('\n\n');
      if (first) {
        by('regSnapshot').textContent = report;
        by('regFirst').hidden = false;
        by('regAccept').textContent = '用已公开的 6 题重跑回归';
      }
      clearMemo();
      by('regNew').hidden = false;
    });
    by('regDecision').addEventListener('change', clearMemo);
    by('regReason').addEventListener('input', clearMemo);
    by('regReport').addEventListener('click', () => {
      const choice = by('regDecision').value, reason = by('regReason').value.trim();
      by('regMemo').hidden = false;
      by('regMemo').textContent = choice && reason ? report + '\n\n我的决定 · ' + choice + '\n' + reason
        : '先选择保留与否，并用实际结果说明理由。';
    });
    invalidate();
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {
    baseline, contract, runPrefix, runFull, defaultRule, goal, requests, development, acceptance,
    classify, compare, decision, evidenceResult
  };
  if (typeof document === 'undefined') return;
  if (by('prefixLab')) initPrefix();
  if (by('assistantLab')) initAssistant(root.RecommenderAssistantProject, root.CapstoneEvidence.assistant);
})(typeof globalThis !== 'undefined' ? globalThis : this);
