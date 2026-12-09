// 星图开发钩子的类型声明：GalaxyView 只在 import.meta.env.DEV 下把 { rig, scene } 挂到 window 上，卸载时删除。
// 浏览器控制台里用它查看镜头与场景，例如 __starmap.rig.zoomRatio()、__starmap.scene.debugState()。

import type { CameraRig } from './core/cameraRig'
import type { StarScene } from './scene/StarScene'

declare global {
  interface Window {
    __starmap?: { rig: CameraRig; scene: StarScene }
  }
}

export {}
