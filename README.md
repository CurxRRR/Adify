# Adify · 万物生 Sarva Bhava

Adify 是用于整理设计参考和编辑模型的本地桌面应用。可以在画布上连接文字、图像和视频帧，也可以将模型卡片切换到自由视角与四视图。当前界面提供 Interface Design、Architecture Design、Game Design 和 Wearable Design 四种模式。

## 快速开始

建议使用 Node.js 24 和 npm。请在仓库根目录进入 Adify 子目录。

~~~sh
cd Adify
npm ci
npm run electron:dev
~~~

Windows PowerShell 若限制脚本执行，可使用 `npm.cmd`。首次安装和启动需要联网下载 Electron、依赖与手势识别模型。预览所需的 rhino3dm 文件从已安装的 npm 包准备。启动后可直接浏览画布和管理模型，不配置 AI 也可使用这些功能。

## 按需启用

| 功能 | 准备方式 |
| --- | --- |
| 图文生成与辅助建模 | 将仓库根目录的 `.env.example` 复制为 `.env.local`，填写服务地址、密钥和模型。发送指令前确认相关文字、图片或视频帧允许交给该服务。 |
| Blender | 安装本地 Blender，必要时指定 `BLENDER_EXE`。应用自带桥接脚本。 |
| Rhino | 安装 Rhino，准备 rhinomcp/server 的 Python 服务与 rhinomcp/plugin 的 C# 插件。详见[安装说明](Adify/README.md)。 |
| 精确实体建模 | 安装 uv 后在 Adify/ 运行 `npm run brep:setup`，再运行 `npm run brep:check`。内核作为 Python 依赖安装。 |
| 摄像头手势 | 参阅[手势控制](Adify/GESTURES.md)。 |

模型保存在源码仓库根目录的 `models/`，桌面会话使用系统应用数据目录下的 `Adify Workspace`。开始建模前请备份重要工程，优先在副本上验证操作。AutoCAD 和 SolidWorks 目前只输出方案。

## 开发与测试

在 Adify/ 下运行以下命令。

~~~sh
npm test
npm run lint
npx tsc --noEmit
npm run electron:renderer
npm run electron:smoke
npm run interface:check
~~~

准备好 BRep 环境后可追加 `npm run canvas:check`。完整操作见[桌面应用手册](Adify/README.md)。部分带 live 的脚本会启动本机软件或调用外部服务，运行前请阅读脚本说明。

## 授权状态

自有代码的许可证尚待确定。保留了 RhinoMCP 的上游许可证，详见[第三方组件说明](THIRD_PARTY.md)。
