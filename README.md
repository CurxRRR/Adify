# sarva-bhava

本地 AI 建模助手工作区，核心应用为 **Adify**。通过自然语言和图像参考驱动 Rhino / Blender，管理模型资产并同步几何预览。

| 目录 | 内容 |
| --- | --- |
| `Adify/` | Electron + React/TypeScript 桌面应用、建模代理及本机桥接 |
| `rhinomcp/` | Rhino Python MCP 服务、C# 插件和建模评估实验（基于 jingcheng-chen/rhinomcp，含本地修改） |
| `blender-mcp-main/` | 独立上游 Blender MCP 项目（基于 ahujasid/blender-mcp）；Adify 使用自己的 Blender 运行时 |
| `models-examples/` | 随仓库保存的示例模型，可从 Adify 导入 |
| `models/` | 源码模式默认本地模型库，运行时创建，git 忽略 |
| `memo/` | 历史方案与后续功能规划 |

## 启动

需要 Node.js >=22.13，在 `Adify/` 执行：

```sh
npm ci
npm run electron:dev
```

将根目录 `.env.example` 复制为 `.env.local` 并填写 AI 配置；配置文件已被 git 忽略。Rhino / Blender 需单独安装，Rhino 还需安装 Python 服务和 C# 插件。

完整的 **macOS / Windows 安装、配置路径、打包与验证说明**见 [Adify/README.md](Adify/README.md)。

2026-10-06 已在 Apple Silicon Mac 完成 Blender 与 Rhino 真实建模、预览和保存联调，全项目 lint 与类型检查通过；详细验证范围和复现命令见上述文档。

当前已有 Rhino/Blender 执行链路；AutoCAD/SolidWorks 仅生成方案。Bongo 控制和独立参数化几何内核仍为规划项。[AI 建模助手搭建方案](AI建模助手搭建方案.md)描述长期方向，不是当前实现清单。
