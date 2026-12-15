# Adify

Adify 是一款本地桌面创作工具。把文字、图片和视频帧放在同一张画布上，连接到模型卡片，就能在自由视角和四视图里比较设计。工作台提供界面、建筑、游戏和穿戴设计四种模式。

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
| RhinoMCP | 读取和编辑 Rhino 文档，保存 3DM 文件 | 安装 Rhino、uv 和 .NET 8 SDK 后运行 `npm run rhino:setup` 与 `npm run rhino:build`。按[插件安装说明](rhinomcp/README.zh-CN.md)注册插件，在 Rhino 中运行 `mcpstart`。 |
| USD BRep | 精确实体、圆角、布尔运算与 USD 导出 | 安装 uv 后运行 `npm run brep:setup` 和 `npm run brep:check`。内核按指定版本安装到本地 Python 环境。 |

运行 `npm run integrations:check` 可检查 Blender 和 Rhino 程序路径、列出两端的工具数量，并探测 BRep 内核。可选组件未安装时会提示准备方式。需要三项都就绪时运行 `npm run integrations:check -- --strict`。此检查不打开用户模型，不调用 AI。Rhino 插件是否已在文档中加载，需按[实机测试步骤](GUIDE.md#构建和验证)另行验证。

## 配置与数据

- 图文生成与辅助建模需要在根目录将 `.env.example` 复制为 `.env.local`，填写服务地址、密钥和模型名称。发送前确认所选文字、图片或视频帧允许交给该服务。
- 源码运行时，模型在 `models/`，测试结果在 `outputs/`。桌面会话使用系统应用数据目录下的 `Adify Workspace`。请用副本测试重要工程。
- [桌面应用手册](GUIDE.md)包括模型导入、画布操作、平台配置和打包流程。[手势控制](GESTURES.md)介绍摄像头和模型预览。AutoCAD 和 SolidWorks 当前仅生成方案。

## 开发与验证

~~~sh
npm test
npm run lint
npx tsc --noEmit
npm run electron:renderer
npm run electron:smoke
npm run interface:check
~~~

BRep 环境就绪后，可用 `npm run canvas:check` 验证从画布生成模型、查看五个视角和重新加载的完整流程。部分带 live 的脚本会启动本机软件或调用外部服务，请先阅读手册。

## 授权状态

自有代码的许可证待定。组件来源、保留的许可文本以及发布前的核对项见[第三方组件说明](THIRD_PARTY.md)。
