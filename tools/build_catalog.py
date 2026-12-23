"""Generate offline browser metadata from curriculum plans and publication status.

Run: python3 tools/build_catalog.py (from any working directory).
This updates assets/curriculum.js and its versioned HTML references.
Use --metadata-only when chapter HTML files are being edited independently.
It never marks a chapter ready itself.
"""
from pathlib import Path
import json
import re
import hashlib
import argparse

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--metadata-only', action='store_true',
                    help='Generate metadata without rewriting chapter HTML')
options = parser.parse_args()

ROOT = Path(__file__).resolve().parents[1]
plan = (ROOT / 'CURRICULUM_PLAN.md').read_text()
detail = (ROOT / 'LLM_CURRICULUM.md').read_text()
status = json.loads((ROOT / 'chapter-status.json').read_text())
clean = lambda value: re.sub(r'\*\*|`|〔已有〕', '', value).strip()
llm_titles = {m.group(1): (m.group(2), m.group(3)) for m in re.finditer(r'^### ([DEH]\.\d{2}) (.+?)〔(核心|进阶)〕$', detail, re.M)}
module_meta = [
    ('A','ml','机器学习','模型怎样从数据中学习','定义预测问题，训练、评估和诊断模型。','拟合直线、数据切分、模型对照'),
    ('B','dl','深度学习','从一个神经元到多层网络','手算梯度，完成小网络训练并定位故障。','计算图、张量流、训练诊断'),
    ('C','rec','推荐系统','从用户行为到推荐列表','建立并评估召回、排序与重排系统。','交互矩阵、向量召回、列表重排'),
    ('D','llm','语言模型与 Transformer','从文字到预测，一步一步拆开','理解文本表示、模型结构、训练目标与生成。','概率树、Token 工坊、Attention 工作台'),
    ('E','training','训练、微调与对齐','数据怎样改变模型行为','理解预训练、SFT、LoRA、偏好与 RL。','监督位置、低秩更新、偏好概率'),
    ('H','inference','推理、评估与扩展','怎样更快运行，怎样判断有效','理解缓存、成本、可靠性与系统取舍。','缓存回放、量化误差、评估对照'),
    ('I','architecture','LLM 架构与运行系统','把模型、训练和服务画清楚','读懂模型配置、设备状态与请求生命周期。','张量结构图、显存时间线、服务 trace'),
    ('F','llmrec','LLM4Rec 与生成式推荐','推荐系统与语言模型会合','区分路线，在统一基线下比较效果和成本。','语义与行为、物品编码、有效生成'),
    ('G','agent','LLM 应用与 Agent','从生成回答到执行任务','编排工具与多角色协作，验证安全边界和任务结果。','分层护栏、事件重放、代码验收与回滚')
]
modules=[]
for code,identifier,title,question,goal,experiment in module_meta:
    chapters=[]
    for match in re.finditer(r'^\| ('+code+r'\.\d{2}) \| (.+?) \| (.+?) \| (.+?) \|$',plan,re.M):
        chapter_code,topic,lab,assessment=match.groups()
        if chapter_code in llm_titles: name,level=llm_titles[chapter_code]
        else:
            name=clean(topic).split('：',1)[0]
            level='进阶' if '〔进阶〕' in name else ''
            name=name.replace('〔进阶〕','')
        c={'code':chapter_code,'title':name,'description':clean(assessment),'tags':clean(topic)+' '+clean(lab),'level':level,'status':'planned'}
        entry=status.get(chapter_code,{})
        if entry.get('status')=='ready':
            assert (ROOT / entry['href']).is_file(), f'Missing ready chapter {chapter_code}'
            c.update(href=entry['href'],status='ready')
        elif entry.get('status')=='building': c['status']='building'
        chapters.append(c)
    modules.append(dict(id=identifier,code=code,title=title,question=question,goal=goal,experiment=experiment,chapters=chapters))
assert len({c['code'] for m in modules for c in m['chapters']})==87
symbols=['∑','x · y','AB','∂','∂L','P(x)','E[X]','L(θ)','H(p)','rank','∇²','±']
mathematics=[]
mathematics_pages=[]
for i,match in enumerate(re.finditer(r'^\| (M\.\d{2}) \| (.+?) \| (.+?) \| (.+?) \|$',plan,re.M)):
    code,title,uses,task=match.groups()
    mathematics.append([symbols[i],clean(title),clean(task),clean(uses),code])
    page={'code':code,'title':clean(title).replace('〔进阶〕',''),'description':clean(task),'status':'planned'}
    entry=status.get(code,{})
    if entry.get('status')=='ready':
        assert (ROOT/entry['href']).is_file(), f'Missing ready mathematics topic {code}'
        page.update(href=entry['href'],status='ready')
    elif entry.get('status')=='building':page['status']='building'
    mathematics_pages.append(page)
assert len(mathematics)==12
guides=[]
for match in re.finditer(r'^\| (0\.\d{2}) \| (.+?) \| (.+?) \| (.+?) \|$',plan,re.M):
    code,title,lab,assessment=match.groups()
    guide={'code':code,'title':clean(title).split('：',1)[0],'description':clean(assessment),'tags':clean(lab),'status':'planned'}
    entry=status.get(code,{})
    if entry.get('status')=='ready':
        assert (ROOT/entry['href']).is_file(), f'Missing ready guide {code}'
        guide.update(href=entry['href'],status='ready')
    elif entry.get('status')=='building': guide['status']='building'
    guides.append(guide)
assert len(guides)==2

projects=[]
for match in re.finditer(r'^\| (P\.\d{2}) (.+?) \| (.+?) \| (.+?) \|$',plan,re.M):
    code,title,milestones,assessment=match.groups()
    project={'code':code,'title':clean(title),'description':clean(milestones),'assessment':clean(assessment),'status':'planned'}
    entry=status.get(code,{})
    if entry.get('status')=='ready':
        assert (ROOT/entry['href']).is_file(), f'Missing ready project {code}'
        project.update(href=entry['href'],status='ready')
    elif entry.get('status')=='building': project['status']='building'
    projects.append(project)
assert [p['code'] for p in projects]==['P.01','P.02','P.03']

# The accepted expansion is structured data; publication stays separate from
# upgrade acceptance. An old ready page is not evidence that its v2 work passed.
designs = json.loads((ROOT/'docs/curriculum-v2/outline.json').read_text())
design_ids = [c['id'] for c in designs]
assert len(design_ids) == len(set(design_ids)), 'Duplicate curriculum design ID'
legacy_ids = {c['code'] for m in modules for c in m['chapters']}
legacy_ids.update(c['code'] for c in guides + mathematics_pages + projects)
assert legacy_ids <= set(design_ids), 'Expansion must preserve every existing unit'
assert set(status) <= set(design_ids), 'Publication status contains an unknown chapter'
by_design = {c['id']: c for c in designs}

def upgraded(entries, prefix, kind='chapter'):
    previous = {entry['code']: entry for entry in entries}
    result = []
    for design in designs:
        code = design['id']
        if not code.startswith(prefix + '.'):
            continue
        entry = dict(previous.get(code, {}))
        entry.update(code=code, title=design['title'],
                     prerequisites=design['prerequisites'],
                     practicePrerequisites=design.get('practice_prerequisites', []),
                     tags=' '.join(design['sections']),
                     kind='paper' if '.P' in code else kind)
        if code not in previous:
            entry.update(description=design['acceptance'], level='论文精读' if '.P' in code else '')
        entry.pop('href', None)
        publication = status.get(code, {})
        entry['status'] = publication.get('status', 'planned')
        assert entry['status'] in {'planned', 'building', 'ready'}, f'Invalid status for {code}'
        if entry['status'] == 'ready':
            href = publication.get('href', '')
            assert href and (ROOT/href).is_file(), f'Missing ready {kind} {code}'
            entry['href'] = href
        result.append(entry)
    return result

for module in modules:
    module['chapters'] = upgraded(module['chapters'], module['code'])
guides = upgraded(guides, '0', 'guide')
projects = upgraded(projects, 'P', 'project')
mathematics_pages = upgraded(mathematics_pages, 'M', 'mathematics')
all_entries = [c for m in modules for c in m['chapters']] + guides + mathematics_pages + projects
used_by = {}
for item in all_entries:
    for pre in item.get('prerequisites', []):
        code_ref = pre.split('（', 1)[0].strip()
        if re.fullmatch(r'M\.\d{2}', code_ref):
            used_by.setdefault(code_ref, []).append(item['code'])
existing_math = {entry[4]: entry for entry in mathematics}
math_symbols = {'M.13': 'EMA', 'M.14': '≈'}
mathematics = [existing_math.get(c['code'], [math_symbols.get(c['code'], '∑'), c['title'],
    by_design[c['code']]['acceptance'], '、'.join(used_by.get(c['code'], [])) or '按需查阅', c['code']]) for c in mathematics_pages]
assert {c['code'] for c in all_entries} == set(design_ids), 'Some designs are absent from the catalog'
# The home page, the self-assessment and lesson navigation use these same steps.
# A section heading marks the first step of a phase. Repeated visits use a part.
def route(*phases):
    steps = []
    seen = set()
    for heading, codes in phases:
        for index, key in enumerate(codes.split()):
            code, _, part = key.partition('/')
            assert code in by_design and key not in seen, key
            seen.add(key)
            step = {'code': code}
            if index == 0:
                step['phase'] = heading
            if part:
                assert code == 'H.06' and part in ('basic', 'extended')
                step.update(part=part, anchor='basics' if part == 'basic' else 'extended',
                            routeTitle='哪些题可以用来选模型？' if part == 'basic' else '接着做配对比较，差距有多稳？')
            steps.append(step)
    return steps


language_start = ('从一句话到一组数', 'D.01 D.02 H.06/basic D.03 D.04')
decoder = ('怎样只看前文，预测下一个词？', 'D.05 D.06 D.07 D.08 B.07 D.P1 D.09')
llm_steps = route(
    language_start, decoder,
    ('先学一次，再生成两个词', 'D.12 D.13'),
    ('准备预训练数据，认识不同架构', 'E.01 E.02 D.10'),
    ('提示引导、推理缓存与系统评估', 'D.14 H.01 H.06/extended H.07'),
    ('先选改进方案，再用示例和偏好微调', 'E.04 E.05 E.06 E.07 E.P1 E.09 E.10'),
)
llm_core = list(dict.fromkeys(step['code'] for step in llm_steps))
llm_advanced = route(
    ('自己训练一个模型', '0.03 B.04 B.05 B.06 B.08 B.14 E.15 E.16 P.02'),
    ('结构与长上下文', 'D.11 D.15 D.16 D.P2 D.17 H.05 D.18'),
    ('训练成本、优化器与强化学习', 'E.03 E.14 E.11 E.12 E.13 E.17 B.10 B.11 E.18 E.19'),
    ('推理、量化与多模态', 'H.02 H.P1 H.03 E.08 H.04 H.08 H.09 H.10'),
)
ml_start = ('先做出一份可信的预测', 'A.01 A.02 A.03 A.04 A.05 A.06')
recommendation = ('从曝光到召回，再排出第一张榜单', 'C.01 C.02 C.03 C.04 B.01 B.02 C.05 C.06 B.03 B.09 C.07 C.08')
ml_rec_steps = route(
    ml_start, recommendation,
    ('先看遮罩，再预测下一本书', 'D.07 C.09 C.10 C.11 P.01'),
    ('按需回顾正则化、树模型、聚类与降维', 'A.07 A.08 A.09 A.10 A.11 A.12'),
    ('深度学习进阶：初始化、优化器、视觉/序列与训练诊断', 'B.06 B.10 B.11 B.12 B.13 B.14'),
    ('工业应用中的计算、时机与实验', 'C.12 C.13 C.14 C.15 C.16'),
)
llmrec_steps = route(
    ml_start, recommendation, language_start, decoder,
    ('生成、序列与离线对照', 'D.12 D.13 D.14 C.09 C.10 C.11 H.01 H.06/extended H.07'),
    ('共同起点 · 用相同候选比较三种方法', 'F.01 F.02 F.03'),
    ('表示与冷启动 · 新书上架时能用什么？', '0.03 F.09'),
    ('重排与解释 · 调换输入顺序会怎样？', 'G.01 F.04 G.02 G.03 G.10 F.10'),
    ('生成式推荐 · 一步步写出书号', 'F.05 M.02 A.11 F.06 F.07'),
    ('生成式推荐进阶 · 从一对偏好到策略更新', 'E.05 E.06 E.07 E.09 E.10 F.08 E.11 E.12 E.13 C.12 C.13 F.11'),
    ('做一轮自己的推荐对照', 'C.16 P.01'),
    ('选做 · 让助手执行并验收任务', 'G.04 G.05 G.06 G.07 G.08 G.11 G.12 G.14 P.03'),
)
agent_steps = route(
    language_start, decoder,
    ('从生成到单次报价', 'D.13 D.14 G.01'),
    ('检索、调用工具并检查结果', 'G.02 G.03 G.04 H.01 H.06/extended H.07 G.P1 H.05 G.05 G.06 G.07 G.08'),
    ('从协作到持续执行', 'G.09 G.10 G.11 G.12 G.13 G.14 G.15 G.16 G.17 G.18'),
    ('处理异步事件、修改代码与持续改进', 'G.19 G.20 G.21'),
    ('选做 · 把推荐助手交给真实任务检验', 'P.01 P.03'),
)
systems_steps = route(
    ('读配置，跟一次请求走过缓存', 'I.01 D.09 D.13 H.01 D.10 D.11 D.15 H.05 I.02 I.03'),
    ('比较稀疏计算与多模态', 'D.16 I.04 H.08 I.05'),
    ('先算显存，再看分块与并行', 'E.14 I.06 H.02 I.P1 I.07 I.08 I.09'),
    ('推理服务中的等待和计算', 'H.P1 H.03 I.10 I.11 I.12 I.13'),
)
route_meta = [
    dict(key='llm', label='LLM 入门', shortLabel='LLM 核心路线', stepsKey='llmSteps', panelId='llmStart',
         summary='先算一句话的概率，跟着一个小模型学一次，再用概率表生成两个词。想自己训练时，展开下方的进阶实践。'),
    dict(key='ml-rec', label='机器学习与推荐', shortLabel='ML 与推荐路线', stepsKey='mlRecSteps', panelId='mlStart',
         summary='先划分训练集和测试集，再给书店排一张榜。矩阵分解前练一次反向传播，双塔召回前学张量和向量查表。'),
    dict(key='llmrec', label='LLM4Rec', shortLabel='LLM4Rec 路线', stepsKey='llmrecSteps', panelId='llmrecStart',
         summary='以推荐下一本书为例。学完 F.01–F.03 后，按目标选表示、重排或生成。每个分支都可以单独展开。'),
    dict(key='agent', label='Agent 工程', shortLabel='Agent 路线', stepsKey='agentSteps', panelId='agentStart',
         summary='从书店报价开始，练习编排、分层护栏和异步恢复，再用代码修改和推荐助手检验改进。'),
    dict(key='systems', label='LLM 系统架构', shortLabel='系统架构路线', stepsKey='systemsSteps', panelId='systemsStart',
         summary='第一次读配置只跟踪序列长度和层数。看懂缓存后再比较模型架构，按需深入显存、分布式训练和服务调度。'),
]

# Build reciprocal links from each workshop's visible chapter references.
# Anchors live in the supplementary pages, outside the numbered curriculum.
def study_links():
    links = {}
    for filename, label, tag in [('bookstore.html', '书店实验', 'section'),
                                 ('papers.html', '论文选读', 'details')]:
        source = (ROOT / filename).read_text()
        blocks = re.split(r'<'+tag+r' class="(?:paper|article-section)" id="([^"]+)">', source)
        for anchor, body in zip(blocks[1::2], blocks[2::2]):
            title = re.search(r'<(?:h2|summary)>(?:<time>[^<]+</time>)?([^<]+)<', body)
            references = re.search(r'<p class="continue">(.+?)</p>', body)
            assert title and references, (filename, anchor)
            targets = re.findall(r'<a href="([^"]+)">([A-Z0-9]\.(?:P\d|\d{2}))', references[1])
            assert targets, (filename, anchor)
            for href, code in targets:
                assert code in by_design, (code, href)
                if status.get(code, {}).get('status') == 'ready':
                    expected = status[code]['href']
                    assert href.partition('#')[0] == expected, f'{filename}#{anchor}: {code} links to {href}, expected {expected}'
                links.setdefault(code, []).append(dict(label=label, title=title[1], href=filename+'#'+anchor))
    return links


data={'version':'4.0','studyLinks':study_links(),'modules':modules,'mathematics':mathematics,'mathematicsPages':mathematics_pages,
      'routes':{
          'llmCore':llm_core,'llmSteps':llm_steps,'llmAdvanced':llm_advanced,
          'mlRecSteps':ml_rec_steps,'llmrecSteps':llmrec_steps,'agentSteps':agent_steps,'systemsSteps':systems_steps,
          'routeMeta':route_meta,
          'foundation':[f'A.{n:02d}' for n in range(1,9)]+[f'B.{n:02d}' for n in range(1,5)]
      },
      'guides':guides,'projects':projects}
target=ROOT/'assets/curriculum.js'
target.parent.mkdir(exist_ok=True)
source='// Generated by tools/build_catalog.py; edit plans and chapter-status.json.\n'+'globalThis.COURSE = '+json.dumps(data,ensure_ascii=False,indent=2)+';\n'
target.write_text(source)
revision=hashlib.sha256(source.encode('utf-8')).hexdigest()[:12]
lesson_revision=hashlib.sha256((ROOT/'assets/lesson.js').read_bytes()).hexdigest()[:12]
for page in ([] if options.metadata_only else ROOT.glob('*.html')):
    original=page.read_text()
    updated=re.sub(r'(src=[\"\']assets/curriculum\.js)(?:\?[^\"\']*)?([\"\'])',
                   lambda match: match[1]+'?v='+revision+match[2], original)
    updated=re.sub(r'(src=[\"\']assets/lesson\.js)(?:\?[^\"\']*)?([\"\'])',
                   lambda match: match[1]+'?v='+lesson_revision+match[2], updated)
    # Preserve unversioned references, but refresh every explicitly versioned
    # local asset when shared CSS or a chapter's own asset changes.
    def refresh_asset(match):
        asset = ROOT / match[2]
        if not asset.is_file():
            raise ValueError(f'Missing versioned asset: {match[2]}')
        return match[1] + match[2] + '?v=' + hashlib.sha256(asset.read_bytes()).hexdigest()[:12] + match[3]
    updated = re.sub(r'((?:src|href)=[\"\'])(assets/[a-zA-Z0-9_./-]+)\?v=[a-f0-9]+([\"\'])', refresh_asset, updated)
    if updated != original:
        page.write_text(updated)
print(f'{len(modules)} modules, {sum(len(m["chapters"]) for m in modules)} main units, '
      f'{len(all_entries)} total units, {sum(c["status"]=="ready" for c in all_entries)} published, '
      f'{len(mathematics_pages)} mathematics topics')
