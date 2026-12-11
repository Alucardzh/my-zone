// 背景的尺度：星图变大（或画面变窄）时镜头离星图中心更远，背景要按比例放大，
// 最近的一层星空才总在镜头够不着的地方——镜头穿过去之后，朝星图看的那一侧就没有近层星星了。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM。

/**
 * 背景的缩放倍数。
 * cameraReach 是镜头离星图中心最远够得到的距离，margin 是在这之外再留的余量（倍数），
 * nearestLayerRadius 是最近一层星空的半径：
 * 「cameraReach × margin」不超过它时返回 1（不用放大），否则返回两者的比值——放大之后最近一层的半径
 * 恰好是 cameraReach × margin。结果不小于 1。
 * nearestLayerRadius 不大于 0 时返回 1：没有可以够不着的那一层，也不让除零算出无穷大。
 */
export function backgroundScaleFor(cameraReach: number, nearestLayerRadius: number, margin: number): number {
  if (nearestLayerRadius <= 0) return 1
  const required = cameraReach * margin
  return required <= nearestLayerRadius ? 1 : required / nearestLayerRadius
}
