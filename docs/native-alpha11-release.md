# 原生 alpha.11：视觉修复与自动小补丁

版本：0.4.0-alpha.11。2026-12-03（北京时间）发布到现有 Pre-Release 更新通道。

本版包含窗口截图 PrintWindow 兼容重试、窗口来源一致性修复，以及视觉返回、摘要校验、文本请求的关联诊断。实际红蓝测试图已完成视觉服务 HTTP 200、摘要嵌入本地文本提示词、云端回复 HTTP 200 的验证。测试没有读取真实桌面。未知的原截图失败目标窗口尚无法复现，不能保证所有 GPU 或受保护窗口均可捕获。

## 更新行为

默认开启“启动与更新 → 自动安装小补丁”。仅对服务端签名允许、当前版本和程序 SHA256 完全匹配、同一 0.4.0 发布线、比完整包更小且下载大小不超过 8 MiB 的补丁自动安装。对话、输入、直播或授权确认期间等待；安装时阻止新对话，失败后保留原程序并至少等待十分钟再重试。完整包和较大补丁仍手动确认，可关闭自动安装。

新增 gzip 补丁，签名包含压缩文件真实大小和 SHA256；下载后校验压缩文件，再有界解压并校验原补丁，最后校验合成程序。继续提供 schema 2 JSON 补丁供 alpha.9 安装。alpha.9 必须手动升级一次，随后才能识别 gzip 和自动小补丁策略。本次未自动替换正在运行的 alpha.9。

补丁生成器尝试 128–4096 字节匹配块，挑选兼容且不超过 10,000 条指令的最小 JSON。原补丁约 13.4 MB 是真实文件体积；旧界面还将 MiB 错标为 MB。新版按实际选中的下载文件显示 KiB/MiB，按钮悬停显示精确字节；管理页区分原生完整包、原生补丁和旧版文件大小。

## 文件与校验

- 完整 EXE：14,005,760 字节（13.36 MiB）；SHA256 `541efd91f52f86e888a793d32b2d5984882ac3cd8ae4e2aafadaf60a2b0375f7`。
- alpha.9 兼容补丁：11,572,900 字节（11.04 MiB）；SHA256 `b9798b6f73f0781e137e86df3a53f7c7952a28c33487dd52f355f1bfff80fb9a`。
- gzip 压缩补丁：3,936,266 字节（3.75 MiB）；SHA256 `f6c7d5944083bf28d300b3dc8889e6e8f755c19c794162ff200f099faf0f48dd`。

从 alpha.9 重建 alpha.11 使用 5,696 条指令，逐字节一致。文件位于 `desktop-next/release/`。

## 验证与部署

43 项前端及共享视觉测试、33 项 Rust 测试、3 项发布与补丁测试全部通过；TypeScript/Vite 与 Rust release 构建通过，仅有已有 dead-code 警告。原生测试包括自建红蓝窗口的真实捕获。自动更新的条件和失败重试已经自动化测试；未在用户的运行进程中执行重启升级。

证据：`output/vision-repair-20261203/alpha11-artifacts.json`、`live-pipeline-recheck.json`，公网签名与完整包/补丁下载核验保存在 `alpha11-publication.json`。

服务端仅部署 `releases.mjs` 与管理页 `admin/releases.js`，保留旧版发布信息和原公告。备份路径 `C:/PLANA_ALIVE_CLOUD/backups/native-compact-20261203-235648/`。恢复该目录的 `release.json`、`releases.mjs` 和 `releases.js` 至原位置后重启 `PLANA_ALIVE_gateway` 即可回退发布。原先第一次部署的健康检查误用了 43199 管理端口，触发自动回滚；修正为公网服务端口 80 后重新发布成功。

复核命令：

```powershell
node deploy/verify-native-release.mjs desktop-next/release/PlanaAlive-0.4.0-alpha.9-Next.exe desktop-next/release/PlanaAlive-0.4.0-alpha.11-Next.exe desktop-next/release/PlanaAlive-0.4.0-alpha.9-to-0.4.0-alpha.11-Next.patch.json
node deploy/check-native-publication.mjs
```

公网复核遵循服务器每分钟三次更新下载请求的现有限流，收到 429 后按 Retry-After 等待。
