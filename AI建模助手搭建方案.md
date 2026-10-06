# AI 建模助手搭建方案

> 历史架构方案，保留为长期路线参考。当前实现是 Adify（Electron + React + Node.js 桥接）直接调用 Rhino / Blender 工具；未实现下文的独立 CadQuery/OpenCascade 内核与统一特征重建系统。实际能力与 macOS / Windows 启动方式以 [Adify 文档](Adify/README.md)为准。

## 目标

搭建一个本地运行的 AI 建模助手。用户通过中文描述、尺寸表、草图或工程图提出需求，系统将需求转换成结构化建模指令，再调用 Rhino、Blender、AutoCAD 和 SolidWorks 完成建模。

核心原则：尽量调用各软件的脚本或 API，不依赖 AI 模拟鼠标点击。

## 总体架构

```text
中文需求 / 草图 / 尺寸表
          ↓
     AI 任务规划器
          ↓
  中立参数化模型（零件、草图、约束、特征）
          ↓
 ┌────────┬─────────┬──────────┬────────────┐
 Rhino    Blender   AutoCAD    SolidWorks
 Python   Python    .NET/API   宏/.NET API
          ↓
 STEP / IGES / STL / 3MF / DXF / 原生工程文件
```

建议第一版只接入 Rhino 和 Blender，稳定后再增加 SolidWorks 和 AutoCAD。

## 推荐技术路线

### 1. 控制界面

- 网页聊天界面，或者本地桌面应用。
- 支持输入自然语言、关键尺寸和材料/制造要求。
- 后续可以增加草图、照片、PDF 工程图上传。

### 2. AI 规划层

- 把中文需求转换成受约束的 JSON 指令。
- 不允许 AI 不经检查就生成并执行任意代码。
- 对单位、尺寸、特征依赖和对象名称进行验证。
- 执行失败时，返回明确的错误和可修改参数。

### 3. 几何内核

推荐使用：

- CadQuery：适合 Python 参数化机械建模。
- OpenCascade：提供更底层的实体与曲面几何能力。

几何内核负责生成可靠的基准实体，并输出 STEP、STL 等通用格式。

### 4. 软件执行器

为每款建模软件编写独立执行器：

```text
RhinoExecutor
BlenderExecutor
AutoCADExecutor
SolidWorksExecutor
```

各软件推荐接口：

- Rhino：RhinoCommon、Rhino Python、Grasshopper；无界面运算可研究 Rhino.Compute。
- Blender：`bpy` 和 Geometry Nodes，适合网格、程序化场景、造型和渲染。
- AutoCAD：AutoLISP 或 .NET API，适合二维施工图、图层、块和标注。
- SolidWorks：SolidWorks API、C# 插件或 VBA 宏，适合机械特征、装配体和工程图。

## 中间指令格式示例

用户要求：

> 创建一个 100 × 60 × 20 mm 的盒体，在四角开直径 8 mm 的通孔，所有外边倒圆 3 mm。

AI 转换后的指令：

```json
{
  "document": {
    "units": "mm"
  },
  "operations": [
    {
      "type": "box",
      "id": "body",
      "size": [100, 60, 20]
    },
    {
      "type": "hole",
      "target": "body",
      "diameter": 8,
      "depth": 20,
      "positions": [
        [10, 10],
        [90, 10],
        [10, 50],
        [90, 50]
      ]
    },
    {
      "type": "fillet",
      "target": "body",
      "radius": 3
    }
  ]
}
```

AI 只决定“做什么”，执行器负责确定“如何在对应软件中完成”。这样更容易控制安全性、尺寸精度和软件兼容性。

## 文件格式选择

- STEP：CAD 软件之间交换实体的首选格式。
- IGES：可用于交换曲面，但通常优先考虑 STEP。
- DXF：二维图纸、轮廓和激光切割数据。
- 3MF：3D 打印，通常比 STL 携带的信息更丰富。
- STL：用于打印或网格输出，不适合在 CAD 软件之间反复传递可编辑模型。
- 原生格式：在需要保留完整建模历史、约束或装配信息时使用。

## 第一版 MVP

建议使用以下技术组合：

```text
Python + FastAPI
CadQuery / OpenCascade
Rhino Python
Blender bpy
JSON 参数化指令
STEP / DXF / 3MF
```

第一版工作流程：

1. 用户输入中文建模要求。
2. AI 将需求转换成受约束的 JSON。
3. 系统验证单位、参数、操作类型和特征依赖。
4. CadQuery/OpenCascade 创建基准实体。
5. 自动导出 STEP 和 STL/3MF。
6. Rhino 或 Blender 插件读取同一份 JSON，重建或导入模型。
7. 系统生成截图并检查轮廓、尺寸、孔位和封闭性。
8. 用户通过自然语言修改参数，例如“高度改成 25 mm”。
9. 系统只更新相关参数并重新生成，而不是重新猜测全部建模过程。

## 开发阶段

### 阶段一：参数化建模核心

- 定义 JSON Schema。
- 支持盒体、圆柱、草图、拉伸、旋转、布尔运算、孔、圆角和倒角。
- 接入 CadQuery/OpenCascade。
- 支持 STEP、STL/3MF 和 DXF 导出。
- 建立尺寸与几何有效性测试。

### 阶段二：Rhino 和 Blender

- 编写 Rhino Python 执行器。
- 编写 Blender `bpy` 执行器。
- 建立对象 ID 与建模特征之间的映射。
- 支持模型预览、截图和错误反馈。

### 阶段三：SolidWorks 和 AutoCAD

- 使用 C# 接入 SolidWorks API。
- 支持草图约束、拉伸、切除、孔、圆角和装配关系。
- 使用 AutoCAD .NET API 或 AutoLISP 生成二维图纸。
- 增加工程图、标注、图层、块和 BOM 能力。

### 阶段四：视觉输入与制造检查

- 从草图、照片或 PDF 工程图提取尺寸和结构。
- 检查封闭实体、非流形网格、薄壁和装配干涉。
- 加入 CNC 刀具半径、注塑拔模角和 3D 打印最小壁厚规则。
- 自动生成工程图和材料清单。

## 安全与可靠性

- 只允许执行白名单内的建模操作。
- JSON 必须先通过 Schema 验证。
- 对尺寸范围、单位和对象引用进行检查。
- 在修改已有项目之前自动保存版本或副本。
- 危险或无法撤销的操作需要人工确认。
- 将每次输入、生成指令、执行结果和错误写入日志。
- 每次建模后检查实体是否封闭、体积是否合理以及是否存在自相交。

## 推荐的项目结构

```text
ai-modeling-assistant/
├─ app/
│  ├─ api/                  # FastAPI 接口
│  ├─ planner/              # 自然语言转建模计划
│  ├─ schema/               # JSON Schema 和数据模型
│  ├─ geometry/             # CadQuery/OpenCascade 核心
│  ├─ validators/           # 参数与几何检查
│  └─ exporters/            # STEP、DXF、3MF 等导出
├─ integrations/
│  ├─ rhino/
│  ├─ blender/
│  ├─ autocad/
│  └─ solidworks/
├─ tests/
│  ├─ geometry/
│  └─ integrations/
├─ examples/
├─ output/
└─ README.md
```

## 实施建议

先实现少量但可靠的机械特征，不要一开始追求所有自由曲面和复杂装配。优先完成“自然语言修改参数后可稳定重建”的闭环，再逐步增加软件集成和视觉输入。

SolidWorks 建议放在第二或第三阶段。它的参数化特征和装配能力很强，但 API、版本兼容和授权环境会增加第一版的复杂度。
