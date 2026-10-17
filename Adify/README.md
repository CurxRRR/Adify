# Adify

摄像头手势窗口：从工作台“手势控制”开启，可旋转、缩放模型预览。[使用与安装说明](GESTURES.md)。

sarva-bhava 工作区中的本地 AI 建模桌面应用。使用 Electron、React、TypeScript 和 Three.js，通过本机桥接驱动 Rhino 与 Blender，管理模型资产并同步几何预览。桌面渲染端使用 Vite；浏览器入口使用 Vinext。

## 当前能力与边界

- Rhino：通过 Python MCP 服务和 C# 插件执行建模工具、保存 `.3dm`、同步几何预览。
- Blender：通过 Adify 自带 Python 运行时执行建模、骨骼、关键帧和布料工具，保存 `.blend`，复用已有工程会话。
- 模型库：导入、预览、继续编辑、删除，按逻辑资产组织多个源文件及元数据。
- AI 任务：工具参数检查、顺序执行、取消、网络重试、增量日志与重复提交去重。
- AutoCAD / SolidWorks：仅生成方案，尚无实际建模适配器。
- Bongo 时间轴控制、独立 CadQuery/OpenCascade 参数化内核尚未实现。

macOS 和 Windows 使用各自的软件发现、Rhino 启动参数和 Python 虚拟环境路径。Linux 不是已验证的桌面目标。

## 从源码启动（macOS / Windows）

需要 Node.js **22.13 或更高版本**。在 `sarva-bhava/Adify` 中运行：

```sh
npm ci
npm run electron:dev
```

Windows PowerShell 如限制执行 `npm.ps1`，使用 `npm.cmd` 执行相同命令。新克隆的仓库不含 `node_modules`、安装包、Python 虚拟环境或本地模型库，需要先安装依赖。

在 **sarva-bhava 根目录**将 `.env.example` 复制为 `.env.local`，填写 AI 配置。系统环境变量优先于配置文件。程序只在主进程/桥接端读取密钥；修改配置后完整退出并重新启动桌面应用。

```sh
# 在 sarva-bhava 根目录执行；已有配置时不要覆盖
cp -n .env.example .env.local
```

首次启动时 Electron 会按当前系统下载运行时，需要联网。

未配置 AI 时仍可打开工作台和管理模型；提交 AI 建模任务需要有效配置。示例模型位于 `models-examples/`，可通过界面的“导入 3DM / Blender 模型”加入本地模型库。

## macOS 软件准备

### Blender

将 Blender 安装到 `/Applications` 或 `~/Applications`。应用支持发现 `Blender.app`、带版本号的 `.app` 和 `Blender*/Blender.app`，也会查找 `PATH` 中的 `blender`。

自定义位置可在 `.env.local` 指定 `.app` 路径或内部可执行文件：

```dotenv
BLENDER_EXE="/Applications/Blender.app"
# 或 BLENDER_EXE="/Applications/Blender.app/Contents/MacOS/blender"
```

Adify 的建模流程无需安装 `blender-mcp-main` 或手动启动 Blender MCP。它直接启动 Blender 的可执行文件，为每个受管工程分配本地端口，并写入预览。Mac 使用系统窗口管理，不执行 Windows 的 PowerShell 窗口平铺。

### Rhino 8 或更新版本

1. 安装 Rhino 并完成许可激活，安装 [uv](https://docs.astral.sh/uv/getting-started/installation/) 和 [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)。
2. 在 `sarva-bhava/rhinomcp/server` 运行 `uv sync --frozen --extra validation`。
3. 关闭 Rhino，在 `sarva-bhava/rhinomcp/plugin` 运行 `bash install.sh`。脚本编译并复制完整插件和依赖到用户插件目录。
4. 首次安装按脚本提示在 Rhino 中注册 `.rhp` 插件，打开一个文档并运行 `mcpstart`。更新插件后需重启 Rhino。

使用 Homebrew 的开发机可运行 `brew install uv dotnet@8` 安装开发工具。需要运行 Python 测试时，在服务目录使用 `uv sync --frozen --extra dev`，再运行 `.venv/bin/python -m pytest tests -q`。

自动发现 `/Applications` 与 `~/Applications` 中的 Rhino 应用；自定义位置使用：

```dotenv
RHINO_EXE="/Applications/Rhino 8.app"
# 默认源码工作区无需下面两项；Mac 安装包连接外部服务时需设置服务器目录。
# RHINO_MCP_SERVER_DIRECTORY="/absolute/path/sarva-bhava/rhinomcp/server"
# RHINO_MCP_PYTHON="/absolute/path/sarva-bhava/rhinomcp/server/.venv/bin/python"
```

Mac 使用 `.venv/bin/python`，Windows 使用 `.venv/Scripts/python.exe`；`RHINO_MCP_PYTHON` 可覆盖解释器路径。通过 `uv sync` 安装的虚拟环境不可从 Windows 直接复制到 Mac。

Adify 在 Rhino 尚未连接时通过 macOS LaunchServices 启动，并传入 `-runscript _mcpstart`。该参数只在应用启动时执行；**如果 Rhino 已经打开但尚未启动 MCP，请在目标文档中手动运行 `mcpstart`**。首次启动的许可、插件加载或新建文档提示也需在 Rhino 中完成。[Rhino 官方启动参数](https://docs.mcneel.com/rhino/8mac/help/en-us/information/startingrhino.htm)

## Windows 软件准备

自动搜索 `Program Files` 下的 Rhino 和 `Blender Foundation`，Blender 按版本号从高到低查找。也可设置 `RHINO_EXE` / `BLENDER_EXE` 为 `.exe` 的绝对路径。

Rhino Python 服务同样先运行 `uv sync --frozen --extra validation`。C# 插件使用 `dotnet build rhinomcp/plugin/rhinomcp.sln --configuration Release` 编译，并按 [RhinoMCP 安装说明](../rhinomcp/README.zh-CN.md)注册插件；不能使用 Mac 专用的 `install.sh`。

## 配置和数据目录

| 运行方式 | 默认配置文件 | 默认模型库 |
| --- | --- | --- |
| 源码开发 | `sarva-bhava/.env.local` | `sarva-bhava/models/` |
| macOS 安装包 | `~/Library/Application Support/Adify/.env.local` | 同目录下的 `models/` |
| Windows 安装包 | 程序所在目录的 `.env.local` | 同目录下的 `models/` |

`MODELING_CONFIG_FILE`（系统环境变量）可指定另一份配置文件；`MODELING_MODEL_DIRECTORY` 可指定模型库绝对路径。兼容旧用户数据目录 `mundus-cannon` / “阿笛”的安装会继续使用该用户目录。

Mac 的 `.app` / DMG 内不写入配置、模型或会话数据。安装包只包含 Adify，**不包含 Rhino、Blender、RhinoMCP Python 环境或 Rhino 插件**；安装包使用 Rhino 时须将 `RHINO_MCP_SERVER_DIRECTORY` 指向已安装依赖的外部服务目录。

## 构建和验证

```sh
npm test                          # 离线回归，不调用付费 AI 或建模软件
npm run lint                      # 全项目 lint
npx tsc --noEmit                   # TypeScript 类型检查
npm run electron:renderer         # 构建桌面前端
npm run electron:smoke            # 构建前端后运行 Electron 界面冒烟测试
npm run electron:pack             # 生成当前平台的解包应用
npm run electron:smoke:packaged    # 测试当前平台的解包应用
npm run electron:build:mac        # 在 Mac 上生成当前架构 DMG + ZIP
npm run electron:build:win        # 生成 Windows NSIS 安装包
```

`npm run electron:build` 构建当前平台的安装包。产物位于 `release/`；Mac Apple Silicon 解包应用通常为 `release/mac-arm64/Adify.app`，Intel 为 `release/mac/Adify.app`。也可用 `node scripts/electron-smoke.mjs /path/to/Adify.app` 指定测试对象。

Mac 打包默认使用构建机架构。跨架构产物可使用 `npx electron-builder --mac --arm64 --x64`，需要分别测试。对外分发所需的 Developer ID 签名和 Apple 公证依赖发布者的证书/凭据，本仓库未配置公证流程。

冒烟测试使用临时模型库、临时配置和用户目录，验证界面、Mac 标题栏留白、模型载入/删除流程与任务恢复；它不证明真实 Rhino/Blender 链路已经可用。

安装本机 Blender 后，可以运行以下实测；它们使用固定工具调用，不调用付费 AI，并只修改 `outputs/` 下的测试副本：

```sh
node scripts/test-blender-live.mjs
node scripts/test-blender-animation-live.mjs
node scripts/test-blender-existing-live.mjs
```

Rhino 可用以下固定工具调用测试验证真实建模、预览、连续保存、独立读取文件和文档切换，不调用付费 AI：

```sh
node scripts/test-rhino-local-live.mjs --prepare
# 在 Rhino 打开输出的 .3dm 路径，运行 mcpstart，然后执行：
node scripts/test-rhino-local-live.mjs "/absolute/path/from/prepare.3dm"
```

脚本检查活动文件必须是自己准备的空白测试文件，只写入 `outputs/` 下的测试模型；生成 `report.json` 和 `events.json`。中断后重新 `--prepare`，不要复用已有对象的测试文件。测试会打开两个测试文档，结束后保留已保存模型供检查。

另一个 `test-rhino-live.mjs` 使用配置的真实 AI 接口并操作 Rhino 活动文档，只能在专门的空白测试文档中手动运行。

## 模型资产库

模型列表按逻辑资产组织，而不是把每个文件当成独立模型。同一资产可附加多个 Rhino/Blender 源文件，并指定当前主文件；名称、领域、类型、标签、集合、来源和同步状态保存在 `models/catalog.json` 的版本化元数据中。旧目录会在首次读取时补充稳定模型 ID 并迁移到 `schemaVersion: 2`，现有模型文件仍保留原路径，不会被搬动。列表支持按名称、标签、集合和源文件搜索，也可按领域筛选。

## 图片与视频参考

在对话输入框添加 MP4 / WebM 后，会打开视频选帧窗口。视频在本地采样最多 120 个位置，依据画面清晰度、曝光、视觉差异和时间分布自动挑选参考帧；相似和模糊画面会被过滤，有效画面不足时不会强行凑满。默认按时长选择最多 8 / 10 / 12 帧，也可手动切换数量。

- “外形与不同视角”侧重画面构图差异；“姿态与运动变化”对较小变化更敏感，并提高相邻帧变化的权重。这是图像特征筛选，不是动作识别或三维重建，长视频中的短暂动作仍可能需要手动补选。
- 可以播放预览、拖动时间轴或输入秒数，再点击“补选当前画面”。候选缩略图可增减选择，确认后才加入当前会话；取消会释放视频资源。
- 每个视频最多 80 MB，每次最多选择 4 个媒体文件。每个会话图片和视频帧合计最多 16 张、16 MB，单张最多 2 MB，最长边 1280 像素。多个视频依次确认并共享会话剩余名额。
- 原视频及音频不发送给 AI。只有确认选中的图片、时间点和用途会随建模指令发送；需要配置的模型支持图像输入。

`npm test` 包含采样、去重、模糊过滤、姿态敏感度和参考图容量测试。`npm run electron:smoke` 使用本地合成视频验证真实解码、自动选择、按秒补帧、导入及取消，不调用 AI。可设置 `ELECTRON_SMOKE_VIDEO_SCREENSHOT=/absolute/path/video-picker.png` 保存选帧窗口截图。

## 本机软件桥接

### Blender 自动建模

使用 `npm run electron:dev` 启动桌面版，选择 Blender 对话并提交创建指令。新建模会话会启动独立 Blender 窗口，创建 `models/Blender-JOB-*.blend`，通过 Adify 内置 MCP 工具逐步创建、检查和修改对象。已有 Blender 窗口不会被清空。此流程无需手动安装插件或点击启动 MCP；自动查找系统安装的 Blender，也支持环境变量 `BLENDER_EXE`。

空白文件创建后自动加入模型列表并显示在自由窗口中。也可以在模型列表底部点击“导入 3DM / Blender 模型”，选择外部 `.blend`；文件会先复制进当前模型库目录，再以受管 MCP 会话打开。当前对话会记住已载入的 Blender 文件，后续建模、骨骼和动画指令复用同一个文件与 Blender 窗口，不再创建空白工程；只有未载入模型的新对话才创建新文件。如果 Blender 窗口已关闭，下一条指令会重新打开同一文件继续编辑。

每次建模操作都会保存 `.blend` 和几何预览；主视窗与三个观察视角约每秒读取一次预览。预览显示网格、变换和基本颜色，不是 Blender 的最终渲染。可使用基本体、自定义网格、倒角、细分和布尔运算，也支持创建骨架、自动/包络骨骼绑定、物体与姿态骨骼关键帧、布料固定点/碰撞/自碰撞设置及最长 500 帧的布料缓存烘焙。动画和布料解算保存在 `.blend` 中并可在 Blender 时间轴播放；Adify 的轻量几何预览只显示当前帧，不替代 Blender 动画播放。任务停止或失败后保留已保存的模型，重新启动 Adify 后仍可从列表载入。

任务需要已有 AI 配置中的接口支持工具调用。浏览器版不支持自动启动 Blender。修改后台后需要完整关闭并重新启动桌面版。

验证：`node --test bridge/blender-agent.test.mjs`；`node scripts/test-blender-live.mjs` 会使用固定工具调用在本机 Blender 中创建测试模型，验证逐步预览和文件重新打开；`node scripts/test-blender-animation-live.mjs` 进一步验证骨架、自动权重、姿态关键帧和布料缓存烘焙；`node scripts/test-blender-existing-live.mjs` 验证载入已有角色后在原文件中继续绑定和设置动画。实时测试都不调用付费 AI 接口，测试文件保存在 `outputs/`，测试完成后关闭测试创建的 Blender 窗口。

Electron 主进程会检测以下本机端口：

- Rhino MCP：`127.0.0.1:1999`
- Blender MCP：`127.0.0.1:9876`
- AutoCAD、SolidWorks：当前显示为等待适配器。

Rhino 使用 RhinoMCP 逐步执行，Blender 使用独立任务的 MCP 连接（自动分配本地端口）。AutoCAD、SolidWorks 仍只生成方案，不执行建模。

Mac 的 Rhino 文档切换使用 LaunchServices，能够重新激活已打开的模型窗口。保存命令补齐文件名确认，并等待磁盘文件更新且稳定后再继续，避免命令已返回但文件仍未写完。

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

离线回归：`npm test`。这些测试使用模拟 API、临时文件与本地测试连接，不调用付费 AI，也不改动实际模型。

`node scripts/check-agent-api.mjs --request` 会向当前配置的 AI 接口发送一次小型 A/B/C/D 工具调用测试，报告兼容性和响应时间；不连接建模软件、不执行实际工具。省略 `--request` 不发送请求。

## macOS 验证记录（2026-10-06）

在 Apple Silicon Mac、Node.js 22.23.2、Electron 44.3.0、Blender 5.2.2、Rhino 8.35 下完成：

- 离线回归：134 项通过，包含 8 项平台测试和 3 项 Rhino 异步文件操作回归。传输测试需要本机回环端口权限。
- 全项目 `npm run lint` 和 TypeScript 类型检查通过；原有 23 条 lint 错误全部修复，未禁用检查规则。
- RhinoMCP Python 开发环境安装完成，285 项测试通过（2 条既有 RefResolver 弃用警告）；.NET 8 插件编译通过，0 警告、0 错误，并已安装注册。
- Blender 三组真实测试通过：建模、逐步预览及重新打开文件；骨骼、关键帧和布料烘焙；已有角色继续绑定与动画，保留源文件的全部 5 个对象。
- Rhino 真实测试通过：创建 2×3×4 封闭实体、同步几何预览、连续保存、用独立 3DM 读取器核对对象及尺寸，并切换回已打开的模型。
- 桌面前端构建通过。
- 源码版和 `release/mac-arm64/Adify.app` 的 Electron 冒烟测试均通过。
- 本地 ad-hoc 签名的 `.app` 通过 `codesign --verify --deep --strict`，DMG 和 ZIP 已成功生成；未进行 Apple 公证。
- 真实建模测试使用固定 AI 工具调用，未发送付费 AI 请求。Intel Mac 与 Windows 未做本机实测。

### 房屋几何关系与功能分区

模型视窗下方新增“几何关系 · 功能块”窗口，默认勾选“生成时约束”。提交时先生成以米为单位的空间方案，校验轮廓包含、功能块重叠和相邻关系，再把同一方案传给 Rhino / Blender 建模代理或其他软件的方案生成器。方案通过任务轮询提前显示，不必等待建模完成。

窗口支持楼层切换、功能块选择、尺寸/面积及跨层关系查看，可折叠。轮廓使用矩形并集表达 L 形、U 形及错动形态，功能块为概念空间范围。当前打开会话的后续修改会携带上一份有效方案；方案尚未持久化到模型文件。非建筑任务不生成图，取消勾选可跳过该规划请求。规划或校验失败会停止本次建模，避免缺少约束时继续执行。

此图为建模设计约束，并非从成品模型提取的实测平面图；最终模型与方案的一致性尚未自动反向校验。
