# 形研工作台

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
cd C:\Users\ignis\Desktop\thaumiel\alive-version-0912\modeling-control-center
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

## 本机软件桥接

Electron 主进程会检测以下本机端口：

- Rhino MCP：`127.0.0.1:1999`
- Blender MCP：`127.0.0.1:9876`
- AutoCAD、SolidWorks：当前显示为等待适配器。

AI 原型只会把已确认的描述写入本机安全任务队列，不会执行任意脚本。后续应增加受约束的 AI 规划器，把自然语言转换成参数化操作，再分发给各软件适配器。

环境变量：

```text
MODELING_BRIDGE_PORT=8765
RHINO_MCP_PORT=1999
BLENDER_MCP_PORT=9876
```
