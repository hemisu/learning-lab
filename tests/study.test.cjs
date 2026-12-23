'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {returnPoint} = require('../assets/study.js');
const math = require('../assets/linear-math.js');
const {conditional,policy,sample} = require('../assets/generation-sampling.js');
const {audit,candidate} = require('../assets/llm-application.js');
require('../assets/curriculum.js');
require('../assets/study-routes.js');

test('章节在图片加载前就按原图比例留出空间，避免续读时跳位', () => {
  const source = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  for (const {href} of Object.values(require('../chapter-status.json'))) {
    if (!href) continue;
    for (const [img, file] of source(href).matchAll(/<img src="(assets\/course-figures\/[^"]+\.svg)"[^>]*>/g)) {
      const [,width,height] = source(file).match(/viewBox="0 0 (\d+) (\d+)"/);
      assert(img.includes('width="'+width+'"') && img.includes('height="'+height+'"'), href+' '+file);
    }
  }
});

test('首页斜率的每个位置都符合五点最小二乘的独立计算', () => {
  // For b=0.70, sum(x^2)=10, sum(x*(y-b))=12.7, sum((y-b)^2)=16.14.
  for (let n=-180; n<=180; n++) {
    const w=n/100;
    const expected=(10*w*w-25.4*w+16.14)/5;
    assert(Math.abs(math.evaluate(w,.7).loss-expected)<1e-12);
  }
  assert.equal(math.optimum.w,1.27);
  assert.equal(math.optimum.b,.7);
  assert.equal(math.optimum.loss.toFixed(4),'0.0022');
  assert.equal(math.evaluate(-.6,2.8).loss.toFixed(4),'11.4060');
});

test('两条采样预览共用词表顺序，改变截断条件会改变手动选择，原概率不变', () => {
  const logits=conditional([],'normal').logits;
  const all=policy(logits), two=policy(logits,{topK:2});
  assert.deepEqual(all.base,two.base);
  assert.equal(sample(all.final,.5),1);
  assert.equal(sample(two.final,.5),0);
  assert.equal(sample(two.final,.72),1);
  assert(Math.abs(two.final[0]-4/7)<1e-12);
  assert(Math.abs(two.final[1]-3/7)<1e-12);
  assert.deepEqual(two.final.slice(2),[0,0,0,0]);
});

test('Agent 自测和首页的专题入口保留路线、预览状态及实验锚点', () => {
  const {links} = StudyRoutes.entry('agent', {generation:true});
  for (const [code, file, anchor] of [
    ['G.04', 'agent-workflows.html', 'orchestration-lab'],
    ['G.13', 'agent-tool-boundaries.html', 'guardrails']
  ]) {
    const {step, key} = links.find(link => link.step.code === code);
    assert.equal(StudyRoutes.href(step, key, true), file + '?route=agent&preview=1#' + anchor);
    assert.ok(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8').includes('id="' + anchor + '"'));
    const route = StudyRoutes.routes.find(item => item.key === 'agent');
    assert.equal(route.steps.find(s => s.code === code).anchor, undefined);
  }
});

test('已读按当前路线前进，未读恢复小节，同章分段各自保留', () => {
  const plans=StudyRoutes.routes;
  for (const plan of plans) {
    for (const [index,step] of plan.steps.entries()) {
      const {code,part}=step;
      const saved={route:plan.key,code,part,section:'recap'};
      const open=returnPoint(saved,plans,[],{});
      assert.equal(open.step.code,code);
      assert.equal(open.step.anchor,part ? step.anchor : 'recap');
      const progress=part ? {read:false,readParts:{[part]:true}} : {read:true};
      const completed=returnPoint(saved,plans,[],{[code]:progress});
      assert.equal(completed.step.number,Math.min(index+2,plan.steps.length));
      assert.equal(completed.step.part,(plan.steps[index+1] || step).part);
      assert.equal(completed.advance,index<plan.steps.length-1);
    }
  }
  const h6={route:'llm',code:'H.06',part:'extended'};
  assert.equal(returnPoint(h6,plans,[],{'H.06':{readParts:{basic:true}}}).step.anchor,'extended');
  assert.equal(returnPoint(h6,plans,[],{'H.06':{read:true}}).step.code,'H.07');
});

test('没有路线时不擅自加入路线，旧链接只从现行目录解析', () => {
  const units=COURSE.modules.flatMap(m=>m.chapters);
  const visit={code:'D.13',section:'workbench',href:'invalid'};
  const point=returnPoint(visit,StudyRoutes.routes,units,{});
  assert.equal(StudyRoutes.href(point.step,point.plan?.key),'generation-sampling.html#workbench');
  assert.equal(returnPoint({...visit,route:'missing'},StudyRoutes.routes,units,{}),null);
  assert.equal(returnPoint({...visit,code:'none'},StudyRoutes.routes,units,{}),null);
});

test('书店校验只在满足上一层条件时给出下一层结论',()=>{
  const result=(s,id='two')=>{const a=audit(s,id);return [a.syntax,a.schema,a.task];};
  assert.deepEqual(result('{'),[false,null,null]);
  assert.deepEqual(result('{}'),[true,false,null]);
  assert.deepEqual(result(candidate('two','first',true)),[true,true,false]);
  assert.deepEqual(result(candidate('two','bound',true)),[true,true,true]);
  assert.deepEqual(result(candidate('two','bound',false)),[true,true,false]);
  assert.deepEqual(result(candidate('price','bound',false),'price'),[true,true,true]);
});
