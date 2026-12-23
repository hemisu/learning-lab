'use strict';
// Run from any directory with Playwright. No server, account or previous progress required.
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {chromium} = require('playwright');
const status = require('../chapter-status.json');
const lessons = Object.values(status).filter(item => item.status === 'ready');

(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const context = await browser.newContext({reducedMotion:'reduce'});
    const errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (['file:', 'data:', 'blob:'].includes(url.protocol)) return route.continue();
      errors.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5500);
    page.on('pageerror', e => errors.push(e.message));
    const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(()=>requestAnimationFrame(done))));
    const base = pathToFileURL(path.resolve(__dirname,'..')+'/');
    const go = async file => { await page.goto(new URL(file,base).href); await settle(); };
    const text = s => page.locator(s).innerText();
    const change = (s,v) => page.locator(s).evaluate((e,value) => {
      e.value=value; e.dispatchEvent(new Event('input',{bubbles:true}));
    },v);
    const enter = async preview => {
      await page.click('#tab-agent');
      await page.check('#knowGeneration');
      assert.equal(await page.getAttribute('#primaryStart','href').then(s=>new URL(s,base).search),preview?'?route=agent&preview=1':'?route=agent');
      assert.match(await text('#primaryStart'),/G\.01/);
      assert.equal(await page.locator('#primaryStart').evaluate(e=>e.href),
        await page.locator('#agentStart .button.primary').evaluate(e=>e.href));
    };
    await page.setViewportSize({width:1366,height:768});
    await go('index.html?preview=1');
    await enter(true);
    assert.equal(await page.evaluate(()=>localStorage.length),0);
    await go('index.html');
    assert.match(await text('#primaryStart'),/D\.01/);
    await change('#demoSlope','1.27');
    assert.equal(await text('#demoLoss'),'0.0022');
    await page.click('#demoContinue');
    // The input exists with its HTML default before the lesson applies the URL parameters.
    await page.waitForLoadState('load');
    assert.equal(await page.inputValue('#manualW'),'1.27');
    assert.equal(await page.inputValue('#manualB'),'0.7');
    assert.match(await text('#slopeChange'),/0\.0022/);
    await page.click('#manualFlat'); await page.click('#manualReset');
    assert.match(await text('#slopeChange'),/0\.0022/);
    await go('index.html');
    await change('#demoSlope','-0.23');
    await page.click('#demoReset');
    assert.equal(await text('#demoLoss'),'1.3470');
    await enter(false);
    await page.click('#primaryStart');
    await page.waitForSelector('body[data-chapter="G.01"]');
    // Wait for the lesson navigation and styles, before decoding the lazy figure.
    await page.waitForLoadState('load');
    const labTop=await page.evaluate(async () => {
      const section=document.getElementById('laboratory');
      section.scrollIntoView({behavior:'instant'});
      const before=section.getBoundingClientRect().top;
      await document.querySelector('.course-figure img').decode();
      return [before,section.getBoundingClientRect().top];
    });
    assert(Math.abs(labTop[0]-labTop[1])<1,'Figure loading moved G.01 out of position');
    await settle();
    await go('index.html');
    const resume=new URL(await page.locator('#primaryStart').evaluate(a=>a.href));
    assert.equal(resume.hash,'#laboratory');
    assert.equal(resume.search,'?route=agent');
    await go('index.html#agentStart');
    await page.click('#tab-systems');
    await page.reload(); await settle();
    assert.match(await text('#primaryStart'),/I\.01/);
    await page.click('#tab-agent');
    await page.check('#knowPython');
    assert.equal(await page.locator('#primaryStart').evaluate(a=>a.href), resume.href);
    await page.click('#primaryStart');
    await page.click('#finishRead');
    assert.equal(await page.getAttribute('#markRead','aria-pressed'),'true');
    await go('ai-glossary.html#term-skill');
    await go('index.html');
    assert.match(await text('#primaryStart'),/G\.02/);
    assert.match(await text('#previousLesson'),/G\.01/);
    assert(await page.isChecked('#knowGeneration'));

    for (const width of [1366,390,320]) {
      await page.setViewportSize({width,height:width>800?768:844});
      await go('linear-regression.html?preview=1#slope-lab');
      await change('#manualW','1.25'); await change('#manualB','0.7');
      assert.match(await text('#slopeChange'),/0\.0030/);
      await page.click('#finishRead');
      assert.equal(await page.getAttribute('#finishRead','aria-pressed'),'true');
      await go('generation-sampling.html?preview=1#sampling-lab');
      assert.match(await text('#genPreview'),/狗/);
      await page.selectOption('#genTopK','2');
      assert.match(await text('#genPreview'),/猫/);
      assert.match(await text('#genBars .picked'),/57\.1%/);
      await page.fill('#genU','1');
      assert(await page.isDisabled('#genManual'));
      await page.fill('#genU','0.5');
      await page.click('#genManual');
      assert.match(await text('#genTokens'),/猫/);
      assert.match(await text('#genBars .gen-row:has(b:text-is("睡"))'),/60\.0%\s*70\.6%/);
      await page.click('#genNext');
      assert.match(await text('#genLast'),/种子 u = 0\.2523451747838408/);
      await change('#genTemperature','0');
      assert.match(await text('#genPreview'),/T = 0.*贪心/);
      assert(await page.isDisabled('#genManual'));
      await page.selectOption('#genMode','greedy');
      assert(await page.isDisabled('#genManual'));
      assert.match(await text('#genPreview'),/贪心/);
      await page.click('#genReset');await page.click('#genRun');
      assert.match(await text('#genTokens'),/猫\s*睡\s*。\s*EOS/);
      assert(await page.isDisabled('#genNext'));
      assert.equal(await page.locator('#genBars .gen-row').count(),0);
      await page.keyboard.press('Control+k');
      await page.fill('.study-finder input','Skill');
      await page.waitForSelector('.study-finder a[href*="#term-skill"]');
      assert.equal(await page.getAttribute('.study-finder a:first-child','target'),'_blank');
      await page.locator('.study-finder input').dispatchEvent('keydown', {key:'Enter',isComposing:true});
      assert(await page.isVisible('.study-finder[open]'));
      await page.keyboard.press('Escape');
      assert(await page.isHidden('.study-finder'));
      assert.match(await text('#genTokens'),/EOS/);

      await go('llm-application.html?preview=1#laLab');
      for (const label of ['组装消息','检查语法','检查字段','检查任务']) {
        assert.equal(await text('#laNext'),label);
        await page.click('#laNext');
      }
      assert.match(await text('#laOutcome'),/数量不一致/);
      assert(await page.isDisabled('#laNext'));
      await page.click('#laBack');
      assert.equal(await text('#laNext'),'检查任务');
      const verify = async (state,word) => {
        await page.click('#laRun');
        assert.equal(await page.getAttribute('#laOutcome','data-result'),state);
        assert.match(await text('#laOutcome'),word);
      };
      await verify('fail',/数量不一致/);
      await page.selectOption('#laStrategy','bound');
      await verify('pass',/7800 分/);
      await page.uncheck('#laCatalog');
      await verify('fail',/应为 quoted/);
      await page.selectOption('#laCase','price');
      await verify('pass',/null/);
      await page.fill('#laOutput','{');
      await verify('fail',/语法/);
      assert.match(await text('#laSteps li:last-child'),/未检查/);
      await page.fill('#laOutput','{}');
      await verify('fail',/字段/);
      await page.click('#laReset');
      assert.equal(await page.getAttribute('#laOutcome','data-result'),'pending');
      assert.equal(await page.evaluate(()=>localStorage.getItem('learning-lab-position-v1')).then(JSON.parse).then(s=>s.visit.code),'G.01');
    }
    console.log('Route selection, resume, preview, keyboard search, A.01, D.13 and G.01 passed.');

    for (const {href} of lessons) {
      await page.setViewportSize({width:1366,height:768});
      await go(href+'?preview=1');
      assert.equal(await page.locator('.find-study').count(),1,href);
      assert.equal(await page.locator('#finishRead').count(),1,href);
      await page.keyboard.press('Control+k');
      await page.fill('.study-finder input','D.13');
      assert.equal(await page.getAttribute('.study-finder a:first-child','href'),'generation-sampling.html?preview=1',href);
      await page.keyboard.press('Escape');
      assert(await page.isHidden('.study-finder'),href);
      await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
      await settle();
      const issues=await page.evaluate(()=>{
        const errors=[];
        const rect=el=>el.getBoundingClientRect();
        const mark=rect(document.querySelector('#markRead'));
        if (mark.height===0 || mark.bottom>innerHeight+1) errors.push('read control');
        const active=document.querySelector('.lesson-toc .active');
        if(active){
          const frame=rect(active.parentElement);
          if(rect(active).top<frame.top-1||rect(active).bottom>frame.bottom+1)errors.push('active row');
        }
        const authored=[...document.querySelectorAll('p')].filter(p=>/^(建议|推荐)?先修[：:]/.test(p.textContent.trim()));
        const refs=authored.flatMap(p=>[...p.querySelectorAll('a')].map(a=>a.pathname));
        if([...document.querySelectorAll('#lessonPrereqBar a')].some(a=>refs.includes(a.pathname)))errors.push('duplicate prerequisites');
        return errors;
      });
      assert.deepEqual(issues,[],href+': '+issues.join(', '));
      await page.setViewportSize({width:390,height:844});
      await settle();
      assert(await page.isVisible('#finishRead'),href);
      if(await page.locator('.nav-mobile-toggle').count()){
        await page.click('.nav-mobile-toggle');
        const visible=await page.evaluate(()=>{
          const mark=document.querySelector('#markRead').getBoundingClientRect();
          return mark.height>0 && mark.bottom<=document.querySelector('.lesson-nav').getBoundingClientRect().bottom+1;
        });
        assert(visible,href);
      }
      const split=await page.evaluate(()=>[...document.querySelectorAll('label>sub,label>sup')].filter(el=>
        el.getClientRects().length && getComputedStyle(el.parentElement).display==='grid').length);
      assert.equal(split,0,href);
    }
    assert.deepEqual(errors,[]);
    console.log(lessons.length+' lessons passed desktop and mobile navigation, prerequisite and label checks.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
