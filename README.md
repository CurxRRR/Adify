# sarva-bhava

**sarva-bhava · 万物生**

“万物生”是整个项目的理念，意为万物生长。sarva-bhava 旨在连接不同的形态，让语言、图像、几何、空间与运动相互启发、转化和组合，创造更多形态。

**Adify 是 sarva-bhava 的交互实体**，承载人与这一创造过程的对话。它目前以本地 AI 建模桌面应用的形式运行，通过自然语言和图像参考驱动 Rhino / Blender，管理模型资产并同步几何预览，让生成的形态可以被观察、修改并继续生长。

项目理念、各模块的关系与后续方向见 [INTRO](INTRO.md)。

目前仅连接 **Blender 和 Rhino**。后续计划陆续连接 **3ds Max、AutoCAD、Unreal Engine、Unity** 等软件与引擎，持续扩展形态之间的连接。

Adify 同时提供 **创作画布** 与独立的 **BRep 精确建模**：指令连接模型视图卡片，卡片包含左侧自由视角与右侧田字形四视图，可调整比例、尺寸和折叠状态；可通过 USD BRep 内核直接生成、修改和保存实体。使用方式见 [画布与 BRep 说明](Adify/README.md#创作画布)。

## 工作区结构

| 目录 | 内容 |
| --- | --- |
| `Adify/` | sarva-bhava 的交互实体；包含 Electron + React/TypeScript 桌面应用、建模代理及本机桥接 |
| `rhinomcp/` | Rhino Python MCP 服务、C# 插件和建模评估实验（基于 jingcheng-chen/rhinomcp，含本地修改） |
| `blender-mcp-main/` | 独立上游 Blender MCP 项目（基于 ahujasid/blender-mcp）；Adify 使用自己的 Blender 运行时 |
| `usd-brep/` | USD BRep 源码与接口文档，以 Git 子模块固定上游版本；Adify 已通过独立 Python 运行时接入其 SMLib 实体建模能力 |
| `models-examples/` | 随仓库保存的示例模型，可从 Adify 导入 |
| `models/` | 源码模式默认本地模型库，运行时创建，git 忽略 |
| `memo/` | 历史方案与后续功能规划 |

## 启动

首次克隆或拉取本次更新后，在仓库根目录初始化 USD BRep 子模块：

```sh
git submodule update --init --recursive
```

需要 Node.js >=22.13，在 `Adify/` 执行：

```sh
npm ci
npm run electron:dev
```

将根目录 `.env.example` 复制为 `.env.local` 并填写 AI 配置；配置文件已被 git 忽略。Rhino / Blender 需单独安装，Rhino 还需安装 Python 服务和 C# 插件。

完整的 **macOS / Windows 安装、配置路径、打包与验证说明**见 [Adify/README.md](Adify/README.md)。

2026-10-06 已在 Apple Silicon Mac 完成 Blender 与 Rhino 真实建模、预览和保存联调，全项目 lint 与类型检查通过；详细验证范围和复现命令见上述文档。

当前外部软件执行链路覆盖 Blender / Rhino，并新增独立 BRep 建模链路；现有 AutoCAD / SolidWorks 功能仅生成方案，尚未接入软件执行。Bongo 控制与统一参数化特征重建仍为后续方向。具体实现范围见 [Adify 当前能力与边界](Adify/README.md#当前能力与边界)。
