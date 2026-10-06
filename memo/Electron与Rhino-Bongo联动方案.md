# Electron 与 Rhino / Bongo 联动方案

> 历史规划文档。Rhino / Blender 建模执行与预览同步已在 Adify 实现；Bongo 时间轴、关键帧、IK 和动画同步仍未实现。实际启动与平台支持见 [Adify 文档](../Adify/README.md)。下文的 Bongo 架构与示例是规划，不代表当前能力。

## 1. 目标

让 Electron 建模控制台不只是读取和展示 Rhino 模型，还能与 Rhino、Bongo 双向联动：

- Electron 可以播放、暂停和定位 Bongo 动画时间轴。
- Rhino/Bongo 中的模型运动可以实时同步到 Electron 主视窗和三个子视窗。
- 用户可以用中文空间语言控制零件和机构运动。
- Rhino 中的修改可以反馈到 Electron，避免两个界面的模型状态不一致。

## 2. 实现状态（2026-10 更新）

当前 Electron 原型已经能够：

- 从 当前模型库目录（源码模式默认 `sarva-bhava/models/`） 自动读取 `.3dm` 模型。
- 在主视窗和三个子视窗中显示同一个模型。
- 旋转、缩放并切换观察视角。
- 检测 RhinoMCP 的本地端口 `1999` 是否在线。
- 接收空间语言指令，并将任务加入本地安全队列。

当前尚未实现：

- 向 Rhino 或 Bongo 实际发送动画控制命令。
- 读取 Bongo 的时间轴、关键帧和 IK 计算结果。
- 接收 Rhino 中各零件的实时变换矩阵。
- 在 Electron 中播放 `.3dm` 内的 Bongo 动画。

Adify 现有 Rhino / Blender 桥接可以真正执行建模任务，并保存文件和同步预览。此处规划的 Bongo 动画控制链路尚未接入。

## 3. 官方挖掘机模型如何运动

这个挖掘机不是通过三角网格形变运动，而是由多个刚性零件组成机械层级。

本地 `Excavator.3dm` 中与运动有关的主要对象包括：

- `arm_A`：主臂。
- `arm_B`：斗杆。
- `bucket`：铲斗。
- `axle_A`、`axle_B`、`axle_bucket`：机构转轴。
- `cilinder_A`、`cilinder_B`、`cilinder_C`：液压缸筒。
- `plunger_A`、`plunger_B`、`plunger_C`：液压活塞杆。
- `track`：铲斗目标运动轨迹。
- `chassis`、`trunk`、`wheel`：底盘、车身和车轮。

Bongo 使用以下方式产生运动：

1. 将动臂、斗杆、铲斗组织为父子机构。
2. 在连接位置建立铰链，只允许零件绕指定轴旋转。
3. 让铲斗目标点沿 `track` 曲线运动。
4. 使用反向运动学（IK）求解每一帧的关节角度。
5. 根据关节位置同步计算液压缸和活塞杆的伸缩。
6. 使用时间轴关键帧控制挖掘、抬升和回收过程。

官方资料：

- Bongo IK：https://www.rhino3d.com/plugins/bongo/docs/tutorials/inverse-kinematics/
- Bongo 基础工作方式：https://www.rhino3d.com/plugins/bongo/docs/guides/getting-started/
- 挖掘机示例讨论：https://discourse.mcneel.com/t/bongo-excavator-animation/150049

## 4. 推荐联动架构

```text
Electron 建模控制台
  ├─ 播放 / 暂停
  ├─ 时间轴与当前帧
  ├─ 零件参数
  └─ 中文空间指令
          ↕
本地桥接服务
  ├─ 指令校验
  ├─ 状态与任务队列
  ├─ WebSocket 实时同步
  └─ 对象名称与 ID 映射
          ↕
Rhino 本地适配器
  ├─ Rhino 文档和对象访问
  ├─ Bongo 时间轴控制
  ├─ 零件变换矩阵采集
  └─ Rhino 命令执行
          ↕
Rhino + Bongo
```

## 5. 需要交换的数据

### Electron 发送给 Rhino

```json
{
  "type": "animation.setFrame",
  "model": "Excavator.3dm",
  "frame": 42
}
```

```json
{
  "type": "mechanism.command",
  "command": "将动臂抬高 15 度，并保持铲斗水平",
  "targets": ["arm_A", "arm_B", "bucket"],
  "safeMode": true
}
```

### Rhino 返回给 Electron

```json
{
  "type": "animation.state",
  "frame": 42,
  "playing": true,
  "objects": [
    {
      "name": "arm_A",
      "matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    }
  ]
}
```

每个对象使用稳定的 Rhino 对象 ID 作为主键，对象名称只用于界面显示和自然语言匹配。

## 6. 分阶段实现

### 第一阶段：Electron 内部运动原型

- 在 Three.js 中识别 `arm_A`、`arm_B`、`bucket` 和液压组件。
- 为主要转轴建立 pivot。
- 添加播放、暂停和时间轴控件。
- 在 Electron 内实现简化的挖掘动作。
- 主视窗和三个子视窗共享同一套机构状态。

这一阶段不依赖 Rhino/Bongo 在线，适合先验证交互和空间语言。

### 第二阶段：Electron → Rhino

- 扩展本地桥接服务，使任务不再停留在 `staged`。
- 通过 Rhino 本地适配器执行经过校验的命令。
- 支持打开模型、选择对象、设置时间轴位置和播放动画。
- 所有修改保留撤销入口，并继续使用安全模式。

### 第三阶段：Rhino → Electron

- 建立 WebSocket 状态通道。
- Rhino 在时间轴变化或对象变换后发送最新状态。
- Electron 根据 Rhino 对象 ID 更新对应 Three.js 对象矩阵。
- 增加连接中断、自动重连和模型版本不一致提示。

### 第四阶段：空间语言驱动机构

- 将中文指令解析为对象、方向、角度、距离和约束。
- 先生成可确认的动作预览。
- 用户确认后再发送给 Rhino/Bongo 执行。
- 支持“应用”“放弃”“撤销”和动作差异比较。

## 7. 建议优先实现的控制

- 播放 / 暂停。
- 回到起点。
- 时间轴拖动。
- 动臂角度。
- 斗杆角度。
- 铲斗角度。
- 平台回转角度。
- 播放速度。
- 循环播放。
- Rhino/Bongo 连接状态。

## 8. 空间语言示例

- “将动臂向上抬高 15 度。”
- “保持铲斗水平，让斗杆向外伸展。”
- “让铲斗沿当前轨迹向下挖掘 600 毫米。”
- “把平台向左旋转 30 度，然后开始挖掘动作。”
- “播放到铲斗最低的位置并暂停。”
- “保持主臂不动，只收回斗杆和铲斗。”

## 9. 风险与注意事项

- Three.js 的 Rhino 加载器主要读取几何，不会自动解释 Bongo 插件动画数据。
- Bongo 的 IK 计算应优先留在 Rhino/Bongo 内执行，Electron 负责控制和展示结果。
- 对象名称可能被用户修改，正式联动必须使用 Rhino 对象 ID。
- 高频同步应发送变换矩阵，而不是反复传输整个 `.3dm` 文件。
- Electron 与 Rhino 同时修改模型时，需要定义状态所有权，避免循环更新。
- 在执行自然语言生成的几何或动画命令前，应显示预览并要求用户确认。

## 10. 建议结论

建议先完成 Electron 内部的挖掘机运动和时间轴，再接入 Rhino/Bongo 双向同步。这样可以先确定界面的交互方式、对象映射和空间语言格式，同时降低调试 Rhino 插件时的复杂度。
