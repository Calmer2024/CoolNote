# MySQL 笔记性能调查

2026-10-31，仅调查，没有修改产品代码或用户笔记。

## 方法与限制

检查 8.93 秒录屏，确认反复最大化/还原窗口。通过 SQLite mode=ro 读取当前保存笔记，在隔离 Vite 页面挂载真实 NoteEditor，用本机 Edge headless、CDP Performance 指标对照。八次交替设置 1440×900 和 2164×1397，每次等待两个 requestAnimationFrame。

当前保存版本有 36,709 个 plain_text 字符、349,753 字节 JSON、523 个顶层块、89 个标题、44 张表格、51 个代码块、18 个 Mermaid 节点、4 张图片。页面约 8,254 个 DOM 元素，正文高约 59,404 CSS px。截图显示 22,068 字，与当前版本及计数口径有差异。

测试采用开发构建，不包含完整应用外围和实际附件，也未直接采集桌面 WebView2 trace。因此数值用于归因，不代表发布版端到端延迟。

## 结论一：窗口缩放主要受全文样式计算影响

| 对照 | 单次切换耗时 | 八次累计样式重算 | 累计 Layout | 累计主线程 Task |
| --- | --- | --- | --- | --- |
| 基线 | 50–94 ms | 246.75 ms | 12.58 ms | 430.59 ms |
| 代码块替换为段落 | 46–84 ms | 201.11 ms | 9.83 ms | 376.34 ms |
| 顶层块实验性 content-visibility:auto | 22–42 ms | 50.94 ms | 13.04 ms | 170.45 ms |
| 关闭 CSS transition | 46–124 ms | 245.80 ms | 7.25 ms | 400.78 ms |

后续基线复测单次约 33–92 ms，样式重算约 180–247 ms。屏外渲染跳过显著减少样式重算与主线程工作，支持完整复杂文档渲染为主因。不能把全部成本称为 Layout，也不能认定代码行号或动画是最大化卡顿的主因。

NoteEditor.tsx 用单个 Tiptap 编辑器完整挂载文档，没有顶层块屏外渲染跳过策略。app.css 中正文 padding、标题字号和侧栏宽度随 viewport 改变，窗口变化使复杂文档重新计算样式及布局。

phycatCode.ts 为每个代码块注册 ResizeObserver，变化后通过 codeLineMeasurements.ts 测量隐藏行探针并写行号高度，这是额外开销。但已有批量读写和尺寸缓存，不能描述为逐行交错强制布局。

motion.css 的 grid-template-columns 动画持续 280 ms，可能放大面板切换成本；OS 最大化不是同一场景，关闭动画未消除缩放延迟。固定根 viewport 宽度变量的试验没有稳定改善，不据此归因。

## 结论二：代码块输入触发全文语法高亮

同一笔记八次插入，普通段落同步事务约 1.3–5.2 ms，首个代码块约 72.4–83 ms。保留文档和节点视图，仅 editor.unregisterPlugin('lowlight') 后，代码块事务降至 1.9–7.8 ms，确认语法高亮是主要同步开销。

phycatCode.ts 使用 CodeBlockLowlight、createLowlight(all)、defaultLanguage:null。安装版本的 node_modules/@tiptap/extension-code-block-lowlight/src/lowlight-plugin.ts 在代码块选区内 docChanged 时调用 getDecorations，遍历全文所有代码块。未指定有效 language 的块还调用 highlightAuto，所有语言注册进一步扩大候选范围。

## 次要路径和未验证项

- NoteEditor.tsx 的窗口 resize、捕获 scroll、visualViewport、编辑器 ResizeObserver 可能直接调用 updateLayers，内部读取 coordsAtPos 和 getBoundingClientRect。聚焦状态下可能放大开销，尚未独立 A/B。
- readingPosition.ts 每次 scroll 查询顶层块、二分读取位置，并非逐个测量全文块。未证明其为主因。
- Mermaid 初始挂载会安排渲染，但源码并未每次 resize 重新生成所有图，不能直接归因为 Mermaid 重绘。
- 隔离页不依赖数据库写入也能复现前端成本，但没有据此排除实际应用的其他保存开销。
- 录屏中的阅读位置变化可能部分来自换行高度改变；跨 resize 保持锚点需要另行验证。

## 建议

1. 高亮只更新变化代码块；未指定语言采用纯文本或有限语言检测。
2. 长文档引入屏外渲染优化。content-visibility 仅是实验归因，投入使用前须验证选区、输入法、查找、大纲跳转、阅读锚点、表格和图表尺寸。
3. 浮层定位合并为每帧一次，无浮层时跳过几何读取；代码行号优先测量可见块。
4. 在发布版 WebView2 录制 trace，重复原录屏操作，验证帧时间与阅读锚点，并单独测试面板切换。

## 修复与复测

已实现基于 ProseMirror 不变节点身份的代码高亮缓存，保留已有代码块节点视图；修改一个块只计算该块的 tokens，其他块仅更新装饰位置。自动检测限制为九种常用语言与实例已注册语言的交集，显式指定但未注册的语言采用纯文本。新增两项回归测试覆盖局部修改、位置移动、语言变化、删除和自动检测候选范围，加入 test:editor。

正文顶层块启用 content-visibility:auto 与记忆高度，选中节点、含焦点节点及大纲高亮目标保持可见；浮层定位事件改用现有的每帧合并调度。

相同隔离环境复测：代码块编辑八次为 3.4–5.2 ms；窗口尺寸切换八次为 62、29、25、29、28、39、30、24 ms。累计样式重算 59.51 ms、主线程 Task 194.09 ms。与前述基线相比显著改善，仍不等同于桌面发布版端到端指标。

Edge headless 验证通过屏外标题 scrollIntoView 定位、文末插入、撤销内容恢复和 window.find；既有阅读位置与大纲单元测试通过。完整 npm run build 通过（任务 10 项、画廊 4 项、编辑相关 202 项），新增高亮测试 2 项单独通过，TypeScript 检查通过。未进行真实输入法人工验证或发布版桌面 WebView2 性能录制。
