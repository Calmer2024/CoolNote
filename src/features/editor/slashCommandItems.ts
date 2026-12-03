import type { Editor, ChainedCommands } from "@tiptap/core";

export type SlashItem = {
  id: string;
  section: "基础块" | "媒体与高级内容";
  name: string;
  copy: string;
  icon?: string;
  badge?: string;
  keywords?: string;
  pinyin?: string;
  run?: (editor: Editor, chain: ChainedCommands) => ChainedCommands;
};
const leaveList = (editor: Editor, chain: ChainedCommands) =>
  editor.isActive("taskList")
    ? chain.toggleTaskList()
    : editor.isActive("bulletList")
      ? chain.toggleBulletList()
      : editor.isActive("orderedList")
        ? chain.toggleOrderedList()
        : chain;
const setTextBlock = (
  editor: Editor,
  kind: "paragraph" | "heading" | "blockquote" | "codeBlock",
  chain: ChainedCommands,
  level?: 1 | 2 | 3 | 4 | 5,
) => {
  chain = leaveList(editor, chain);
  if (editor.isActive("blockquote") && kind !== "blockquote")
    chain = chain.toggleBlockquote();
  if (editor.isActive("codeBlock") && kind !== "codeBlock")
    chain = chain.toggleCodeBlock();
  if (kind === "paragraph") return editor.isActive('paragraph') ? chain : chain.setParagraph();
  else if (kind === "heading") return chain.setHeading({ level: level ?? 1 });
  else if (kind === "blockquote" && !editor.isActive("blockquote"))
    return chain.toggleBlockquote();
  else if (kind === "codeBlock" && !editor.isActive("codeBlock"))
    return chain.toggleCodeBlock();
  else return chain;
};
export const slashItems: SlashItem[] = [
  {
    id: "paragraph",
    section: "基础块",
    name: "正文",
    copy: "普通文本段落",
    icon: "file-text",
    keywords: "文本 paragraph",
    pinyin: "zhengwen zw",
    run: (e, chain) => setTextBlock(e, "paragraph", chain),
  },
  ...([1, 2, 3, 4, 5] as const).map((level) => ({
    id: `heading-${level}`,
    section: "基础块" as const,
    name: `${["一", "二", "三", "四", "五"][level - 1]}级标题`,
    copy: level < 3 ? "章节标题" : "层级标题",
    keywords: `标题 h${level}`,
    pinyin: `biaoti bt ${["yi", "er", "san", "si", "wu"][level - 1]}ji`,
    badge: `H${level}`,
    run: (e: Editor, chain: ChainedCommands) => setTextBlock(e, "heading", chain, level),
  })),
  {
    id: "bullet-list",
    section: "基础块",
    name: "无序列表",
    copy: "项目符号列表",
    icon: "list",
    keywords: "列表 bullet",
    pinyin: "wuxuliebiao wxlb",
    run: (e, chain) => e.isActive("bulletList") ? chain : chain.toggleBulletList(),
  },
  {
    id: "ordered-list",
    section: "基础块",
    name: "有序列表",
    copy: "数字编号列表",
    icon: "list-ordered",
    keywords: "列表 ordered",
    pinyin: "youxuliebiao yxlb",
    run: (e, chain) => e.isActive("orderedList") ? chain : chain.toggleOrderedList(),
  },
  {
    id: "task-list",
    section: "基础块",
    name: "任务列表",
    copy: "可勾选任务",
    icon: "check-square",
    keywords: "任务 todo checklist",
    pinyin: "renwuliebiao rwlb",
    run: (e, chain) => e.isActive("taskList") ? chain : chain.toggleTaskList(),
  },
  {
    id: "blockquote",
    section: "基础块",
    name: "注释",
    copy: "补充说明或摘录内容",
    icon: "quote",
    keywords: "quote",
    pinyin: "zhushi zs",
    run: (e, chain) => setTextBlock(e, "blockquote", chain),
  },
  { id: "resource-reference", section: "基础块", name: "引用", copy: "链接到笔记、小记或画廊", icon: "link", keywords: "笔记引用 reference note jotting gallery", pinyin: "yinyong yy bijiyinyong bjyy" },
  {
    id: "code-block",
    section: "基础块",
    name: "代码块",
    copy: "支持热门语言语法高亮",
    icon: "code",
    keywords: "代码 code js ts python java rust go",
    pinyin: "daimakuai dmk",
    run: (e, chain) => setTextBlock(e, "codeBlock", chain),
  },
  {
    id: "highlight-block",
    section: "基础块",
    name: "高亮块",
    copy: "带 Emoji 的醒目提示内容",
    icon: "message-square-warning",
    keywords: "高亮 callout highlight emoji",
    pinyin: "gaoliangkuai glk",
  },
  {
    id: "attachment",
    section: "媒体与高级内容",
    name: "图片或附件",
    copy: "多选图片自动生成并排画廊",
    icon: "paperclip",
    keywords: "图片 image file",
    pinyin: "tupian fujian tpfj",
  },
  {
    id: "web-resource",
    section: "媒体与高级内容",
    name: "网址卡片",
    copy: "主动添加带网站 Logo 和摘要的链接卡片",
    icon: "monitor",
    keywords: "网页 网站 website url card",
    pinyin: "wangzhikapian wzkp",
  },
  {
    id: "table",
    section: "媒体与高级内容",
    name: "表格",
    copy: "3 × 3 数据表格",
    icon: "table",
    keywords: "table 表",
    pinyin: "biaoge bg",
  },
  {
    id: "math",
    section: "媒体与高级内容",
    name: "数学公式",
    copy: "支持 $ 行内与 $$ 块公式",
    icon: "code",
    keywords: "公式 math latex",
    pinyin: "shuxuegongshi sxgs",
  },
  {
    id: "mermaid",
    section: "媒体与高级内容",
    name: "文本绘图",
    copy: "流程图、时序图与结构图",
    icon: "list-tree",
    keywords: "Mermaid 流程图 diagram 文本绘图",
    pinyin: "liuchengtu shixutu jiegoutu lct",
  },
];
