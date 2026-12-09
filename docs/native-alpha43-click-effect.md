# alpha.43：全界面点击特效

将本地 click-effect 示例中的圆环、四枚三角、蓝色圆盘及延长的二次光照接入 Windows 客户端。资源随客户端离线分发。

共享 main.tsx 入口为主面板、独立角色和字幕 webview 挂载 ClickEffect。body portal 保持在页面、设置页及下拉菜单/弹窗之上；被动捕获 pointerdown，不阻止按钮、输入或拖动事件，也不改变原生窗口穿透规则。最多保留 12 个效果，播放结束停止逐帧调度；失焦、隐藏及卸载清理。

验证：TypeScript/Vite 构建及原生 release 构建成功。smoke-click-effect.mjs 覆盖停止事件冒泡的按钮、独立 portal、文本输入、右键排除、连续点击上限、DPI/尺寸调整、动画停止和卸载释放。截图见 output/click-effect/modal-click.png。

本地输出：desktop-next/release/PlanaAlive-0.4.0-alpha.43-Next.exe。此任务没有修改线上公告或发布清单。
