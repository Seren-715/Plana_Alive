# 透明渲染与裙摆修复（0.3.8.003）

普拉娜 Spine 3.8 素材的 Idle_01 内置 Skirt_Pattern_01、Skirt_Pattern_02 两个花纹层的循环透明度动画，0–1 之间反复切换，导致裙摆持续明暗变化。渲染时在动画应用后隐藏这两个装饰层，保留 Skirt_Original 及骨骼、网格形变，衣摆仍随原动作运动。

原 PNG 使用直通 alpha，旧渲染直接上传并用 SRC_ALPHA 混合，却交给预乘透明度的浏览器画布合成；同一个源 alpha 也参与目标 alpha 的混合。这会让半透明边缘、重叠部件和三角形边缘出现异常透底，在纯色背景下尤其明显。

现在纹理上传时先预乘透明度，再由 SkeletonRenderer 的 premultipliedAlpha 模式使用 ONE 混合，与透明画布一致；线性采样同样在预乘颜色上执行。上传后恢复 WebGL 的 pixel-store 状态，纹理重建时使用相同规则，不修改素材图片、三角形连接或 UV。

隐藏 Electron 的真实模型对比覆盖白色、深灰背景：裙摆花纹 alpha 从 0–1 循环变为恒定 0，透明混合使用 ONE，WebGL 无错误。对比截图位于 test-output/render-quality。客户端累计补丁保留 .002 的兴趣状态功能，静默更新后空闲重启生效。
