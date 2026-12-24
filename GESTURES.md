# 摄像头手势控制

接入项目：[Google MediaPipe](https://github.com/google-ai-edge/mediapipe)，使用
`@mediapipe/tasks-vision`（Apache-2.0）及官方 Gesture Recognizer float16 v1 模型。
[官方 Web 文档](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer/web_js)。
运行时资源由官方 npm 包复制，模型从 Google 官方版本化地址下载；没有复制第三方应用代码。

## 使用

在三维建模工作台右上角打开“设置”，选择“手势控制”，再点击“开启摄像头”。允许摄像头权限后，将一只手放入画面。

| 手势 | 操作 |
| --- | --- |
| 张开手掌并移动 | 旋转主预览 |
| 拇指向上 | 放大 |
| 拇指向下 | 缩小 |
| 握拳或移出画面 | 停止 |

手势置信度须达到 70%，保持约 250 毫秒后生效。右下角显示镜像画面、手部关键点和识别结果。
“停止摄像头”、关闭窗口或 Escape 都会释放摄像头。页面进入后台时暂停采样。
支持已导入的模型以及 Rhino / Blender 实时主预览，不向外部软件发送建模命令。

## 资源与运行

`npm ci` 后运行 `npm run gestures:prepare` 准备本地资源。`dev`、`local`、
`electron:dev`、`electron:renderer` 和 `build` 会自动执行准备步骤。
首次需联网下载约 8 MB 模型，生成到忽略的 `public/gesture-runtime/`；后续复用。
需要代理的环境可使用支持环境代理的 Node 版本执行
`node --use-env-proxy scripts/prepare-gestures.mjs`。
构建时资源一同复制到桌面安装包；运行识别不需要联网，不录制、不上传视频，不请求麦克风。

识别在 classic Web Worker 内运行，以约 12 FPS 采样且最多保留一个待处理帧。
摄像头拒绝、缺失、断开或引擎加载失败时显示错误，可以重试。
macOS 安装包声明了摄像头使用用途；操作系统仍可能要求在隐私设置中允许应用访问。
浏览器版本应使用 localhost 或 HTTPS。

## 验证

`npm test` 包含防抖、低置信度、丢失跟踪和缩放步长测试。
构建后，用 Electron 运行 `scripts/gesture-smoke.mjs` 可通过模拟摄像头验证本地模型加载和资源释放；
该测试不打开真实摄像头，实际识别效果仍需真人在摄像头前验证。
