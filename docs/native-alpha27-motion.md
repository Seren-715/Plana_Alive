# Native alpha27 — 普拉娜启动动画

2026-12-07，基于 alpha26。

- 普拉娜 Q 版头像采用用户指定的阿罗娜头像作为画风参考；原版普拉娜立绘只提供角色特征。普通与开心表情共享轮廓，仅切换眼睛和嘴部，脸部纵向缩短约 20%。
- 光环改为普拉娜的分段洋红椭圆，完成时保留同一角色配色。
- 联邦学生会标志直接提取自用户提供的标志画册页。此前把城市剪影误认成花环的近似图案已移除。外层保留 PV 盾框，宽度从 216px 增至最大 302px。
- 深色采用现有软件背景的黑蓝、灰紫与低饱和洋红；浅色保留原先蓝白调。
- 按本地 PV 抽帧拆分连接、清空、完成、清空、徽记、离场六段，使用带缺口的双层扫描弧。
- 跳过直接进入工作区；离线和错误不伪报成功。支持减少动态效果和关闭演出。

素材：`desktop-next/src/assets/startup-plana-*-hd.png`、`startup-council-emblem.png`。
复现脚本：`scripts/prepare-plana-startup.py` 与 `scripts/prepare-startup-emblem.py`。
头像使用用户授权的 gpt-image-2 接口；最终提示词为 `output/imagegen/startup-plana/connecting-v3-prompt.txt` 与 `complete-v3-prompt.txt`。徽记不使用生成图。

验证：前端与 Windows release 构建通过；启动检查通过六阶段顺序、双清空、实际扫描、离线/错误、跳过、超时、减少动态效果、禁用、重复预览和 720×600 边界检查。单元测试在本轮此前已通过 67 项。补丁精确重建验证通过，gzip 5,480,973 字节。

发布状态：2026-12-07 已发布 alpha.27 补丁；公网签名、完整包与两种补丁下载校验及精确重建均通过。完整包 SHA-256：`a70bf469ebceef00bcbd77f68aeee1eea948d54fa68dfa32a2c6b09bb5d2a6c0`。验证记录：`output/startup-connection/publication-alpha27.json`。
