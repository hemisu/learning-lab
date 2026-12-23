// Short, offline exercises for G.07 and G.15.
(function () {
  'use strict';

  function handoff(recovery) {
    const draft = recovery.plan();
    return {draft, phase: 'waiting', minute: 0, deadline: 5, approval: null,
      message: '等待人工审阅。草案尚未提交。'};
  }

  function advance(recovery, state, event) {
    const {phase, draft, approval, deadline} = state;
    if (['stopped', 'ready'].includes(phase)) return state;
    if (event === 'reject') return {...state, phase: 'stopped', approval: null, message: '人工拒绝，本次流程结束。'};
    if (event === 'wait' && phase !== 'paused') {
      const minute = state.minute + 5;
      if (minute >= deadline) return {...state, minute, phase: 'paused', approval: null,
        message: '等待超时，安全暂停。保留原键与草案，旧确认窗口已关闭。'};
    }
    if (event === 'approve') {
      if (phase === 'paused') return {...state, message: '迟到的同意无效。请重新发起审阅。'};
      if (phase === 'waiting') return {...state, phase: 'confirmed', approval: recovery.approvalFor(draft),
        message: '已确认这份草案。恢复前还要核对当前草案。'};
    }
    if (event === 'revise' && draft.quantity === 2) {
      return {...state, draft: recovery.plan({...draft, quantity: 3}), phase: 'paused', approval: null,
        message: '数量与金额已变，旧审阅失效。请重新发起审阅。'};
    }
    if (event === 'reopen' && phase === 'paused') {
      return {...state, phase: 'waiting', deadline: state.minute + 5, approval: null,
        message: '已用当前草案开启新窗口，请重新审阅。'};
    }
    if (event === 'resume' && phase === 'confirmed') {
      if (state.minute >= deadline || !recovery.validApproval(draft, approval)) {
        return {...state, phase: 'paused', approval: null, message: '确认过期或草案不符，请重新审阅。'};
      }
      return {...state, phase: 'ready', message: '恢复到提交前，确认仍匹配。下一步才是服务端权限和库存检查。'};
    }
    return state;
  }

  const providers = [
    {id: 'shop', name: 'catalog_query', version: 'v1'},
    {id: 'other', name: 'catalog_query', version: 'v1'}
  ];
  function checkOrigin({provider, skill, version, scope}) {
    const matches = providers.filter(p => p.name === 'catalog_query' && (provider === 'any' || p.id === provider));
    const reasons = [];
    if (matches.length !== 1) reasons.push('名称冲突，需指定唯一服务');
    else if (matches[0].id !== 'shop') reasons.push('所选服务未获本任务授权');
    else if (version !== matches[0].version) reasons.push('工具契约版本变化，先停用旧许可并审查差异');
    if (skill !== 'reviewed') reasons.push(skill === 'updated' ? 'Skill 已更新，需重新审阅' : 'Skill 来源未核实');
    if (scope !== 'read') reasons.push(scope === 'none' ? '缺少读目录的权限' : '授权过宽，请移除写入与外发');
    return {allowed: reasons.length === 0, reasons};
  }

  if (typeof module !== 'undefined') module.exports = {handoff, advance, checkOrigin};
  if (typeof document === 'undefined') return;
  const by = id => document.getElementById(id);
  if (by('handoffLab')) {
    const recovery = window.AgentRecovery;
    const names = {waiting: '待审阅', confirmed: '已确认', paused: '安全暂停', stopped: '已结束', ready: '可继续校验'};
    let state = handoff(recovery);
    const buttons = by('handoffLab').querySelectorAll('button[data-event]');
    function render() {
      const {draft, minute, deadline, phase} = state;
      by('handoffDraft').textContent = draft.businessKey + ' · 预留 ' + draft.bookId + ' × ' + draft.quantity +
        ' · 合计 ' + draft.totalFen / 100 + ' 元 · 第 ' + minute + ' 分钟 · 窗口截止第 ' + deadline + ' 分钟';
      by('handoffResult').textContent = names[phase] + ' · ' + state.message + ' 写入尝试 0 次。';
      const active = phase === 'waiting' || phase === 'confirmed';
      const enabled = {approve: phase === 'waiting' || phase === 'paused', wait: active, revise: active && draft.quantity === 2,
        reject: active || phase === 'paused', reopen: phase === 'paused', resume: phase === 'confirmed', reset: true};
      for (const button of buttons) button.disabled = !enabled[button.dataset.event];
    }
    for (const button of buttons) button.addEventListener('click', () => {
      const event = button.dataset.event;
      state = event === 'reset' ? handoff(recovery) : advance(recovery, state, event);
      render();
    });
    render();
  }
  if (by('originControls')) {
    function render() {
      const result = checkOrigin({provider: by('originProvider').value, skill: by('originSkill').value,
        version: by('originVersion').value, scope: by('originScope').value});
      by('originResult').dataset.state = result.allowed ? 'ok' : 'review';
      by('originResult').textContent = result.allowed
        ? '可交给书店服务校验 · 仅允许 catalog_query(max_price=20)，没有实际调用。'
        : '暂不调用 · ' + result.reasons.join('。') + '。';
    }
    by('originControls').addEventListener('change', render);
    render();
  }
})();
