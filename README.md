# 纸阅 PaperRead

一个安静的 Windows PDF 阅读器。打开文档，快速搜索，跳到命中的位置，侧栏给出目录、缩写、图表与术语。

**全程离线，不接任何模型。** 所有「理解」都来自确定性算法：字号聚类出章节、ICU 分词统计术语、模式匹配抽缩写与图表标题、词权重挑要点句。

<p align="center">
  <img src="docs/reader-search.png" width="49%" alt="搜索与命中高亮" />
  <img src="docs/concepts.png" width="49%" alt="概念面板：缩写对照" />
</p>

## 特性

**阅读**

- 连续滚动，页面虚拟化（只保留附近几页位图，上千页也不卡）
- 适宽 / 整页 / Ctrl+滚轮缩放（以指针为锚点，横纵都不跑位），Shift+滚轮横向平移
- 记住阅读进度、窗口位置与大小、侧栏收起状态
- 纸张感配色，另有一套暗色夜读

**搜索**

- 文档内全文搜索，命中高亮、结果列表、上下跳转（Enter / Shift+Enter）
- 结果列表带上下文片段，点一下直达那一页并滚到词上

**侧栏**

- **目录**：多层树，逐级折叠，一键展开/折叠全部。优先用 PDF 自带书签，没有就用字号聚类反推标题层级
- **概念**：缩写对照、图表索引、关键术语、定义句
- **提要**：按章节切分，挑出每节的关键句
- **书签**：给当前页存书签，标签取最近的标题

**系统集成**

- 可设为默认 `.pdf` 打开方式（受限环境下会生成 `.reg` 供双击导入）
- 启动时接收系统传来的文件路径，双击 PDF 直接打开

## 安装

从 [Releases](https://github.com/Brot588/paperread/releases) 下载：

| 方式 | 适用 | 说明 |
|---|---|---|
| `纸阅_x.y.z_x64_zh-CN.msi` | 常规安装 | 中文向导，装到 `C:\Program Files\纸阅`，需要管理员权限 |
| `PaperRead_x.y.z_portable.zip` | 免安装 | 解压到有写权限的目录，双击 `PaperRead.exe` |

需要 Windows 10/11 与系统自带的 WebView2 运行时（一般已内置）。

## 快捷键

| 快捷键 | 作用 |
|---|---|
| `Ctrl+O` | 打开 PDF |
| `Ctrl+F` | 文档内搜索 |
| `Enter` / `Shift+Enter` | 下一个 / 上一个命中 |
| `Ctrl+B` | 收起 / 展开侧栏 |
| `Ctrl+滚轮` | 缩放 |
| `Shift+滚轮` | 横向平移 |
| `Ctrl+0` | 适宽 |

## 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 外壳 | [Tauri 2](https://tauri.app) | 无边框窗口 + 自定义标题栏，安装包 3 MB 出头 |
| 渲染 | [pdf.js](https://mozilla.github.io/pdf.js/) 5 | 页面 canvas、文本层、字符坐标 |
| 前端 | Vite + TypeScript（无框架） | 界面手写 CSS，便于控制纸感 |
| 后端 | Rust | 读文件、读写状态、窗口几何、注册表关联 |

## 开发

```bash
npm install
npm run tauri dev
```

只在浏览器里调界面（用 `public/sample.pdf` 当示例文档）：

```bash
npm run dev   # http://localhost:1420
```

## 构建

```bash
npm run tauri build        # 输出 MSI：src-tauri/target/release/bundle/msi/
```

图标与示例文档可以重新生成：

```bash
python scripts/make_icon.py         # src-tauri/icon-src.png
python scripts/make_sample_pdf.py   # public/sample.pdf
npm run tauri icon src-tauri/icon-src.png
```

`src/styles/textlayer.css` 是从 pdf.js 里抽出来的文本层样式，升级 pdf.js 后可重新生成：

```bash
python scripts/extract_textlayer_css.py
```

## 目录结构

```
src/
  lib/
    text.ts      # 归一化、拼页、断句、ICU 分词
    doc.ts       # pdf.js 文档封装、逐页文本抽取、大纲解析
    analyze.ts   # 标题层级、缩写、图表、术语、定义句
    search.ts    # 跨页检索与排序
    store.ts     # 最近打开 / 进度 / 书签 / 侧栏状态
    bridge.ts    # Tauri 命令与浏览器兜底
  ui/
    viewer.ts    # 页面虚拟化、文本层、命中高亮框
    app.ts       # 外壳、事件、侧栏、搜索面板
  styles/
    app.css
    textlayer.css
src-tauri/
  src/lib.rs     # 读 PDF、状态、窗口几何、文件关联
  tauri.conf.json
scripts/         # 资源同步与生成脚本
```

## 概念面板是怎么算的

不接模型，全部是可解释的规则：

| 区块 | 来源 | 过滤 |
|---|---|---|
| 缩写对照 | 正文里的 `中文（ABC）`、`ABC（中文）`、`ABC 全称为 …` | 英文侧必须是标识符形状；中文侧 ≤10 字、不含数字与动词；同一缩写保留最短中文名 |
| 图表索引 | 以 `表/图/Table/Figure + 编号` 开头的行 | 丢弃正文里顺带提到表格的句子（带句号、以「介绍了/列出了」开头等） |
| 关键术语 | ICU 分词后的词频 × IDF | 去单位、去全小写短变量、去「寄存器/数据/模式」这类通用词，缩写加权 |
| 定义句 | 「X 是指 / 定义为 / refers to …」 | 概念须是短名词短语，数字占比设上限，不足 2 条时整块隐藏 |

在《ESP32-S3 技术参考手册》（1438 页）上的效果：缩写表能给出 `SDHOST / XTWDT / FFT / RXI / TXI / BIU`，图表索引 240 条，打开耗时约 0.6 秒、全文索引加分析约 3 秒。

## 已知限制

- **扫描件不支持**：没有文字层的 PDF（扫描件、图纸）搜不到也抽不出内容，会明确提示
- **部分中文 PDF 会乱码**：缺 ToUnicode 表的老 PDF，pdf.js 取不到正确字符
- 只处理 PDF
- 装饰性大字可能被误判成标题
- 仅 Windows

## 许可证

[MIT](LICENSE)
