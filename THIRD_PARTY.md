# Adify 的第三方组件

仓库根目录的 [MIT + NO CLAUDE（MITNC-1.0）](./LICENSE) 适用于 Adify 自有代码和原创内容。下列第三方组件仍按各自的许可证授权，不对上游作品追加限制。

## RhinoMCP

`rhinomcp/` 来自 [jingcheng-chen/rhinomcp](https://github.com/jingcheng-chen/rhinomcp)。保留[MIT 许可证和署名](rhinomcp/LICENSE)，随库维护经过本地修改的 Python 服务、C# 插件和协议定义。依赖见 [pyproject.toml](rhinomcp/server/pyproject.toml) 与 [uv.lock](rhinomcp/server/uv.lock)。

本副本省略上游实验、测试集、参考源码目录及 API 说明正文。RhinoScript 索引保留 26 个模块、899 个函数的名称和签名，说明和示例字段为空。使用时以[本地安装说明](rhinomcp/README.zh-CN.md)为准。

## Blender MCP

[Blender 运行时](bridge/blender-runtime.py)的 `get_scene_info` 参考并适配了本仓库历史快照 `736a302` 中的 `blender-mcp-main` 1.9.1 接口，保留该版本的 [MIT 许可证与 Siddharth Ahuja 署名](licenses/blender-mcp/LICENSE)。该声明仅针对采用的历史版本。[上游项目](https://github.com/ahujasid/mcp-for-blender)有自己的版本和授权条款。

Adify 通过[自带的工具接口](bridge/blender-mcp.mjs)读取场景名称、对象与材质数量，以及最多十个对象的名称、类型和位置。仓库没有附带 Blender 程序、独立的上游服务、遥测或第三方素材下载器。

## USD BRep

[内核依赖](bridge/brep-requirements.txt)固定为 [usd-brep 1.0.1](https://pypi.org/project/usd-brep/1.0.1/)，由 `npm run brep:setup` 安装。仓库保留 [Adify 的 Python 适配代码](bridge/brep-runtime.py)，不随源码分发内核二进制文件或旧 Git 子模块。

[NVIDIA 上游源码](https://github.com/NVIDIA-Omniverse/usd-brep)列出 Apache-2.0，所用 Python 发行包还列出 LicenseRef-TOST-1.0、BSD-2-Clause、BSD-3-Clause、MIT 和 BSL-1.0。分发前应核对该发行包内的 `LICENSE` 和 `THIRD_PARTY_NOTICES.md`，尤其是原生库及其再分发条款。

## 桌面与浏览器组件

Electron、React、Three.js、rhino3dm、MediaPipe 等依赖记录在 [package-lock.json](package-lock.json)。[资源准备脚本](scripts/prepare-gestures.mjs)负责准备手势运行时、模型和 rhino3dm 浏览器组件。来源与校验方式见该脚本和[手势控制](GESTURES.md)。

## 发布前核对

再分发 Adify 时请保留根目录的许可声明与第 2 条限制，以及适用的第三方许可和署名。分发安装包时请核对图标、API 索引、随包模型、运行时和二进制依赖的授权范围。不要把工作目录中的密钥、备份或用户工程打入源码包。
