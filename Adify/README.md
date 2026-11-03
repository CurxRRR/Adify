# Adify

摄像头手势窗口：从工作台“手势控制”开启，可旋转、缩放模型预览。[使用与安装说明](GESTURES.md)。

**Adify 是 sarva-bhava 的交互实体。** sarva-bhava 以“万物生”为理念，意为万物生长，旨在连接不同的形态来创造更多形态。Adify 承载人与这一过程的对话，让想法和参考转化为可观察、可修改、可继续生长的模型。完整理念与项目关系见 [INTRO](../INTRO.md)。

Adify 目前以本地 AI 建模桌面应用的形式运行。使用 Electron、React、TypeScript 和 Three.js，通过本机桥接驱动 Rhino 与 Blender，管理模型资产并同步几何预览。桌面渲染端使用 Vite；浏览器入口使用 Vinext。

## 当前能力与边界

目前实际接入的建模执行端为 **Blender、Rhino 和 BRep**。后续计划陆续连接 **3ds Max、AutoCAD、SolidWorks、Unreal Engine、Unity** 等软件与引擎。

- Rhino：通过 Python MCP 服务和 C# 插件执行建模工具、保存 `.3dm`、同步几何预览。
- Blender：通过 Adify 自带 Python 运行时执行建模、骨骼、关键帧和布料工具，保存 `.blend`，复用已有工程会话。
- BRep：独立调用 USD BRep / SMLib 内核，执行精确实体建模；无需启动 Rhino 或 Blender。保存可继续编辑的 `.adbrep` 工程并同步模型视图。
- 模型视图：左侧为可旋转、缩放的自由视角，右侧为田字形四视图，默认顶／正／左／右，每格可单独更换方向。拖动中间分隔线调整左右比例，双击恢复均分。任一侧可收起，在剩余视图顶部对应的左／右角显示主题色展开块，始终保留一个可见视图。
- 创作画布：将自由视角与四视图合并为模型卡片，指令与执行记录置于上方，支持移动、平移、缩放与连线设置。拖动模型卡片右下角可调整整体宽高、双击重置；分隔线与尺寸手柄也支持方向键。视图比例、折叠状态、方向及卡片尺寸随会话保存。
- 资产管理器：位于最左侧，以分组 → 资产 → 源文件的层级管理模型，支持组织方式、组合过滤、导入、预览、继续编辑与元数据编辑。
- AI 任务：工具参数检查、顺序执行、取消、网络重试、增量日志与重复提交去重。
- AutoCAD / SolidWorks：仅生成方案，尚无实际建模适配器。
- Bongo 时间轴控制、独立 CadQuery/OpenCascade 参数化内核尚未实现。

macOS 和 Windows 使用各自的软件发现、Rhino 启动参数和 Python 虚拟环境路径。Linux 不是已验证的桌面目标。

## 创作画布

点击模型区域右上角的 **创作画布**，当前模型的自由视角与田字形四视图会立即收纳到同一张卡片。“模型视图集合”说明与模型名称位于卡片底部，可拖动底部说明移动卡片。当前会话的生成指令位于模型卡片上方；较早的指令向左排列，执行记录可在最新指令卡片内展开。模型卡片始终显示当前工程的最新几何，历史指令卡片不保存独立的模型快照。

- 所有卡片默认处于移动状态，直接拖动卡片任意位置即可移动，包括模型、几何关系、指令、图片、文字和视频。单击卡片进入编辑，只允许一张卡片同时编辑；首次单击不会触发内部按钮。拖动后保持移动状态，轻微的鼠标抖动不会移动卡片。
- 编辑状态下可操作卡片内的输入框、图片设置、楼层与视图控件。自由视角无需展开：左键拖动旋转，右键／中键或 Shift＋左键拖动平移，滚轮缩放模型。四视图与画布位置保持独立。
- 点击画布空白处或按 Esc 退出编辑，所有卡片恢复可直接拖动；正在编辑的图片文件名按原有失焦规则保存。编辑状态不随会话保存，每次进入画布都从移动状态开始。卡片移动按钮可用 Tab 聚焦，方向键微调位置，Enter 或空格进入编辑；编辑时也可拖动标题或底部说明移动卡片。
- 拖动空白区域平移，滚轮或右下角按钮缩放；左上角“适应画布”重新取景。
- 连线默认是直线，可切换为折线或隐藏。连线表示指令与当前结果的关系，不会触发新的建模任务。
- 每条连线的起点、终点可以分别拖动到对应卡片的上下左右四边，并沿边移动。点击端点可选择所在边、精确调整位置百分比或重置；方向键可沿边微调。端点随卡片移动、尺寸变化保持贴边，隐藏连线时一并隐藏端点，位置随会话保存。
- 布局与连线设置按会话保存在本机。点击卡片“展开”或右上角“返回视窗”，可回到原有模型视图。
- 画布沿用 Adify 的黑白主题、荧光黄强调色与中英文界面，继续使用右侧对话提交或停止任务。

### 图片、视频与文字卡片

画布工具栏提供 **添加图片 / 视频、生图、生文**。PNG、JPG、WebP 可通过文件选择或直接拖入画布；MP4、WebM、MOV 先在本地打开选帧窗口，确认后成为包含时间点的多帧卡片。单张导入图片上限 12 MB，参考图会压缩；视频上限 80 MB，每次使用最多 16 张图片或视频帧、合计 16 MB。

图片按原始比例显示，轮廓只保留贴合图片的细边线，没有外围面板。文件名位于图片外下方靠左，点击即可编辑，Enter 或失焦保存，Esc 取消，空名称保留原值；下载时使用编辑后的名称，扩展名与画布图片的实际编码一致。改名只影响画布素材和下载名称，不改动原始导入文件。参考选择、理解、下载、删除和设置集中在右上方外侧。**图片设置** 可以调整显示宽度并保持比例；生成图片的指令在设置内展开修改。文件名和显示宽度随会话保存，不改变原始图片分辨率。

勾选卡片的 **选为参考**，再创建生图或生文卡片，会自动建立参考连线。已有生成卡片可点 **使用已选参考** 更新输入；输入指令后点击 **生成**。图片和视频卡片的 **理解** 创建一张相连的分析卡片，可修改问题后运行。图片先理解为视觉描述再参与构思生图，属于概念参考，不是逐像素编辑；视频只分析选中的画面与时间点，不包含音频，也不能推断未提供的中间帧。

每张生成卡片有独立的停止、重试和错误提示；重新生成失败时保留上次结果。图片和文字可下载，内容卡片可以删除。素材、生成结果、指令和参考关系按会话存于本机 IndexedDB，布局仍存于 localStorage；切换视窗、切换会话或重启后恢复。每个画布最多 60 张内容卡片。任务在离开画布时停止，已完成内容保留。

模型与密钥只在 Node 桥接 / Electron 主进程读取 `.env.local`，不打包到前端：

| 用途 | 优先配置 | 兼容回退 |
| --- | --- | --- |
| 生文 | `TEXT_MODEL` / `LLM_MODEL_TEXT` | `LLM_MODEL_GENERAL` / `LLM_MODEL` |
| 图片理解 | `VISION_MODEL` / `LLM_MODEL_VISION` | `LLM_MODEL_GOOGLE`，其次通用模型 |
| 视频选帧理解 | `VIDEO_MODEL` / `LLM_MODEL_VIDEO` | `LLM_MODEL_GOOGLE`，其次通用模型 |
| 生图 | `IMAGE_MODEL` / `LLM_MODEL_IMAGE` | 需显式配置支持 Images API 的模型 |

生文和理解默认使用 `/chat/completions`，可分别设置 `TEXT_API_PROTOCOL`、`VISION_API_PROTOCOL`、`VIDEO_API_PROTOCOL=responses`。各任务可单独配置 `*_BASE_URL`、`*_API_KEY`、`*_TIMEOUT_MS`，否则沿用 `LLM_*`；现有 Tuzi 的聊天 / 生图完整地址与密钥变量也可读取。生图遵循 `IMAGE_GENERATIONS_URL`、`IMAGE_SIZE`、`IMAGE_RESPONSE_FORMAT=b64_json` 和 `IMAGE_TIMEOUT_MS`，每次一张。原生 Gemini 生图协议不是 Images API，不能只把 `IMAGE_MODEL` 改成原生 Gemini 型号。

对话栏的图片与视频建模参考也先使用以上理解模型，再将观察结果交给建模助手。建模工具调用继续使用原有 Responses API 配置。

`npm run canvas:check` 以本地合成素材和离线 AI 响应验证导入、生图、生文、视频理解、停止、错误恢复、持久化及深浅主题。`node scripts/check-canvas-api.mjs` 只检查模型配置；显式加 `--request --reference <合成PNG路径>` 才会真实调用模型，包含一次生图，会消耗接口额度。

## 资产管理器与生成方式

工作台从左到右依次为资产管理器、模型视窗 / 创作画布、Adify 对话。资产管理器向左收起，展开按钮位于最左侧。对话栏顶部始终显示当前生成方式并占满整行；点击“切换”展开其他方式，选择后自动收起。每种方式继续保留自己的会话。

画布 / 视窗顶部的 **Mode Settings** 提供七种设计模式，名称在中英文界面中均使用英文。点击旁边的 **Presets** 查看模式的几何策略、设计重点与工作顺序，并调整 **Working units、Detail level、Symmetry**；**Reset to defaults** 恢复当前模式的默认值。自定义值按会话、按模式分别保存，切换模式不会覆盖其他模式的设置。

| Mode | 默认单位 | 默认细节 / 对称 | 几何策略与设计重点 |
| --- | --- | --- | --- |
| Architecture Design | m | Detailed / Asymmetric | 基于轴网的建筑图；原图证据、轴距、墙体与洞口协调 |
| Game Design | m | Blockout / From reference | 模块化网格；轮廓、复用、实时几何复杂度 |
| Industrial Design | mm | Detailed / From reference | 封闭实体；精确尺寸、装配间隙、功能边缘 |
| Fashion Design | cm | Balanced / Bilateral | 服装版片；廓形、接缝、分层与身体间隙 |
| Character Design | cm | Balanced / Bilateral | 可分部的角色网格；比例、关节与轮廓 |
| Biological Design | mm | Detailed / From reference | 有机结构；参考尺度、分枝与连续形态 |
| Wearable Design | mm | Detailed / Bilateral | 贴合身体的装配；活动空间、接触边缘、绑带与扣件 |

预设会随下一次任务传入建模助手，属于生成偏好与工作顺序，不代表已经执行制造校验、布料解算或骨骼绑定。用户明确的尺寸、单位、参考和不对称要求优先；单位预设只解释未注明单位的尺寸，工具调用仍须换算到 Blender 的米、BRep 的毫米或 Rhino 当前文档单位。切换预设不会缩放已有模型、修改软件文档单位或切换生成软件；未选择模式时沿用原始指令。Blender / Rhino 的手动打开入口位于对话栏的生成方式展开区。

选择 **Architecture Design** 并附加平面图、户型图或 CAD 图片时，会启用建筑平面图 Agent。它直接以高细节读取原图，不预设图片方向、总宽或总深；前一轮视觉识别文字仅供参考。流程为：原图证据定位 → 参数与尺寸约束校核 → 独立原图复核 → 确定性绘制 → Rhino 几何回读。发现冲突最多修正两轮，仍未通过则在绘制前停止，不回退到猜测的户型。

- v2 参数以米存储几何，原始尺寸 `printedValue` 按 `sourceUnit` 存储。每段墙、开口、非墙构件和尺寸均引用原图证据及归一化位置；手写线、家具和 H300/H350 等虚线构件不能作为实体墙依据。
- 四边尺寸分别记录读数、实际界线端点和内边/外边/中心线基准。尺寸链检查算术、界线连续性与有证据的端部补偿，禁止重复分段凑总宽。墙面范围另与总体尺寸校核；局部顶部或左右尺寸不强制相等。房间、阳台、入户和过渡空间分别登记，视觉复核检查漏画和错误连通。
- 只有确认的门窗切墙；估计或待核的开口只画独立标记。门洞已确认但铰链/开启方向不明时，不猜测门扇弧。待核墙只画中心标记，梁线保持虚线；实际墙角通过矩形并集清理内部接缝。
- Rhino 平面路径执行应用自带的固定绘图器，不再让模型二次改写坐标或生成执行脚本。它先读取本地 API 文档，以独立任务图层、尺寸样式创建曲线与原生尺寸，并回读端点、弧中点和尺寸。尺寸显示为毫米整数，短尺寸分层错开；已有模型旁放置新平面，不删除旧对象。一般建模/GH 任务仍走原来的工具调用流程。
- 当前自动墙体绘制支持正交平面，斜墙会明确报出而非擅自拉直。视觉复核仍依赖模型读图；纸张变形和模糊尺寸会保留待核项。几何回读只证明 Rhino 与已校核参数一致，不等同于现场测量或施工审查。

可先对原图运行仅识别校核（不启动 Rhino）：

```bash
node scripts/draw-floor-plan-rhino.mjs --image /path/to/original.jpg --plan-only
```

去掉 `--plan-only` 可在新的 3DM 中绘制；`--plan <参数.json>` 仅接受包含原图证据的 v2 参数。旧的人工兜底参数不会自动升级为已核实数据，需从原图重新识别。

### 待完成模块：图片转为易识别的平面图纸

任务 ID：`ARCH-IMAGE-PREPROCESS`。所属项目：Adify 建筑平面图 Agent。状态：**待完成（未实现）**；负责人：待分配；计划开始与完成日期：待定。本项登记开发范围与验收条件，当前运行流程尚未包含此模块。

目标是在识图前，将拍摄的 CAD 图纸、扫描件或截图整理为更便于识别的平面图纸，减少透视、阴影、纸张弯曲及手写覆盖对墙体、门窗和尺寸读取的影响。计划接入顺序：原始图片 → 图纸预处理 → 原图证据定位与尺寸校核 → 独立复核 → Rhino 绘制与回读。

输入为原始图片及可选的用户指定方向、图纸区域；保留原始文件。计划交付：

- 检测图纸范围，裁切无关背景，校正方向、倾斜和透视；评估纸张弯曲校正，对无法可靠校正的区域保留待核标记。
- 均衡光照、减弱阴影与噪声，输出高分辨率清晰图和适合识别的高对比度图；保留细线、虚线、门扇弧、窗线、尺寸数字和尺寸界线。
- 区分印刷图线、手写标注及家具草图，输出可撤销的分类遮罩；重叠或无法区分的区域保留原始信息并标记，不自动补画被遮挡的墙线或改写数字。
- 输出全图、尺寸链与门窗等局部细节图、质量与待核区域报告，以及处理图到原图的坐标映射。后续 v2 参数的证据位置仍能追溯到原图。

依赖现有图片输入与建筑平面图 v2 证据流程；预处理输出和坐标映射通过校验后再接入识图。增强图与原图共同参与复核；质量不足时保留原图识别路径并报告待核项。图像校正本身不确认真实尺寸，也不消除尺寸链冲突。

验收条件：

- 以本次 CAD 照片及后续补充样本对照检查，墙体、洞口、阳台边界和虚线构件不被增删或改变连接关系；不通过生成式重绘猜补结构。
- 本次照片中可辨认的四边总尺寸 `11900 / 13350 / 12500 / 12600`、分段尺寸及界线得到保留；尺寸链差额继续交给校核模块，不修改读数凑合计。
- 局部图与增强图中的证据能够映射回原图；不能可靠映射或辨认的区域明确标记，原图始终可查看。
- 用相同模型与识图配置比较预处理前后的尺寸读取错误、墙体/门窗漏检和误检，记录结果；达到更准确的识别且未引入结构变化后，才标记本模块完成。

### 建模平台路由 Agent

提交建模指令后，Adify 不再立即按当前对话软件执行。建模平台路由 Agent 会结合任务、设计模式、参考媒体数量、平台能力与本机连接状态，推荐一个或多个平台，并在真正启动软件前显示确认窗口。用户可以保留推荐、取消某个平台或手动加入其他平台；只有点击确认后才会创建任务和启动执行端。

多平台任务按确认顺序逐个平台执行，并分别保存 `platformResults` 与 `modelFiles`，前一个平台已经完成的文件不会被后一个平台覆盖。AI 推荐的阶段分工会进入各平台自己的建模提示，例如 Rhino 负责精确曲面、Blender 负责材质场景。当前不会自动把 Rhino 几何转换并导入 Blender；“交接”是任务分工说明，各平台仍在自己的受管文件中执行。AutoCAD 与 SolidWorks 目前只能生成方案，确认窗口会明确标记为“仅生成方案”。

资产管理器区分两个概念：

- **筛选器（组织资产）**：按领域、集合、生成方式、资产类型或标签形成层级，支持按名称或最近更新时间排序。同一资产可出现在多个集合 / 标签分组中，未归类资产仍可找到。
- **过滤器（关键词与条件）**：搜索名称、标签、集合、源文件，并叠加领域、类型、生成方式、文件格式和状态条件；多个关键词以空格分隔，所有关键词和条件同时满足。条件面板收起后，已启用条件仍显示为可移除的标签。

展开资产可查看源文件，点击具体源文件进入只读预览，再点击“继续编辑”接入该文件。资产信息中可编辑领域、类型、标签和集合，附加源文件或切换主文件。右上角可收起整个管理器，为画布留出空间。组织与过滤操作只改变展示方式，不会移动或删除模型文件。

## BRep 精确建模

在软件对话区选择 **BRep** 后提交自然语言指令。当前工具覆盖盒体、球体、圆柱、圆锥、圆环，以及布尔并集 / 差集 / 交集、圆角、平移、旋转、缩放、命名和颜色。长度统一为毫米，Z 轴向上；几何运算在独立 Python 进程中执行，预览由真实实体网格化生成。

Windows / Linux 可用 Python 3.12 与 `usd-brep==1.0.1`。安装 [uv](https://docs.astral.sh/uv/getting-started/installation/) 后，在 `Adify/` 执行：

```sh
npm run brep:setup
npm run brep:check
```

源码模式自动使用 `Adify/.venv/Scripts/python.exe`（Windows）或 `Adify/.venv/bin/python`。安装包不包含 Python 内核；使用安装包或其他环境时，在 `.env.local` 中设置 `BREP_PYTHON` 为已能导入 `usd_brep` 的解释器绝对路径。Windows 还需 Microsoft Visual C++ 运行库。macOS 预编译包暂未覆盖，需要自行构建兼容运行时；本次只在 Windows 验证 BRep 接入。

每次成功操作原子保存 `.adbrep`：这是 Adify 工程格式，内含原生 SMLib 实体、显示网格与最近操作记录，可在模型库导入、预览和继续编辑。最终保存还会生成同目录的 `.adbrep.usda` 标准 USD 网格文件，单位为毫米。原生实体用于后续精确建模；USD 网格用于显示交换，不包含完整参数化特征树。

运行时未安装、操作失败或任务取消会明确显示状态，已保存模型保留。初版限制每个工程 100 个对象、文件 64 MB、单对象预览 20 万顶点；尚未开放 USD BRep 的全部 API，也不支持直接编辑外部 `.usd` / STEP / OCCT `.brep` 文件。

`npm run brep:check` 验证真实内核的圆角、布尔通孔、保存重开、变换与失败回滚；先构建桌面前端，再运行 `npm run canvas:check`，可验证界面提交、任务执行、模型库、自由视角与四视图、拖动比例与折叠恢复，并在 `outputs/canvas-check-*` 保存深浅主题截图。两者仅操作 `outputs/` 测试工程，使用固定工具调用，不发送付费 AI 请求。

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

未配置 AI 时仍可打开工作台和管理模型；提交 AI 建模任务需要有效配置。示例模型位于 `models-examples/`，可通过界面的“导入 3DM / Blender / BRep 模型”加入本地模型库。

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

每次建模操作都会保存 `.blend` 和几何预览；自由视窗与四个观察视角约每秒读取一次预览。预览显示网格、变换和基本颜色，不是 Blender 的最终渲染。可使用基本体、自定义网格、倒角、细分和布尔运算，也支持创建骨架、自动/包络骨骼绑定、物体与姿态骨骼关键帧、布料固定点/碰撞/自碰撞设置及最长 500 帧的布料缓存烘焙。动画和布料解算保存在 `.blend` 中并可在 Blender 时间轴播放；Adify 的轻量几何预览只显示当前帧，不替代 Blender 动画播放。任务停止或失败后保留已保存的模型，重新启动 Adify 后仍可从列表载入。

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

“几何关系 · 功能块”默认关闭，不再固定显示在模型视窗下方。用户需要在视窗顶部主动开启“几何关系”；开启后，它会在创作画布中作为独立卡片与模型卡片连线。拖动底部说明可移动卡片，拖动右下角可调整宽高，位置、尺寸和四边连线端点随会话保存。“适应画布”只会包含当前实际显示的卡片。

用户主动开启后，提交时先完成并保存模型，再生成以米为单位的概念空间方案，校验轮廓包含、功能块重叠和相邻关系。后处理期间任务显示为 `finalizing`，模型文件和预览已经可用；空间方案完成后再通过任务轮询显示。

卡片和按需打开的查看窗口均支持楼层切换、功能块选择、尺寸/面积及跨层关系查看。轮廓使用矩形并集表达 L 形、U 形及错动形态，功能块为概念空间范围。当前打开会话的后续修改会携带上一份有效方案；方案尚未持久化到模型文件。非建筑任务不生成图，关闭选择可跳过后处理请求。规划被取消、规划失败或校验失败只会在几何关系查看窗口或卡片中显示，已经完成的模型和文件保持成功状态。

此图在模型完成后根据指令和参考观察生成，并非从成品模型提取的实测平面图；最终模型与方案的一致性尚未自动反向校验。
