(function (root) {
  'use strict';
  // Both the home page and 0.02 start from the published catalog.
  const course = root.COURSE;
  const units = [...course.modules.flatMap(module => module.chapters),
    ...course.guides, ...course.mathematicsPages, ...course.projects];
  const byCode = new Map(units.map(unit => [unit.code, unit]));
  const routes = course.routes.routeMeta.map(meta => ({
    ...meta,
    steps: course.routes[meta.stepsKey].map((step, index) => ({
      ...byCode.get(step.code), ...step, number: index + 1
    })).filter(step => step.href)
  }));

  function href(step, key, preview = false) {
    const query = new URLSearchParams();
    if (key) query.set('route', key);
    if (step.part) query.set('part', step.part);
    if (preview) query.set('preview', '1');
    return step.href + (query.size ? '?' + query : '') + (step.anchor ? '#' + step.anchor : '');
  }

  function entry(key, {rec, generation, python}) {
    let start;
    let task;
    const route = routes.find(item => item.key === key);
    switch (key) {
      case 'llmrec':
        if (!rec) {
          start = 'A.01';
          task = '从一行样本开始，先给书店排一张榜。熟悉回归和分类可以从 C.01 开始。';
        } else if (!generation) {
          start = 'D.01';
          task = '已经会选候选，接着看模型怎样把分数变成概率、逐词生成。读到 D.13 后再比较两种推荐任务。';
        } else {
          start = 'F.01';
          task = '给定读书记录 A、B、C，先说清模型是在 D、E 中重排，还是从整本目录找书。';
        }
        break;
      case 'ml-rec':
        start = rec ? 'C.01' : 'A.01';
        task = rec ? '拿一行曝光日志，判断这本书能否当负例。' : '先改一次直线的斜率，看看哪几条预测更接近实际值。';
        break;
      case 'agent':
        start = generation ? 'G.01' : 'D.01';
        task = generation ? '用 G.01 的报价例子写下书号、数量、单价和应付金额。模型答复后，还要核对哪条记录？' : '先在 D.01 分清分类、续写和检索，再看书店助手怎样用查到的资料回答问题。';
        break;
      case 'systems':
        start = 'I.01';
        task = '先跟踪一份请求。遇到模型结构时，回到 D.09 看一次前向计算。';
        break;
      default:
        start = generation ? 'E.04' : 'D.01';
        task = generation ? '拿一条错误回答，试着判断需要补资料还是更新模型参数。' : '接一句“我喜欢……”，猜两个可能的下一个词。';
    }
    const step = route.steps.find(item => item.code === start) || route.steps[0];
    const review = [];
    if (key === 'llmrec') {
      review.push(['C.01', '没展示的书能算未点击吗？'], ['C.07', '双塔怎样从书库找出候选？'],
        ['D.07', '模型看得到后面的词吗？'], ['D.13', '下一词怎样选出来？'],
        ['C.11', '曝光机会会改变比较吗？'], ['H.06', '哪些题能用来选模型？']);
    } else if (key === 'llm') {
      review.push(['A.05', '分数怎样变成概率？'], ['M.02', '怎样算点积？'], ['B.02', '怎样把误差传回参数？']);
    } else if (key === 'ml-rec') {
      review.push(['M.02', '怎样算点积？'], ['B.02', '一次更新怎么做？'], ['D.05', '为什么要遮住未来？']);
    } else if (key === 'agent') {
      review.push(['G.01', '先看单次报价'], ['D.14', '怎样检查生成结果？'],
        ['G.04', '同一任务试七种编排', 'orchestration-lab'], ['G.10', '何时接入模型和工具？'],
        ['G.13', '用三层护栏拦住越权请求', 'guardrails'], ['C.01', '做项目之前先看曝光']);
    } else {
      review.push(['D.01', '模型在预测什么？'], ['E.02', '训练时保存哪些量？'], ['H.06', '怎样比较两套系统？']);
    }
    review.push(python ? ['E.15', '在 CPU 上跑小模型'] : ['0.03', '第一次跑 Python 从这里开始']);
    const links = review.map(([code, label, anchor]) => {
      const inRoute = route.steps.find(item => item.code === code);
      const target = inRoute || byCode.get(code);
      return {step: anchor ? {...target, anchor} : target, key: inRoute ? key : '', label};
    });
    return {step, task, links};
  }

  function choices(document) {
    return {
      rec: document.getElementById('knowRec').checked,
      generation: document.getElementById('knowGeneration').checked,
      python: document.getElementById('knowPython').checked
    };
  }

  root.StudyRoutes = {routes, href, entry, choices};
})(globalThis);
