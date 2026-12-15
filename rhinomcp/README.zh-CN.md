# 在 Adify 中使用 RhinoMCP

Adify 通过标准输入输出启动本地 [Python 服务](server/)，服务再连接 Rhino 中的 [C# 插件](plugin/)。两端共用 [JSON 协议定义](contracts/)。首次接入请使用空白测试文档。

## 准备环境

安装并激活 Rhino 8，准备 [uv](https://docs.astral.sh/uv/getting-started/installation/) 与 [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)。以下命令从 Adify 仓库根目录运行。

~~~sh
npm run rhino:setup
npm run rhino:build
~~~

第一条命令按锁文件安装 Python 服务及参数校验依赖，第二条编译插件，不会自动注册到 Rhino。

## 注册插件

- **Windows** 在文件管理器中打开 `rhinomcp/plugin/bin/Release/net8.0/`。保留整个输出目录和依赖，把目录里的 `rhinomcp.rhp` 拖入运行中的 Rhino 视窗，按提示注册。需要移动插件时要一起复制旁边的 DLL。
- **macOS** 关闭 Rhino，在 `rhinomcp/plugin/` 中运行 `bash install.sh`。脚本会重新构建并同步到用户插件目录，清理该目标目录中的旧文件。首次安装时，根据脚本输出拖入生成的 `.rhp` 注册。

更新插件后重启 Rhino。打开空白文档并执行 `mcpstart`，确认插件启动。默认连接地址为 `127.0.0.1:1999`。如插件使用其他端口，请同步调整根目录 `.env.local` 中的 `RHINO_MCP_PORT` 并重启 Adify。

## 验证与排查

1. 在根目录运行 `npm run integrations:check`。它启动 Python 服务、读取工具清单，并检查 Rhino 应用路径。
2. 若提示服务未安装，请检查 `rhinomcp/server/.venv/` 或配置 `RHINO_MCP_SERVER_DIRECTORY` 和 `RHINO_MCP_PYTHON` 的绝对路径。若只找不到应用，设置 `RHINO_EXE`。
3. 若能发现工具但文档未连接，请确认目标文档已运行 `mcpstart`。文档读写和保存验证见[桌面手册](../GUIDE.md#构建和验证)。

本目录包含 [RhinoMCP](https://github.com/jingcheng-chen/rhinomcp) 的本地修改版，保留[上游许可证](LICENSE)。组件范围与删减内容见[第三方说明](../THIRD_PARTY.md)。
