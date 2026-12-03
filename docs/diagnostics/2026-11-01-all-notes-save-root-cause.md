# 全量笔记保存根因核查（2026-11-01）

## 结论

当前 54 篇未删除笔记中，已保存原始文档全部通过真实 Rust 校验和临时数据库 SaveService 保存。经过当前真实 NoteEditor 打开、公式自动初始化、createSnapshotSerializer 序列化后，3 篇被后端拒绝：

- 找到自己的节奏
- MySQL
- AgentEval

三者错误完全一致：`invalid document: node inlineMath cannot contain text`。其余 51 篇经过相同编辑器转换和隔离持久化均成功。这里的“全部”指当前数据库 `deleted_at IS NULL` 的 54 篇，未测试回收站内容、尚未落盘的实时草稿及任意未来新编辑结构。

## 精确故障链

1. 旧保存文档的 inlineMath 只有 attrs.latex，没有 content。
2. 当前 inlineMathNode.ts 的 EditableInlineMath 将 schema 改为 `content: text*`。
3. 插件 view 在微任务中派发 init 事务；appendTransaction 将旧公式自动转换为 `$源码$` 文本子节点。这一步无需用户主动修改公式。
4. 前端 document.ts 的白名单已允许 inlineMath > text，快照序列化成功。
5. Rust domain/document.rs 的 is_allowed_child 仍把 inlineMath 归入不允许子节点的叶子类型，validate_nested_content 拒绝。
6. SaveService 在 validate_document 后才创建 recovery 草稿，因此这类失败不会写入 recovery，也不会提交数据库。
7. SaveCoordinator 捕获错误后保留 pending 草稿并返回 blocked，App.flushBeforeLeaving 使用统一错误文字阻止导航。原始错误 cause 没有保留给界面。

故障与笔记大小无关。任意笔记新加入这种可编辑行内公式后都能触发；不含公式的其他文档不能据此被判定为保存失败。

## 验证

- 原始文档：54/54 校验与隔离保存成功，0 个内容非法。
- 打开后序列化：54/54 前端序列化成功。
- 打开后的后端校验：3 个非法，51 个合法；51 个合法文档均隔离保存成功。
- 第一轮原始文档隔离保存耗时约 5–91 ms，不代表真实原库端到端性能。
- 使用真实 SaveService、RecoveryStore、Database；所有写入在 tempfile 临时目录。原始笔记库仅以 SQLite READ_ONLY 打开。
- 最初诊断工具使用了占位 library ID，导致测试配置失败；更正为真实有效 UUID 后重新完成上述全量测试，该工具配置失败不属于产品故障。

复现资源（含私人笔记数据，仅留本地，不应提交）：

- `.perf-investigation/all-notes.json`：只读导出的全部活动笔记
- `.perf-investigation/all-roundtrip.mjs`：逐篇注入真实编辑器并导出快照
- `.perf-investigation/roundtrip-validation.txt`：逐篇后端验证结果
- `.perf-investigation/all_notes_save_diagnostic.rs`：临时 Rust harness，放入 src-tauri/examples 后使用 cargo run --manifest-path src-tauri/Cargo.toml --example all_notes_save_diagnostic --target-dir src-tauri/.target/test；加 `-- --roundtrip` 检查打开后结构，不加则检查原始文档。运行完移回诊断目录。

## 其他保存问题的边界

前次确认的 tableCell > mermaid 结构冲突仍存在，但这 54 篇当前保存样本没有该形态，不是上述三篇失败的原因。版本冲突、恢复目录权限和真实数据库写入异常可能导致其他失败，本轮隔离测试没有复现这些故障，不能将它们当成当前根因。

运行中的 coolnote.exe 时间戳为 2026-10-31 23:32:46，版本 1.0.27；两个进程分别是桌面和 --mcp。没有修改或重启它们。原生只读窗口截图未可靠捕获 CoolNote 内容，不将其作为保存状态证据。

## 修复范围建议

优先统一行内公式的前后端持久化结构，并覆盖“旧公式文档打开→自动初始化→快照→Rust 校验→保存→重开”的跨层回归。再保留保存错误 code/message，以区分内容校验、冲突与存储问题。本轮仅定位，未修改产品代码或用户笔记。

## 修复完成（2026-11-01）

后端 inlineMath 现在只允许 text 子节点，继续兼容没有 content 的旧公式。没有放宽任意嵌套，也不对用户 LaTeX 语法作保存拦截。SaveCoordinator 保留原始错误对象和 message，导航保存失败时显示具体原因并保留草稿，重试成功后清除错误。

新增回归覆盖真实 SaveService 写入、读取、旧公式、可编辑公式、语法错误公式、相同内容重复保存不增版本、拒绝非法子节点；前端覆盖旧公式初始化、保存重开内容稳定、修改/撤销/重做，以及失败保留草稿后重试。

修复前新增 Rust 测试因 inlineMath cannot contain text 失败，修复后 Rust 55 项测试通过。使用同一批编辑器转换后的真实笔记快照复测，54/54 校验与隔离保存成功，结果见 .perf-investigation/roundtrip-after-fix.txt。原始数据库和当前桌面进程均未修改；运行中的安装版需要更新为包含此修复的桌面构建才能生效。

完整 npm run build 通过：任务 10 项、画廊 4 项、编辑器及相关功能 206 项，TypeScript 与 Vite 生产构建通过。git diff --check 通过。
