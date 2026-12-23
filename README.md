# Learning Lab · 学习实验室

用中文学机器学习、推荐系统、大语言模型（LLM）和智能体（Agent）。从调一条直线的斜率开始，也可以直接拆开一个书店助手，看看它怎样选书、查库存、核对执行结果。

**[下载完整课程 ZIP](https://github.com/dechaosong/learning-lab/archive/refs/heads/main.zip)**　·　[选学习路线](#五条学习路线)　·　[查术语](#术语速查)　·　[跑本地实验](#本地实验)

解压后用浏览器打开根目录的 **`index.html`**，保留旁边的 `assets/` 文件夹。网页课程可以离线使用，无需安装 Python、配置 API 密钥或准备显卡。直接在 GitHub 点击下文的 HTML 链接会看到源码。

![学习实验室首页，可以拖动斜率观察五个样本的均方误差，也可以选择学习路线](docs/images/learning-lab-home.png)

## 第一次打开

- **想动手调一个模型**，在首页拖动斜率，试着让五个样本的均方误差变小。橙色虚线越短，那个点的预测就越接近真实值。点“带入 A.01”，再试着调整截距。
- **想知道从哪学起**，在首页选择目标，勾选已有基础。也可以做 [8 道先修自测](learning-guide.html#selftest)，看看需要补哪些代数、概率、矩阵或 Python 知识。
- **想弄清 AI 工具怎么配合**，打开 [术语速查里的书店助手](ai-glossary.html#bookshop)，切换界面，再关掉库存工具。观察哪一步改变了助手能给出的答案。
- **想先试一道题**，打开 [书店实验](bookstore.html#sample)。100 次展示有 10 次点击，为什么训练样本里的点击率却能达到 50%？

<details>
<summary>核对书店实验 · 改变抽样比例，点击率会怎样变？</summary>

保留全部 10 条点击记录，只改变 90 条未点击记录的抽样比例。先猜结果，再在页面的“未点击如何抽样”菜单中切换选项。

| 未点击记录保留比例 | 保留的点击 / 未点击 | 样本点击率 | 按抽样概率还原后 |
| --- | --- | --- | --- |
| 1/9 | 10 / 10 | 50% | 10% |
| 1/3 | 10 / 30 | 25% | 10% |

第一行里，每条保留的未点击记录代表原来的 9 条。把它们还原，点击率就是 `10 ÷ (10 + 10 × 9) = 10%`。同一批展示，改变抽样方式就能改变样本里的比例。接着试试让两类未点击记录采用不同的抽样概率。

</details>

## 五条学习路线

全站 **161 个单元**，包括 4 节导学、9 篇主课的 140 个单元、14 个数学专题和 3 个综合项目。不同路线会复用同一章。沿路线进入后，页底的“下一章”会按所选路线继续。

中途离开时，首页会记住上次读到的小节。在章末点“标记本章已阅读”，下次打开首页就能直接进入路线的下一步。遇到分两次学习的 H.06，评估基础和评估扩展可以分别标记。进度保存在当前浏览器，关闭本地存储后无法跨页恢复。

| 我想学什么 | 可以从这里开始 | 亲手验证 |
| --- | --- | --- |
| [机器学习与推荐](index.html#mlStart) | [A.01 线性回归](linear-regression.html) | 改变斜率看误差，再用读者的历史行为给候选书排序。 |
| [LLM 入门](index.html#llmStart) | [D.01 从文字任务认识语言模型](llm-introduction.html) | 计算下一个词元的概率，改变采样参数，记录一句话如何生成。 |
| [大语言模型与推荐（LLM4Rec）](index.html#llmrecStart) | 已熟悉推荐和文本生成时，直接看 [F.01 方法地图](llm-recommendation-map.html) | 对相同候选分别尝试用简介找书、重新排序和生成书号。 |
| [Agent 工程](index.html#agentStart) | 已了解文本生成时，直接看 [G.01 单次报价](llm-application.html) | 追踪工具请求与回执，判断网络超时后书是否已经预留。 |
| [LLM 系统架构](index.html#systemsStart) | [I.01 跟踪一次请求](llm-architecture-overview.html) | 计算一段对话占用的缓存，比较生成首个词元和整段回答分别要等多久。 |

遇到数学问题可以随时查 [向量与点积](vectors-geometry.html)、[张量形状](matrix-shapes.html)、[条件概率](probability-bayes.html)或[交叉熵](entropy-cross-entropy-kl.html)，再回到原来的实验。

### Agent 工程专题

G 篇有 21 个编号章节和一篇 ReAct 论文精读。下列实验都能离线打开，课程参考了李博杰《深入理解 AI Agent：设计原理与工程实践》v2.0，各章注明具体出处。

| 想解决的问题 | 动手实验 |
| --- | --- |
| 固定流程、模型决策与多角色协作怎么选？ | [G.04 七种编排](agent-workflows.html#orchestration-lab) · [G.09 同一份证据的协作对照](multi-agent-collaboration.html#evidence-comparison) |
| 一条越权请求会在哪一步被拦下？ | [G.07 人工确认](agent-recovery.html#human-handoff) · [G.13 分层护栏](agent-tool-boundaries.html#guardrails) · [G.15 工具来源](mcp-agent-protocols.html#tool-origin) |
| 什么时候需要检索、记忆或换模型？ | [G.02 主动补查](rag.html#agentic-rag) · [G.05 跨会话记忆](context-state-memory.html#cross-session-memory) · [G.10 选型](model-adapters.html#selection) · [G.18 状态与缓存](context-engineering-protocols.html#status-bar) |
| 如何处理超时、取消和回执丢失？ | [G.11 有限纠正](agent-harness.html#correction) · [G.19 异步事件重放](async-agent-events.html#lab) |
| 改完程序或策略，怎么验收？ | [G.14 轨迹前缀](agent-trace-evaluation.html#prefix-regression) · [G.20 Coding Agent](coding-agent.html#lab) · [G.21 版本与回滚](agent-improvement.html#versions) |
| 如何利用失败记录继续改进？ | [P.03 推荐助手第二阶段](recommender-assistant-project.html#assistant-improvement) · [E.17 多轮强化学习选修实验](generative-rlvr.html#agentic-rl) |

## 术语速查

[0.04 大模型与 AI 工具术语速查](ai-glossary.html) 收录 **13 类、132 个词条**。在首页或章节里按 `⌘ K` / `Ctrl K`，或点放大镜，可以搜章节编号、中文名、英文名和缩写。读课时，搜索结果会在新标签页打开，当前实验可以接着做。

- 搜 `Skill`，看技能、工具、插件和 MCP 在一次报价中分别做什么。
- 搜“推理”，对照运行模型的 Inference 和根据条件推导结论的 Reasoning。
- 搜 `TUI`，看命令行、文本界面、图形界面、终端和 Shell 的关系。

每条都有例子、易混点、相关词和延伸阅读。也可以集中看 [8 组概念对照](ai-glossary.html#compare)，再做 [4 道自测题](ai-glossary.html#practice)。点星号收藏后，从分类菜单选“我的收藏”即可复习。

<details>
<summary>预览词条 · Skill 和 Tool 有什么区别？</summary>

![Skill 词条展示了书店报价步骤、与工具的区别，以及通往上下文工程章节的链接](docs/images/glossary-skill.png)

</details>

## 从一个问题走进实验

[书店里的 6 个实验](bookstore.html)可以单独操作。从[两位读者共用一本书的向量](bookstore.html#update)，到[预留成功但回执丢失](bookstore.html#answer)，每一节都有接着学的入口。[26 篇论文选读](papers.html)按问题组织，附原文链接和对照练习。

| 先猜一猜 | 到页面上试一试 |
| --- | --- |
| 同样从“看”开始，为什么下一词会从“狗”变成“猫”？ | [保持手动值 u = 0.5，把 Top-k 从 0 改成 2，观察选择概率和手动预览](generation-sampling.html#sampling-lab) |
| 报价里的字段都符合要求，为什么仍然答错了？ | [检查默认报价，再把候选生成规则从 A 切换到 B，对比数量和总价](llm-application.html#laLab) |
| 对话越长，缓存会增加多少？ | [改变序列长度，计算键值缓存占用](kv-cache.html#capacity) |
| 向量量化召回为什么会漏掉精确打分第一名？ | [把粗选预算从 4 改到 6](ann-vq-retrieval.html#vq-merge) |
| 生成式推荐预测的是动作、物品还是列表？ | [算一条被贪心搜索丢掉的书号路径](llm-recommendation-map.html#gr) |
| OneRec 的线上对照用了缓存吗？ | [对读两份技术报告的主表与附录](end-to-end-generative-rec.html#online-evidence) |
| 扩大推荐模型增加了多少计算？ | [从特征张量算到 RankMixer 的前馈层](industrial-rec-scaling.html#scaling-up) |
| 换一套评测条件，模型排名会变吗？ | [枚举六本书的候选组合](recommendation-benchmark.html) |
| JEPA 预测的是什么？ | [改变小车的编码，观察零损失和表示坍塌](jepa.html) |

## 三个综合项目

| 项目 | 要完成的任务 | 本地代码与复现说明 |
| --- | --- | --- |
| [P.01 小型推荐系统](small-recommender-project.html) | 用同一批音频和请求比较热门推荐、协同过滤、向量召回与重排，找出哪一步改变了榜单。 | [用 Node.js 训练、中断和恢复](labs/capstone_recommendation/README.md) |
| [P.02 一个语言模型怎样学习](tiny-language-model-project.html) | 从分词和标签位置开始，训练小模型，在固定题目上对照微调前后的结果。 | [训练小型 Transformer](labs/transformer/README.md) · [打包与验证](labs/language_model_project/README.md) |
| [P.03 能行动的推荐助手](recommender-assistant-project.html) | 让助手查询目录、根据结果调整行动，再用独立规则检查 12 个任务的结果和成本。 | [回放已有记录或运行本地模型](labs/capstone_assistant/README.md) |

## 本地实验

只看课程和操作网页时，打开 HTML 即可。学习进度和术语收藏保存在当前浏览器，换浏览器、文件位置或站点地址后可能无法沿用。想固定访问地址，可以在仓库根目录运行下面的命令，然后访问 [本机首页](http://127.0.0.1:8765/)。按 `Ctrl+C` 停止服务。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

### 只用 Python 标准库查两本书的价格

在仓库根目录使用 Python 3.9 或更高版本运行。实验用本地只读函数模拟书店服务，不调用外部模型。输出目录需要是新目录，重跑时换一个名字。

```sh
python3 labs/agent_foundations/run.py --unit g03 --output lab-runs/g03-first
```

打开 `lab-runs/g03-first/report.json`，先看 `received_order`。B 的报价先返回，但按请求编号配对后，A 含运费 38 元，B 含运费 33 元。可以从 [G.03 工具调用](tool-calling.html#walkthrough) 追踪一次往返，或继续做 [G.01–G.09 的本地实验](labs/agent_foundations/README.md)。

<details>
<summary>用 PyTorch 在 CPU 上验证一次梯度更新</summary>

以下示例适用于 macOS 和 Linux，参考环境为 Python 3.12。Windows 命令和环境排查见 [0.03 实验环境](environment-setup.html#environment)。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-labs.txt
.venv/bin/python labs/environment/check.py
```

默认样例用三个数据点拟合 `y = 2x`。初始权重为 0，学习率为 0.1，更新后权重约为 0.9333，损失从 9.3333 降到 2.6548。对照输出中的 `gradient` 和 `analytic_gradient`，检查自动微分与手算结果是否一致。

想接着训练模型，参见 [Transformer 实验](labs/transformer/README.md)。部分进阶实验需要额外依赖或预先下载模型，具体见[各实验说明](labs/)。

</details>

## 仓库导航

| 位置 | 内容 |
| --- | --- |
| [index.html](index.html) · [assets/](assets/) | 课程首页、离线交互、图解和[术语词库](assets/ai-terms.js) |
| [labs/](labs/) | 可运行的实验、数据说明、评测和复现步骤 |
| [结构化课程大纲](docs/curriculum-v2/outline.json) · [开放状态](chapter-status.json) | 课程编号、先修关系、章节设计与页面入口 |
| [tests/](tests/) · [tools/](tools/) | 单元测试、目录生成、链接与浏览器检查 |
| [实现约定](IMPLEMENTATION.md) · [更新记录](PROGRESS.md) | 如何维护课程、扩充词库，以及各次验证覆盖的范围 |
