# 开发与构建

[返回 Adify](../README.md) · [完整使用手册](../GUIDE.md)

## 构建目标

桌面版、网页与离线文件共用建模对话栏、自由视角与四视图、组件式修改器。网页版使用本地参数指令，支持预览、确认、保存快照和切换画布；连接 GPT 及操作本机建模软件请用桌面版。[工作台使用说明](../GUIDE.md#工业模型工作台)

- `npm run product:web` 生成静态网页版到 `dist-product/adify/`，可独立托管在 HTTPS 子目录。网页版直接进入素体编辑器，不依赖本地桥接或云端 API；自动保存在当前浏览器，跨设备前请导出工程。下载入口对应同目录的 `Adify-Windows-x64.exe`。
- `npm run product:offline` 另生成 `dist-product/portable/Adify.html` 与 `R9-Adify.html`，两个入口默认分别展示 M4 和 R9，都包含完整双案例、字幕与影片。
- `npm run pattern:trials` 生成独立模式测试台、九类 20 条输入的 60 份可编辑工程、索引和验证明细，位于 `outputs/patterns/lab/`。正式案例库仍只有 M4 与 R9。
- `npm run product:win` 在 Windows 上构建两个版本，把安装包和静态资源合并到同一目录。桌面包仅包含运行所需的依赖。
- 桌面设置中的「定位配置文件」可找到当前应用实际读取的配置。只填写与密钥匹配的 `LLM_BASE_URL` 和 `LLM_API_KEY`。默认使用 `LLM_MODEL_GENERAL=gpt-6.3-astra`、`LLM_API_PROTOCOL=responses`，建模、文字、图片与视频帧理解共用 Astra，不启用独立生图模型。点击「测试并启用 GPT-6.3 Astra」会发送一次不含工程的工具测试，核对模型名和调用参数。401 表示身份验证未通过，不能据此判断模型权限。

## 启动桌面应用

使用 Node.js 22.13 或更高版本，推荐 Node.js 24。所有命令均在仓库根目录运行，克隆后无需初始化子模块。

~~~sh
npm ci
npm run electron:dev
~~~

Windows PowerShell 若限制脚本执行，请使用 `npm.cmd`。首次安装和启动需要联网下载 Electron、依赖和手势识别资源。未配置 AI 时也可以使用画布和管理模型。

## 按需选择建模工具

| 工具 | 适用场景 | 准备和验证 |
| --- | --- | --- |
| Blender | 场景概览、对象编辑、材质与动画 | 安装 Blender 后运行 `npm run blender:check`。Adify 自带桥接脚本，每个工程单独连接。 |
| RhinoMCP | 读取和编辑 Rhino 文档，保存 3DM 文件 | 安装 Rhino、uv 和 .NET 8 SDK 后运行 `npm run rhino:setup` 与 `npm run rhino:build`。按[插件安装说明](../rhinomcp/README.zh-CN.md)注册插件，在 Rhino 中运行 `mcpstart`。 |
| USD BRep | 精确实体、圆角、布尔运算与 USD 导出 | 安装 uv 后运行 `npm run brep:setup` 和 `npm run brep:check`。内核按指定版本安装到本地 Python 环境。 |

运行 `npm run integrations:check` 可检查 Blender 和 Rhino 程序路径、列出两端的工具数量，并探测 BRep 内核。可选组件未安装时会提示准备方式。需要三项都就绪时运行 `npm run integrations:check -- --strict`。此检查不打开用户模型，不调用 AI。Rhino 插件是否已在文档中加载，需按[实机测试步骤](../GUIDE.md#构建和验证)另行验证。

## 配置与数据

- 从源码运行桌面版并启用 GPT 时，在根目录将 `.env.example` 复制为 `.env.local`，填写服务地址、密钥和模型名称。发送前确认所选文字、图片或视频帧允许交给该服务。
- 源码运行时，模型在 `models/`，测试结果在 `outputs/`。桌面会话使用系统应用数据目录下的 `Adify Workspace`。请用副本测试重要工程。
- [桌面应用手册](../GUIDE.md)包括模型导入、画布操作、平台配置和打包流程。[手势控制](../GESTURES.md)介绍摄像头和模型预览。AutoCAD 和 SolidWorks 尚无可执行的建模适配器，已暂时从平台选择与推荐中移除。

## 开发与验证

~~~sh
npm test
npm run lint
npx tsc --noEmit
npm run electron:renderer
npm run studio:check
npm run electron:smoke
npm run interface:check
~~~

`npm run canvas:check` 使用离线模型响应和模拟几何数据，验证画布任务、五个视角和重新加载。真实 BRep 内核请单独运行 `npm run brep:check`。部分带 live 的脚本会启动本机软件或调用外部服务，请先阅读手册。

## 第三方组件

组件来源、保留的许可文本以及发布前的核对项见[第三方组件说明](../THIRD_PARTY.md)。
