# 笔墨 Bimo · AI 写作台

本地优先的中文 AI 小说写作工具。开源、零后端，作品、章节和模型配置全部保存在你自己电脑上，不上传任何服务器。

前端是纯静态的 HTML/CSS/JS，既可以当网页用，也可以用 Electron 套一层桌面壳（`desktop/`）跑成免安装桌面程序。

更详细的上手步骤、功能入口与常见问题见 **[使用说明.md](使用说明.md)**。

## 功能

- **书架 / 编辑器**：多书多章管理、自动保存、标注高亮、字数统计、导入导出（TXT / Markdown / Word）
- **工具箱**：书名、简介、大纲、细纲、角色、金手指、黄金开篇、正文生成、扩写、续写、改写、润色、拆书、审稿、消痕（去 AI 味）等一整套写作模板
- **工作流**：一句话灵感串起多步生成
- **降 AI 率**：粘贴正文做口语化改写
- **扫榜 / 百书熔炉**：按题材或卖点做多书对比参考
- **对话式创作**：`@` 关联设定与资料，随时提问
- **本机工具**：章节合并 / 拆分 / 区间导出等不消耗 Token 的纯本地功能
- **自测页**：`tests.html` 可跑纯逻辑自测，不联网不改数据

## 目录结构

```
.
├── index.html          # 网页版入口
├── app.css
├── favicon.svg
├── tests.html          # 纯逻辑自测页
├── js/                 # 前端源码（无构建步骤）
│   ├── boot.js         # 启动与事件绑定
│   ├── store.js        # 本地状态、IndexedDB 持久化
│   ├── llm.js          # 模型调用层（OpenAI 兼容）
│   ├── ui-core.js      # 设置 / 模型配置 / 通用弹窗
│   ├── ui-shelf.js     # 书架
│   ├── ui-editor.js    # 编辑器
│   ├── ui-tools.js     # 工具箱 / 工作流 / 降 AI / 扫榜
│   ├── templates.js    # 提示词模板
│   ├── onboarding.js   # 新手向导
│   ├── docx.js         # Word 导出
│   ├── update.js       # 版本更新检查
│   └── tests.js
├── desktop/            # Electron 桌面壳
│   ├── main.js         # 主进程：本地静态服务 + 保存对话框
│   ├── preload.js      # contextBridge，仅暴露保存文件
│   ├── package.json
│   └── icon.ico
└── release/            # 发行相关文件（免安装版未随仓库提供）
    ├── 使用说明.txt
    ├── 双击启动.bat
    └── latest.json     # 更新源 JSON 格式示例
```

> 注：打包好的免安装版（exe / dll 等）不进仓库，体积太大；需要时自行用 Electron 打包，或看 Releases。

## 快速开始

### 网页版

前端没有构建步骤，起个静态服务器就能用：

```bash
python -m http.server 8080
# 然后浏览器打开 http://127.0.0.1:8080
```

> 不要直接双击 `index.html` 用 `file://` 打开：浏览器会限制本地存储与跨域模型调用。

### 桌面版（开发 / 自行打包）

```bash
cd desktop
npm install --save-dev electron
npx electron .
```

`main.js` 在开发模式下以自身所在目录的上一级（即仓库根目录）为 web 根目录；打包时把前端文件放到 `resources/web` 即可。

## 模型配置（API Key 请自己填）

**本仓库不包含任何 API Key，所有 `apiKey` 字段默认都是空字符串 `""`。** 首次打开后点右上角 ⚙，填入你自己的配置即可，任何 OpenAI 兼容的 `/chat/completions` 服务都行：

| 项 | 说明 |
| --- | --- |
| 供应商 | 内置 DeepSeek / OpenAI / 通义千问 / 豆包 / 智谱 / Kimi / 硅基流动 / Ollama / 自定义等预设 |
| Base URL | 例如 `https://api.deepseek.com/v1` |
| API Key | 你自己的 Key，只存在本机（IndexedDB / localStorage），不会上传 |
| 模型名 | 例如 `deepseek-v4-flash`、`qwen-plus`、`gpt-4o-mini` |

多数官方端点不允许浏览器直连，网页版跨域失败时请改填本地反代地址；桌面版或本地网关不受此限制。

## 数据与隐私

- 作品、章节、标注、模型配置、对话全部存在本机浏览器存储（IndexedDB / localStorage）里
- 换电脑或重装前，在「设置 → 数据备份」导出备份 JSON
- 卸载直接删除文件夹即可

## 许可证

[MIT](LICENSE)
