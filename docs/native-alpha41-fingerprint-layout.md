# alpha.41：指纹动画布局与字幕距离

alpha.40 降低画布内部渲染分辨率后，嵌入页面的 grid/自动外边距布局按画布默认的 300px 宽度收缩。已在 918px 宽 iframe 内复现：画面宽 300px，x=309，与反馈截图一致。

- standalone/embedded 容器明确占满宽度，embedded 使用普通块布局。
- 场景画布绝对定位填满固定比例容器，让显示尺寸不再由内部像素尺寸决定。
- 分辨率计算改用不受入场 transform 影响的 clientWidth。
- 保留 alpha.40 的 30 FPS、最大 1280 渲染宽度、缓存光效、局部画布与遮挡暂停。

新增真实 iframe 布局回归：918/543/320/1100/918px × 1/1.25/2 DPR，共 15 项；验证画面填满、原点、手指热点与渲染上限。原测试在独立页面中验证渲染和交互，未断言嵌入布局；现有完整授权 smoke 也增加每次打开弹窗的画面尺寸断言。

字幕原先根据模型完整矩形定位，包含横向伸出的武器；水平偏移又总是沿屏幕 X 轴应用，使同一设置在左右换侧后产生相反的远近效果。

- 改为头部矩形作为字幕定位基准，默认留出 12 个逻辑像素的窗口间距，气泡自身仍保留阴影内边距。
- 「字幕水平偏移」更名为「字幕水平间距」：正值远离、负值靠近，按头部宽度计算；先计入间距再选择有空间的一侧。
- 窄屏上下回退也围绕头部定位；字幕尖角对准头部中线，保留垂直偏移和工作区边缘限制。
- 保留现有设置值，不主动重置用户配置。水平间距的方向含义随本补丁统一，设置卡片的说明同步更新。

新增 9 个 Rust 几何测试，覆盖左右换侧、间距参与选边、多显示器负坐标、100%–200% DPI、狭窄工作区、任务栏避让与跨屏边界。`check-bubble-layout.mjs` 使用真实角色渲染器、生产 Rust 定位函数和字幕 CSS 检查不同字号、左右位置与自定义间距。

验证记录：output/session-layout/report.json、embedded-918.png、session-layout-tests.log、session-layout-smoke.log、alpha41-bubble-tests.log、alpha41-bubble-visual.log、bubble-layout/report.json、alpha41-client-tests.log、alpha41-combined-package.log、publication-alpha41.json。

以 alpha.40 → alpha.41 小补丁静默发布，保留公告及其他发布字段；允许自动更新的客户端在空闲时获取、安装并重启。
