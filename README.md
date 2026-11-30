<div align="center">

# PLANA ALIVE

### 让普拉娜走进你的日常

桌面陪伴 · 语音对话 · 双人互动 · 直播弹幕

![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square)
![Android](https://img.shields.io/badge/Android-8.0%2B-3DDC84?style=flat-square)
![Desktop version](https://img.shields.io/badge/Windows-v0.4.0--alpha.4-8B7CF8?style=flat-square)
![Android version](https://img.shields.io/badge/Android-v0.2.1-67C9C1?style=flat-square)

[功能介绍](#功能介绍) · [开始使用](#开始使用) · [开发指南](#开发指南) · [更新与反馈](#更新与反馈)

</div>

---

**PLANA ALIVE** 是一个面向 Windows 与 Android 的 AI 角色陪伴项目。普拉娜可以在桌面上与你聊天、逐句回应并播放语音，通过表情、嘴型和动作表达当前情绪。

你可以把她放在屏幕一角，调整成喜欢的大小；也可以开启阿罗娜的独立窗口，让两人一起陪伴工作、学习或直播。

## 功能介绍

| 功能 | 体验 |
| :--- | :--- |
| **语音对话** | 回复按句显示和播放，字幕与嘴型配合语音推进。 |
| **角色表现** | 根据语境调整表情、光环、嘴型和动作，支持鼠标跟随与摸头互动。 |
| **双人陪伴** | Windows 上普拉娜与阿罗娜各用独立透明窗口，可分别拖动、缩放并保存布局。 |
| **随机闲聊** | 可选两人主动接话；手动对话与直播优先，连续未获回应后安静等待。 |
| **直播模式** | Windows 支持哔哩哔哩直播弹幕抽样回复，可选择允许读取画面。 |
| **本机助手** | 可选基础查询与操作能力；Windows 与 Android 按各自平台提供支持。 |
| **主动陪伴** | 可选环境感知和主动问话，支持频率、冷却与暂停设置。 |
| **自定义 API** | 可切换自己的文本 API、模型与 Key，语音沿用兼容云端服务。 |
| **个性化设置** | 调整窗口、角色大小、字幕、画质和互动方式；Windows 设置支持搜索。 |
| **更新与反馈** | 检查版本与公告，提交使用反馈，符合条件的小补丁可静默安装。 |

> 两个平台的能力有所不同：双人窗口、直播模式和 EXE 补丁更新属于 Windows 功能。阿罗娜目前共用普拉娜音色。

## 开始使用

### Windows

新版 Windows 预览采用 **Rust + Tauri 2 + React**，提供通透玻璃界面、独立角色窗口、视觉描述、直播姬弹幕文本读取和可视化更新。开发与构建见 [新版 Windows 指南](desktop-next/README.md)。旧版 Electron 客户端继续保留。

使用打包后的 **`PlanaAlive-0.4.0-alpha.4.exe`**，双击运行即可。

1. 右键角色或托盘图标，打开消息与设置面板。
2. 靠近角色调出输入框，输入文字后按回车发送。
3. 在“双人陪伴”中开启阿罗娜，分别调整两人的位置和大小。
4. 按需开启本机助手、主动陪伴或直播模式。

角色布局和偏好会自动保存。详细操作见 [Windows 使用说明](docs/windows-client.md)。

### Android

安卓测试版支持 **Android 8.0 及以上**，提供应用内对话、悬浮角色、语音播放、日志上传及可选手机助手。

悬浮显示、通知及环境感知按功能需要申请系统权限。安装和构建说明见 [Android 使用说明](android/README.md)。

## 开发指南

本仓库提供 Windows 与 Android 客户端源码。聊天、语音、反馈与更新需要兼容的云端服务。

### 环境要求

| 目标 | 环境 |
| :--- | :--- |
| Windows 开发 | Windows 10/11 x64、Node.js 22.13+、npm |
| Android 构建 | Node.js、JDK 17+、Android SDK Platform 35、Build Tools 35.0.0 |

在已配置运行环境的项目中执行：

```powershell
# 安装桌面依赖
npm run setup

# 准备客户端并启动
npm run prepare-ui
npm start

# 构建 Windows 单文件 EXE
npm run build

# 运行客户端测试
npm test
```

Windows 构建产物位于 `desktop/release/0.3.8/portable/`。安卓构建步骤见 [android/README.md](android/README.md)。

### 项目结构

```text
PLANA ALIVE
├── desktop/       Windows 窗口、设置、互动与构建
├── android/       Android 应用、悬浮服务与手机交互
├── public/        共享渲染、音频、字幕和对话逻辑
├── prompts/       内置角色提示词
├── docs/          功能说明与接口文档
└── test/          共享客户端测试
```

<details>
<summary><strong>云端对接与测试说明</strong></summary>

Windows 服务入口配置位于 `desktop/main.cjs` 的 `CLOUD` 常量；自定义文本 API 也可在软件设置中配置。自己的文本接口仍需配合兼容云端完成语音与协议处理。

客户端使用状态与事件、聊天、TTS、反馈和更新接口。协议说明见 [对话协议](docs/chat-protocol.md)，本机能力见 [桌面助手说明](docs/desktop-agent.md)。

`npm test` 检查共享客户端与桌面单元测试；其中两项需要完整服务端的整合测试在此仓库明确跳过。部分 Electron 集成检查需要完成本地环境配置，连接实际云端的检查会产生服务请求。

</details>

## 更新与反馈

- **`main`**：同步当前客户端源码，便于浏览和获取。
- **`Pre-Release`**：持续迭代和功能更新。
- **版本规则**：如 `0.3.8.018`，末尾三位表示小补丁序号。
- **客户端更新**：启动时检查版本与公告；更新包验证签名和 SHA256，符合条件的小补丁静默安装。
- **反馈流程**：软件内提交 → 云端分析与总结 → 管理员审核 → 采纳项进入更新队列。

目前尚未授予开源许可证（`UNLICENSED`）。

---

<div align="center">

**老师，今天也请多关照。**

</div>
