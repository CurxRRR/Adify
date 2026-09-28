# mundus-cannon

一个面向建筑、机械、生物研究与设计的 Electron 桌面原型。工作台以模型和图形为中心，把关系研究、空间布局、几何深化与本机建模软件桥接放在同一个界面中。

## 直接安装

运行项目内的 Windows 安装程序：

```text
release\ModelingConsole-0.1.0-x64.exe
```

安装程序支持选择安装目录，并创建桌面与开始菜单快捷方式。

## 从源码启动

需要 Node.js 22.13 或更高版本。

```powershell
cd C:\Users\ignis\Desktop\archon\mundus-cannon\modeling-control-center
npm.cmd install
npm.cmd run electron:dev
```

生成新的 Windows 安装包：

```powershell
npm.cmd run electron:build
```

验证未打包与已打包版本：

```powershell
npm.cmd run electron:smoke
npm.cmd run electron:smoke:packaged
```

## 已实现的原型能力

- 点布局：可选择、拖动关系节点并查看连接。
- 面布局：可选择区域、平移、缩放并查看边界和尺寸。
- 体布局：基于 Three.js 的三维分支模型，支持旋转、缩放和部件选择。
- 对象树与属性联动，三种布局共享对象身份和选择状态。
- 研究、设计、几何深化三个阶段可自由切换并保留已有工作。
- 概念级、结构级、细节级几何深度，以及独立的显示精度控制。
- 建筑、机械、生物领域标签可多选。
- 左右面板与底部阶段区可折叠。
- AI 演示任务包含实际步骤、不定进度、取消、方案预览、应用和撤销。
- Electron 自定义标题栏、窗口控制和隔离的 Preload 白名单。

## 技术栈与选择原因

- Electron：复用 Web UI，同时提供 Windows 桌面窗口、本机桥接和后续软件适配能力。
- React + TypeScript：适合组织对象选择、阶段、几何深度和任务预览等联动状态。
- Three.js：提供真实三维相机、光照、选取、旋转和缩放，后续可替换为真实模型加载器。
- Tailwind CSS + Shadcn/Base UI：建立一致的 Material 风格间距、层级、按钮、滑块和侧面抽屉。
- Vite：Electron 渲染端构建快，产物可直接打包进应用。

## 模型资产库

模型列表按逻辑资产组织，而不是把每个文件当成独立模型。同一资产可附加多个 Rhino/Blender 源文件，并指定当前主文件；名称、领域、类型、标签、集合、来源和同步状态保存在 `models/catalog.json` 的版本化元数据中。旧目录会在首次读取时补充稳定模型 ID 并迁移到 `schemaVersion: 2`，现有模型文件仍保留原路径，不会被搬动。列表支持按名称、标签、集合和源文件搜索，也可按领域筛选。

## 本机软件桥接

### Blender 自动建模

使用 `npm.cmd run electron:dev` 启动桌面版，选择 Blender 对话并提交创建指令。每次提交都会启动独立 Blender 窗口，创建 `models/Blender-JOB-*.blend`，通过内置 MCP 工具逐步创建、检查和修改对象。已有 Blender 窗口不会被清空。此流程无需手动安装插件或点击启动 MCP；自动查找系统安装的 Blender，也支持环境变量 `BLENDER_EXE`。

空白文件创建后自动加入模型列表并显示在自由窗口中。也可以在模型列表底部点击“导入 3DM / Blender 模型”，选择外部 `.blend`；文件会先复制进 Adify 模型目录，再以受管 MCP 会话打开。当前对话会记住已载入的 Blender 文件，后续建模、骨骼和动画指令复用同一个文件与 Blender 窗口，不再创建空白工程；只有未载入模型的新对话才创建新文件。如果 Blender 窗口已关闭，下一条指令会重新打开同一文件继续编辑。

每次建模操作都会保存 `.blend` 和几何预览；主视窗与三个观察视角约每秒读取一次预览。预览显示网格、变换和基本颜色，不是 Blender 的最终渲染。可使用基本体、自定义网格、倒角、细分和布尔运算，也支持创建骨架、自动/包络骨骼绑定、物体与姿态骨骼关键帧、布料固定点/碰撞/自碰撞设置及最长 500 帧的布料缓存烘焙。动画和布料解算保存在 `.blend` 中并可在 Blender 时间轴播放；Adify 的轻量几何预览只显示当前帧，不替代 Blender 动画播放。任务停止或失败后保留已保存的模型，重新启动 Adify 后仍可从列表载入。

任务需要已有 AI 配置中的接口支持工具调用。浏览器版不支持自动启动 Blender。修改后台后需要完整关闭并重新启动桌面版。

验证：`node --test bridge/blender-agent.test.mjs`；`node scripts/test-blender-live.mjs` 会使用固定工具调用在本机 Blender 中创建测试模型，验证逐步预览和文件重新打开；`node scripts/test-blender-animation-live.mjs` 进一步验证骨架、自动权重、姿态关键帧和布料缓存烘焙；`node scripts/test-blender-existing-live.mjs` 验证载入已有角色后在原文件中继续绑定和设置动画。实时测试都不调用付费 AI 接口，测试文件保存在 `outputs/`，测试完成后关闭测试创建的 Blender 窗口。

Electron 主进程会检测以下本机端口：

- Rhino MCP：`127.0.0.1:1999`
- Blender MCP：`127.0.0.1:9876`
- AutoCAD、SolidWorks：当前显示为等待适配器。

Rhino 使用 RhinoMCP 逐步执行，Blender 使用独立任务的 MCP 连接（自动分配本地端口）。AutoCAD、SolidWorks 仍只生成方案，不执行建模。

环境变量：

```text
MODELING_BRIDGE_PORT=8765
RHINO_MCP_PORT=1999
BLENDER_MCP_PORT=9876
```

### 指令执行与故障恢复

- 每轮 AI 可提出最多 4 个独立操作，本地逐个执行。依赖新对象 ID 的修改留到下一轮；每轮执行前先检查调用 ID、参数格式和允许的工具。工具结果中的重复 JSON 只向 AI 发送一份。
- API 连接失败、限流和响应正文中断会有限重试，遵守服务端 `Retry-After`。网络重试发生在执行建模工具之前；工具已发送但结果未知时停止任务，保留现有模型。
- 缺少 API 配置会在启动建模软件前报错。停止操作贯穿软件启动、AI 请求和工具调用；任务结束记录 `finishedAt` 与 `durationMs`。
- 同一请求编号的重复提交复用原任务结果。界面按请求编号读取增量日志，进度读取不重叠；新模型首次出现时刷新目录，后续直接同步它的预览。

可在本地 `.env.local` 中覆盖以下默认值，无需修改现有模型配置：

```text
LLM_MAX_RETRIES=2
LLM_REQUEST_TIMEOUT_MS=180000
LLM_TOTAL_TIMEOUT_MS=240000
```

总超时限制一次 AI 决策请求及其网络重试，不是整个建模任务的时长。最大重试次数为 5，超时配置最大 600000 毫秒。修改后完整关闭并重新启动桌面版。

工具调用方式依据 [OpenAI 官方函数调用文档](https://developers.openai.com/api/docs/guides/function-calling#parallel-function-calling)。应用负责顺序执行本地操作。

离线回归：`node --test bridge/*.test.mjs electron/model-library.test.mjs scripts/job-result.test.mjs scripts/model-framing.test.mjs`。这些测试使用模拟 API、临时文件与本地测试连接，不调用付费 AI，也不改动实际模型。

`node scripts/check-agent-api.mjs --request` 会向当前配置的 AI 接口发送一次小型 A/B/C/D 工具调用测试，报告兼容性和响应时间；不连接建模软件、不执行实际工具。省略 `--request` 不发送请求。
