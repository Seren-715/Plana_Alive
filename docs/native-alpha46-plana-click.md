# alpha.46：修复点击动画仍使用青蓝原版

ClickEffect 改为加载参考页面的 PlanaClickEffect，并同步其支持 palette 继承的基础渲染模块。替换圆盘、冲击闪光、圆环、三角及第二次光照的配色，动画几何、时长和输入逻辑不变。保留 alpha.45 的 48 px 默认半径、用户自定义尺寸与独立开关。

点击效果集成测试新增普拉娜配色断言；保留按钮、弹窗、输入、DPI、资源清理与连续点击测试。浏览器截图见 output/click-effect/modal-click.png。

本地文件：desktop-next/release/PlanaAlive-0.4.0-alpha.46-Next.exe。未发布至云端。
