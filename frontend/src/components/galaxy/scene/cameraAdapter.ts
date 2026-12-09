// 把纯逻辑的镜头状态写进 three.js 相机。
// 本模块只做换算，自己不保存任何镜头状态。

import * as THREE from 'three'
import { directionFromSpherical } from '../core/spherical'
import type { CameraState } from '../core/cameraRig'

/**
 * 位置 = 目标点 + 距离 × directionFromSpherical(方位角, 极角)，再看向目标点；
 * camera.up 固定为 (0, 1, 0)。
 */
export function applyCameraState(camera: THREE.PerspectiveCamera, state: CameraState): void {
  const dir = directionFromSpherical({ azimuth: state.azimuth, polar: state.polar })
  camera.up.set(0, 1, 0)
  camera.position.set(
    state.target.x + dir.x * state.distance,
    state.target.y + dir.y * state.distance,
    state.target.z + dir.z * state.distance
  )
  camera.lookAt(state.target.x, state.target.y, state.target.z)
}
