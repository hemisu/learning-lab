'use strict';
const assert = require('node:assert/strict');
const {checkNumber} = require('../assets/lesson.js');
for (const raw of ['', ' ', 'NaN', 'Infinity', '-Infinity', 'hello', '0x10', '1,2', '1e999']) assert.equal(checkNumber(raw,0).correct,false,raw);
assert.equal(checkNumber('0',0).correct,true);
assert.equal(checkNumber(' 0.458145 ',0.4581453659).correct,true);
assert.equal(checkNumber('4.58145e-1',0.4581453659).correct,true);
assert.equal(checkNumber('0.45',0.4581453659).correct,false);
assert.equal(checkNumber('1.01',1,0.001,0).correct,false);
assert.equal(checkNumber('0',0,-1).correct,false);
console.log('lesson: numerical answer validation passed');

// Independent page instances share browser storage; one must not erase another's work.
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../assets/lesson.js'),'utf8');
const store = new Map();
let writes = 0;
function page(chapter, search = '', blocked = false, course = null) {
  const label = {textContent:''}, pagination = {innerHTML:''}, listeners = {};
  const context = {URLSearchParams,location:{search},innerHeight:900,COURSE:course,
    localStorage:{getItem(k){if(blocked)throw new Error('disabled');return store.get(k)??null;},setItem(k,v){if(blocked)throw new Error('disabled');writes++;store.set(k,v);}},
    document:{body:{dataset:{chapter}},querySelectorAll(){return [];},getElementById(id){return id==='lessonProgress'?label:id==='chapterPagination'?pagination:null;}},
    addEventListener(type,fn){listeners[type]=fn;},requestAnimationFrame(fn){fn();}};
  vm.createContext(context); vm.runInContext(source,context);
  return {context,label,pagination,listeners};
}
const a=page('D.01'),b=page('D.02'),same=page('D.01');
a.context.Lesson.recordExercise('first',true);
b.context.Lesson.recordExercise('second',true);
same.context.Lesson.recordExercise('third',true);
const saved=JSON.parse(store.get('learning-lab-progress-v1'));
assert.deepEqual(saved,{'D.01':{exercises:{first:true,third:true}},'D.02':{exercises:{second:true}}});
a.listeners.storage({key:'learning-lab-progress-v1'});
assert.match(a.label.textContent,/2 项练习/);
const before=writes,preview=page('D.05','?preview=1');
preview.context.Lesson.recordExercise('qa',true);
assert.equal(writes,before);assert.match(preview.label.textContent,/1 项练习/);
const disabled=page('D.03','',true);
disabled.context.Lesson.recordExercise('one',true);disabled.context.Lesson.recordExercise('two',true);
assert.match(disabled.label.textContent,/2 项练习/);
store.clear();a.listeners.storage({key:null});
assert.match(a.label.textContent,/0 项练习/);
console.log('lesson: shared-tab merge, preview isolation, disabled storage and storage reset passed');

// H.06 appears twice in the route: its first visit must return to Tokenizer,
// while the second visit must continue to reliability rather than restart.
const catalogContext = {};
vm.createContext(catalogContext);
vm.runInContext(fs.readFileSync(require.resolve('../assets/curriculum.js'),'utf8'),catalogContext);
const catalog = JSON.parse(JSON.stringify(catalogContext.COURSE));
for (const m of catalog.modules) for (const c of m.chapters) c.href = c.code+'.html';
const basic = page('H.06','?route=llm&part=basic&preview=1',false,catalog).pagination.innerHTML;
assert.match(basic,/D\.02\.html\?route=llm&amp;preview=1/); assert.match(basic,/D\.03\.html\?route=llm&amp;preview=1/);
const extended = page('H.06','?route=llm&part=extended',false,catalog).pagination.innerHTML;
assert.match(extended,/H\.01\.html/); assert.match(extended,/H\.07\.html/);
assert.equal(page('H.06','?route=llm&part=invalid&preview=1',false,catalog).pagination.innerHTML,basic);
const probability = page('D.02','?route=llm&preview=1',false,catalog).pagination.innerHTML;
assert.match(probability,/H\.06\.html\?route=llm&amp;part=basic&amp;preview=1#basics/);
const cache = page('H.01','?route=llm',false,catalog).pagination.innerHTML;
assert.match(cache,/H\.06\.html\?route=llm&amp;part=extended#extended/);
assert.match(page('H.07','?route=llm',false,catalog).pagination.innerHTML,/E\.04\.html/);
assert.match(page('D.12','?route=llm',false,catalog).pagination.innerHTML,/D\.13\.html/);
assert.match(page('D.13','?route=llm',false,catalog).pagination.innerHTML,/E\.01\.html/);
assert.match(page('E.04','?route=llm',false,catalog).pagination.innerHTML,/E\.05\.html/);
console.log('lesson: repeated evaluation chapter, anchors, preview links and method-selection order passed');

// Ordinary catalog entries remain in their module, even for chapters on the core route.
const h6=page('H.06','?preview=1',false,catalog).pagination.innerHTML;
assert.match(h6,/H\.05\.html\?preview=1/);assert.match(h6,/H\.07\.html\?preview=1/);assert.doesNotMatch(h6,/D\.03|route=llm/);
assert.match(page('E.04','',false,catalog).pagination.innerHTML,/E\.05\.html/);
assert.doesNotMatch(page('E.04','',false,catalog).pagination.innerHTML,/E\.01\.html/);
assert.match(page('D.02','?route=unknown',false,catalog).pagination.innerHTML,/D\.03\.html/);
assert.doesNotMatch(page('H.05','?route=llm',false,catalog).pagination.innerHTML,/route=llm/);
console.log('lesson: ordinary module navigation cannot silently join the core route');

// Guides have their own two-page route and do not enter the 87 chapter count.
catalog.guides=[{code:'0.01',title:'任务地图',status:'ready',href:'ai-task-map.html'},{code:'0.02',title:'学习导学',status:'ready',href:'learning-guide.html'}];
const guideFirst=page('0.01','?preview=1',false,catalog).pagination.innerHTML;
assert.match(guideFirst,/learning-guide\.html\?preview=1/);
assert.match(guideFirst,/index\.html#catalog/);
const guideSecond=page('0.02','?preview=1',false,catalog).pagination.innerHTML;
assert.match(guideSecond,/ai-task-map\.html\?preview=1/);
assert.doesNotMatch(guideSecond,/D\.01/);
console.log('lesson: separate guide route and preview preservation passed');

const mathCatalog={...catalog,mathematicsPages:[{code:'M.01',title:'符号',status:'ready',href:'math-notation.html'},{code:'M.02',title:'向量',status:'planned'}]};
const mathFirst=page('M.01','?preview=1',false,mathCatalog).pagination.innerHTML;
assert.match(mathFirst,/M\.02/);assert.match(mathFirst,/规划中/);assert.match(mathFirst,/index\.html#module-mathematics/);
assert.match(page('M.02','?preview=1',false,mathCatalog).pagination.innerHTML,/math-notation\.html\?preview=1/);
console.log('lesson: mathematics route stays separate from chapter and guide routes');

const projectCatalog={...catalog,projects:[{code:'P.01',title:'推荐项目',status:'ready',href:'project-one.html'},{code:'P.02',title:'语言模型项目',status:'planned'},{code:'P.03',title:'推荐助手',status:'planned'}]};
const projectFirst=page('P.01','?preview=1',false,projectCatalog);
assert.match(projectFirst.pagination.innerHTML,/P\.02/);assert.match(projectFirst.pagination.innerHTML,/规划中/);
assert.match(projectFirst.pagination.innerHTML,/index\.html#module-projects/);
assert.doesNotMatch(projectFirst.pagination.innerHTML,/M\.01|D\.01/);
assert.match(page('P.02','?preview=1',false,projectCatalog).pagination.innerHTML,/project-one\.html\?preview=1/);
const projectWrites=writes;projectFirst.context.Lesson.recordExercise('project-check',true);assert.equal(writes,projectWrites);
console.log('lesson: projects have an independent route, planned neighbours and isolated preview records');

// Batch 2: multi-route pagination across ml-rec, llmrec, agent, systems + standalone part=basic isolation + legacy #markRead.
for (const p of catalog.projects) p.href = p.code + '.html';
const mlRec = page('A.06','?route=ml-rec&preview=1',false,catalog).pagination.innerHTML;
assert.match(mlRec,/A\.05\.html\?route=ml-rec&amp;preview=1/);
assert.match(mlRec,/C\.01\.html\?route=ml-rec&amp;preview=1/);
const sys = page('I.06','?route=systems',false,catalog).pagination.innerHTML;
assert.match(sys,/E\.14\.html\?route=systems/);
assert.match(sys,/H\.02\.html\?route=systems/);
const llmrec = page('C.13','?route=llmrec',false,catalog).pagination.innerHTML;
assert.match(llmrec,/C\.12\.html\?route=llmrec/);
assert.match(llmrec,/F\.11\.html\?route=llmrec/);
const agentTail = ['G.17', 'G.18', 'G.19', 'G.20', 'G.21', 'P.01', 'P.03'];
for (let i = 1; i < agentTail.length - 1; i++) {
  const pagination = page(agentTail[i], '?route=agent', false, catalog).pagination.innerHTML;
  for (const neighbor of [agentTail[i - 1], agentTail[i + 1]]) {
    assert.ok(pagination.includes(neighbor + '.html?route=agent'), agentTail[i] + ' → ' + neighbor);
  }
}

// Standalone ?part=basic (without route=llm) marks only basic read, not full chapter.
store.clear();
const markBtnListeners = {};
const markBtn = { textContent: '', addEventListener(t, fn) { markBtnListeners[t] = fn; } };
const h6BasicLabel = { textContent: '' };
const h6BasicCtx = {
  URLSearchParams, location: { search: '?part=basic' }, innerHeight: 900, COURSE: catalog,
  localStorage: { getItem(k) { return store.get(k) ?? null; }, setItem(k, v) { store.set(k, v); } },
  document: { body: { dataset: { chapter: 'H.06' } }, querySelectorAll() { return []; }, getElementById(id) { return id === 'lessonProgress' ? h6BasicLabel : id === 'markRead' ? markBtn : null; } },
  addEventListener() {}, requestAnimationFrame(fn) { fn(); }
};
vm.createContext(h6BasicCtx); vm.runInContext(source, h6BasicCtx);
assert.equal(typeof markBtnListeners.click, 'function');
markBtnListeners.click();
const h6Saved = JSON.parse(store.get('learning-lab-progress-v1'));
assert.deepEqual(h6Saved['H.06'].readParts, { basic: true, extended: false });
assert.equal(h6Saved['H.06'].read, false);
assert.match(h6BasicLabel.textContent, /评估基础 · 已标记阅读/);
console.log('lesson: multi-route pagination, standalone part=basic isolation and legacy markRead binding passed');
