# 第三方组件说明

- `rhinomcp/` 基于 [jingcheng-chen/rhinomcp](https://github.com/jingcheng-chen/rhinomcp)，保留了[上游 MIT 许可证及署名](rhinomcp/LICENSE)。本版本包含本地修改的服务端、C# 插件与接口约定。已省略上游实验、测试集、参考源码目录及 API 说明正文。RhinoScript 查询保留 26 个模块、899 个函数的名称和签名，说明与示例字段为空。安装文档中的上游功能描述以实际包含的文件为准。
- Adify 的 Blender 运行时位于 `Adify/bridge/`，需单独安装 Blender。仓库不附独立 Blender MCP 项目、示例模型、用户工程或 USD BRep 子模块。
- Electron、React、Three.js、rhino3dm、MediaPipe 等依赖记录在 `Adify/package-lock.json`。手势运行时、模型和 rhino3dm 浏览器组件由 `Adify/scripts/prepare-gestures.mjs` 准备。具体来源与模型校验见该脚本及 [GESTURES.md](Adify/GESTURES.md)。
- BRep 使用 `Adify/bridge/brep-requirements.txt` 中列出的 Python 包，Rhino 服务依赖见 `rhinomcp/server/pyproject.toml` 和 uv.lock。

发布源码前请核实本地改动的来源、图标与 API 索引的授权。分发安装包还要核对随包文件、模型、运行时和依赖各自的许可证与署名要求。
