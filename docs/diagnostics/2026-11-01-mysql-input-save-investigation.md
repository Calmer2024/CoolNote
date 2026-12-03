# MySQL 长笔记输入与保存调查（2026-11-01）

本轮仅调查，未修改产品实现、数据库或笔记。工作区开始时已有未提交的编辑器优化与公式改动，本报告区分它们与原实现。

## 样本与方法

通过 SQLite mode=ro 读取本地 MySQL 笔记元数据；复用前次导出的 note.json，在 Vite 隔离页挂载真实 NoteEditor，通过本机 Edge headless 运行事务与校验测试。当前数据库 revision 1882，plain_text 36,709 字符，document_json 的 SQLite 字符长度 322,779；截图显示 22,083 字，计数口径及时间点不同，不能认为是同一个快照。当前结构为 44 张表、706 个单元格、51 个代码块、18 个 Mermaid、4 张图片、4 个行内公式。隔离页面 8,248 个 DOM 元素。

隔离页不包含完整 App、真实附件加载、桌面 WebView2 或数据库写入。以下计时为同步事务成本，不是键盘到屏幕的端到端延迟。

## 1. 已确认的输入瓶颈：代码块全文语法高亮

同一页面、同一文档、同一代码块连续插入八次，仅切换高亮插件：

| 高亮实现 | 同步事务时间 |
| --- | --- |
| 工作区现有增量高亮 | 3.6–6.8 ms |
| 恢复安装依赖中的原 CodeBlockLowlight 插件 | 29.7–39.1 ms |
| 移除原高亮插件 | 1.4–2.6 ms |

原插件在代码块编辑时重新遍历全文代码块，缺省语言会自动识别；注册 all 进一步扩大识别工作。这个 A/B 确认高亮显著放大输入成本。它不能单独解释所有普通文本输入或滚动卡顿。重现脚本见 .perf-investigation/investigate-current.mjs。

## 2. 排版成本与滚动的证据边界

现有屏外渲染优化下，本轮八次窗口切换为 18–50 ms，累计 RecalcStyle 48.41 ms、Layout 16.49 ms、Task 153.51 ms。前次调查的无屏外优化对照与结论见 2026-10-31-mysql-editor-performance.md。复杂全文 DOM 排版是已测得的开销，但本轮没有录制真实桌面滚动 trace，不能将窗口缩放指标当成滚动帧率或宣称滚动问题已修复。

## 3. 确认存在编辑与保存结构不一致

### 表格内 Mermaid

真实编辑器 schema 接受 tableCell > mermaid（validContent=true），但 createSnapshotSerializer 报“节点 tableCell 不能包含 mermaid”。前端 document.ts 与 Rust document.rs 的单元格白名单均不包含 mermaid。即存在可编辑、不可持久化的结构。

当前已保存 MySQL 的 Mermaid 全部在顶层，没有发现表格内 Mermaid。因此这是独立可复现缺陷，不能认定为截图弹窗的历史原因。前端序列化异常发生在 onChange 之前，也不等同于截图对应的 coordinator blocked 分支。

### 当前工作区的可编辑行内公式

使用真实 Rust validate_document 测试：原导出 MySQL 文档通过；将其中一个 inlineMath 改为当前 EditableInlineMath 所用 text 子节点后，失败为 InvalidDocument("node inlineMath cannot contain text")。

前端未提交改动已允许 inlineMath > text，后端 is_allowed_child 仍将 inlineMath 作为叶子节点。这是当前工作区新增公式形态的确定保存阻断，必须在发布这些改动前统一协议。不能倒推为之前截图的原因。诊断源码保留于 .perf-investigation/mysql_save_diagnostic.rs（执行时临时放入 examples，运行 cargo run --manifest-path src-tauri/Cargo.toml --example mysql_save_diagnostic --target-dir src-tauri/.target/test）。

## 4. 截图弹窗能说明什么

App.tsx flushBeforeLeaving 在 SaveCoordinator.flush 返回 blocked 时显示该通用文字。SaveCoordinator.catch 丢弃原始 cause，没有向调用方保留具体 code/message。

后端在文档校验和版本检查之后才写 recovery。因此文档校验失败、版本冲突不会产生恢复草稿。数据库/IO 错误通常被标记 recoverySafe，不能简单将该弹窗解释为“数据库太大/保存超时”。MySQL 当前有 1,881 个历史版本，Markdown 总字符约 4,323 万；这是存储增长证据，不是保存失败或输入卡顿的因果证据。当前 recovery 目录为空，不能证明历史草稿从未存在，也不能证明截图时的改动已落盘。

由于缺少截图当时的请求、错误 code/message 和未保存文档，历史失败原因尚无法唯一确定。当前保存文档可校验通过，也不能证明当时未保存文档有效。

## 处理优先级

1. 先统一前后端与 Tiptap 的结构契约，覆盖可编辑行内公式、表格/列表/引用内富块，防止输入正常但无法保存。
2. 保留保存失败的 code/message 和阶段，明确区分序列化、校验、版本冲突、恢复写入与数据库提交；诊断日志不记录正文。
3. 验证工作区现有增量高亮和屏外渲染改动，重点覆盖输入法、选区、表格、搜索、大纲定位与阅读锚点。
4. 在发布版 WebView2 录制普通段落、代码块、表格输入与连续滚动 trace，并单独测量完整保存链路。现有隔离数据不足以宣布桌面问题解决。
