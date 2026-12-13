// 星图背景：三层星空、远处的星云、星图中心附近的尘埃，给画面加纵深（视差、推进时的速度感）。
// 只管好看：不参与布局、拾取与标注。星点 / 星云 / 尘埃的位置、大小、颜色全部按序号用 hashUnit
// 确定性地生成——同样的设置永远得到同一片星空，不用随机数。
// 材质一律不吃雾：雾因子是 exp(−(雾密度 × 镜头距离)²)，越远衰减得越快，镜头在全景时半径 520 的那一层平均只剩约 6%，
// 再远的两层接近 0，开着雾等于白做。
// 整个背景是一个组：镜头够得到的距离变了（setCameraReach）就整组按比例放大，
// 最近的一层星空总在镜头够不着的地方。

import * as THREE from 'three'
import {
  WARP, RENDER } from '../settings'
import { backgroundScaleFor } from '../core/backgroundScale'
import { hashUnit } from '../core/hash'
import type { Disposable } from './assets'

/** 星图背景：挂在场景上；StarScene 每帧用场景时钟调 update，数据或画布尺寸变了调 setCameraReach */
export interface Background {
  /** time 是场景时钟（秒）：星空逐层慢转，尘埃缓慢漂移 */
  update(time: number): void
  /** 跃迁光条（阶段 5）：speed 是镜头速度（世界单位/秒），(dirX,dirY,dirZ) 是单位运动方向；静止时不拉线 */
  setWarp(speed: number, dirX: number, dirY: number, dirZ: number): void
  /**
   * cameraReach 是镜头离星图中心最远够得到的距离（世界单位）：近到最近一层星空里去了就整组按比例放大。
   * 缩放量没变时不重复写
   */
  setCameraReach(cameraReach: number): void
  /** 释放几何体、材质与贴图 */
  dispose(): void
}

// hashUnit 的 salt 偏移：同一个序号的不同随机量（方位、高度、颜色……）各占一个；
// 不同族的点（各层星空、尘埃、星云、星云贴图）再各取一段起点，彼此错开，
// 也与布局用的 1、2 和主色用的 7 错开。数值本身没有含义
const SALT = {
  azimuth: 1,
  height: 2,
  color: 3,
  radius: 4,
  scale: 5,
  opacity: 6,
  rotation: 7,
  aspect: 8,
  x: 9,
  y: 10,
  alpha: 11
} as const
const SALT_BASE = { starLayers: 100, dust: 200, nebulae: 300, nebulaTexture: 400 } as const
// 各层星空依次用 starLayers、starLayers + SALT_STRIDE、…：每层留出的一段 salt 位数（比 SALT 的项数多即可）
const SALT_STRIDE = 20

// 星云贴图：边长（像素）与叠出来的光斑数
const NEBULA_TEXTURE_SIZE = 256
const NEBULA_BLOBS = 7

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** 序号 index 在球面上的方向（均匀分布）：高度 = 2 × hash − 1，方位角 = 2π × hash */
function sphereDirection(index: number, saltBase: number): THREE.Vector3 {
  const y = 2 * hashUnit(index, saltBase + SALT.height) - 1
  const phi = 2 * Math.PI * hashUnit(index, saltBase + SALT.azimuth)
  const horizontal = Math.sqrt(1 - y * y)
  return new THREE.Vector3(horizontal * Math.cos(phi), y, horizontal * Math.sin(phi))
}

/**
 * 一团按哈希撒出来的点：第 index 个落在「球面方向 × radiusAt(index)」上——半径给常数就是铺在球面上，
 * 给立方根分布就是球内均匀——颜色从 palette 里按哈希挑，saltBase 是这团点的 salt 起点。
 * 加法混合、不写深度、不吃雾。
 */
function createPointCloud(
  count: number,
  saltBase: number,
  radiusAt: (index: number) => number,
  palette: THREE.Color[],
  sizePx: number,
  opacity: number,
  disposables: Disposable[]
): THREE.Points {
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const direction = sphereDirection(i, saltBase)
    const radius = radiusAt(i)
    positions[i * 3] = direction.x * radius
    positions[i * 3 + 1] = direction.y * radius
    positions[i * 3 + 2] = direction.z * radius

    // 取模只是兜住 hash 舍入到 1 时的越界
    const color = palette[Math.floor(hashUnit(i, saltBase + SALT.color) * palette.length) % palette.length]
    colors[i * 3] = color.r
    colors[i * 3 + 1] = color.g
    colors[i * 3 + 2] = color.b
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  // 点大小是 CSS 像素（渲染时由 three 乘上像素比），不随距离变化
  const material = new THREE.PointsMaterial({
    size: sizePx,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  })
  disposables.push(geometry, material)
  return new THREE.Points(geometry, material)
}

/**
 * 跃迁光条（阶段 5，§5.9-10）：与某层星点同 salt 的线段组——每条线从星点位置出发，
 * 沿「镜头运动反方向」伸出 length（世界单位，由 StarScene 按镜头速度换算）。
 * 静止时整组不可见（visible false），飞行中显示；端点写入复用的 Float32Array，不重建几何。
 * 线的方向只在 StarScene 侧每帧给出（速度向量 × 反方向），这里只存几何与显隐。
 */
function createStarLines(
  count: number,
  saltBase: number,
  radiusAt: (index: number) => number,
  opacity: number,
  disposables: Disposable[]
): { lines: THREE.LineSegments; setDirectionAndLength(dirX: number, dirY: number, dirZ: number, length: number): void; setVisible(visible: boolean): void } {
  const positions = new Float32Array(count * 6) // 每条线两个端点
  for (let i = 0; i < count; i++) {
    const direction = sphereDirection(i, saltBase)
    const radius = radiusAt(i)
    // 线的起点就是星点位置；终点每帧由 setDirectionAndLength 改写
    positions[i * 6] = direction.x * radius
    positions[i * 6 + 1] = direction.y * radius
    positions[i * 6 + 2] = direction.z * radius
    positions[i * 6 + 3] = direction.x * radius
    positions[i * 6 + 4] = direction.y * radius
    positions[i * 6 + 5] = direction.z * radius
  }
  const geometry = new THREE.BufferGeometry()
  const attribute = new THREE.BufferAttribute(positions, 3)
  geometry.setAttribute('position', attribute)
  const material = new THREE.LineBasicMaterial({
    vertexColors: false,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  })
  material.color.setScalar(0.7) // 白色略压暗
  disposables.push(geometry, material)
  const lines = new THREE.LineSegments(geometry, material)
  lines.visible = false
  return {
    lines,
    setDirectionAndLength(dirX: number, dirY: number, dirZ: number, length: number): void {
      for (let i = 0; i < count; i++) {
        const direction = sphereDirection(i, saltBase)
        const radius = radiusAt(i)
        // 终点 = 星点 + 方向 × 长度（世界单位；length 由 StarScene 按层半径换算）
        positions[i * 6 + 3] = direction.x * radius + dirX * length
        positions[i * 6 + 4] = direction.y * radius + dirY * length
        positions[i * 6 + 5] = direction.z * radius + dirZ * length
      }
      attribute.needsUpdate = true
    },
    setVisible(visible: boolean): void {
      lines.visible = visible
    }
  }
}

/**
 * 星云贴图：在正方形画布上叠几团边缘渐隐的白色光斑，形状由固定的 salt 决定（不用随机数）。
 * 贴图本身是灰度的，颜色由精灵的材质染上去。
 */
function createNebulaTexture(disposables: Disposable[]): THREE.Texture {
  const size = NEBULA_TEXTURE_SIZE
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const hash = (blob: number, salt: number): number => hashUnit(blob, SALT_BASE.nebulaTexture + salt)

  for (let blob = 0; blob < NEBULA_BLOBS; blob++) {
    // 光斑的中心落在画布中间 60% 里，半径是边长的 22%–42%：几团相互叠出参差的云絮
    const x = size * (0.2 + 0.6 * hash(blob, SALT.x))
    const y = size * (0.2 + 0.6 * hash(blob, SALT.y))
    const radius = size * (0.22 + 0.2 * hash(blob, SALT.radius))
    const alpha = 0.45 + 0.35 * hash(blob, SALT.alpha)
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, `rgba(255,255,255,${alpha})`)
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, size, size)
  }
  // 四周压到全透明：光斑会伸到画布边缘，不压掉的话精灵会露出一条方边
  const vignette = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  vignette.addColorStop(0, 'rgba(255,255,255,1)')
  vignette.addColorStop(RENDER.nebulaVignetteStart, 'rgba(255,255,255,1)')
  vignette.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, size, size)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  disposables.push(texture)
  return texture
}

/** 星云：撒在半径 nebulaRadius 的球面上，同一张贴图转着角度、压着长宽比、换着颜色用 */
function createNebulae(texture: THREE.Texture, disposables: Disposable[]): THREE.Group {
  const group = new THREE.Group()
  const colors = RENDER.nebulaColors.map(hex => new THREE.Color(hex))
  for (let index = 0; index < RENDER.nebulaCount; index++) {
    const hash = (salt: number): number => hashUnit(index, SALT_BASE.nebulae + salt)
    const material = new THREE.SpriteMaterial({
      map: texture,
      color: colors[index % colors.length],
      transparent: true,
      opacity: lerp(RENDER.nebulaOpacityMin, RENDER.nebulaOpacityMax, hash(SALT.opacity)),
      rotation: Math.PI * 2 * hash(SALT.rotation),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    })
    disposables.push(material)

    const sprite = new THREE.Sprite(material)
    // 高度压到宽度的 nebulaAspectMin–100%：扁一些像云带
    const width = lerp(RENDER.nebulaScaleMin, RENDER.nebulaScaleMax, hash(SALT.scale))
    sprite.scale.set(width, width * lerp(RENDER.nebulaAspectMin, 1, hash(SALT.aspect)), 1)
    const direction = sphereDirection(index, SALT_BASE.nebulae)
    sprite.position.set(
      direction.x * RENDER.nebulaRadius,
      direction.y * RENDER.nebulaRadius,
      direction.z * RENDER.nebulaRadius
    )
    group.add(sprite)
  }
  return group
}

/** 建背景并挂到 scene 上：三层星空、星云、尘埃都不随数据重建，整组是一个 THREE.Group */
export const createBackground = (scene: THREE.Scene): Background => {
  // 少写一个值会静默少一层星星（那一层读出 undefined），所以先核对：按层排列的数组必须一样长
  const layerCount = RENDER.starLayerRadii.length
  if (
    RENDER.starLayerCounts.length !== layerCount ||
    RENDER.starLayerSizesPx.length !== layerCount ||
    RENDER.starLayerOpacities.length !== layerCount ||
    RENDER.starLayerSpinRates.length !== layerCount
  ) {
    throw new Error('RENDER 里星空各层的半径、点数、大小、不透明度、转速必须是同样多的层（数组长度一致）')
  }

  const disposables: Disposable[] = []
  const root = new THREE.Group()
  scene.add(root)
  const starPalette = RENDER.starColors.map(hex => new THREE.Color(hex))

  // 三层星空：半径不同，镜头移动时各有各的视差
  const starLayers: THREE.Points[] = []
  // 每层配套的跃迁光条（阶段 5）：与星点同位置，飞行时显示
  const warpLines: Array<ReturnType<typeof createStarLines>> = []
  RENDER.starLayerRadii.forEach((radius, layer) => {
    const points = createPointCloud(
      RENDER.starLayerCounts[layer],
      SALT_BASE.starLayers + layer * SALT_STRIDE,
      () => radius,
      starPalette,
      RENDER.starLayerSizesPx[layer],
      RENDER.starLayerOpacities[layer],
      disposables
    )
    root.add(points)
    starLayers.push(points)
    warpLines.push(createStarLines(
      RENDER.starLayerCounts[layer],
      SALT_BASE.starLayers + layer * SALT_STRIDE,
      () => radius,
      RENDER.starLayerOpacities[layer] * 0.7,
      disposables
    ))
    root.add(warpLines[warpLines.length - 1].lines)
  })

  root.add(createNebulae(createNebulaTexture(disposables), disposables))

  // 尘埃：球内均匀，镜头推进时从身边掠过，有速度感
  const dust = createPointCloud(
    RENDER.dustCount,
    SALT_BASE.dust,
    index => RENDER.dustRadius * Math.cbrt(hashUnit(index, SALT_BASE.dust + SALT.radius)),
    starPalette,
    RENDER.dustSizePx,
    RENDER.dustOpacity,
    disposables
  )
  root.add(dust)

  // 整组当前的缩放倍数：没变就不重复写
  let scale = 1

  return {
    update(time: number): void {
      for (let layer = 0; layer < starLayers.length; layer++) {
        starLayers[layer].rotation.y = time * RENDER.starLayerSpinRates[layer]
      }
      // 尘埃缓慢漂移：整体绕 Y 轴转，再上下轻轻浮动
      dust.rotation.y = time * RENDER.dustSpinRate
      dust.position.y = Math.sin(time * RENDER.dustDriftFrequency) * RENDER.dustDriftAmplitude
    },

    /**
     * 跃迁光条（阶段 5）：镜头速度（世界单位/秒）驱动。速度低于 WARP.minSpeed 时隐藏
     * （静止不拉线）；否则每层按速度换算线长（封顶 WARP.maxStretchPx 对应的世界长度
     * 按层半径比例——近层的线在屏幕上更长）并沿运动反方向伸出
     */
    setWarp(speed: number, dirX: number, dirY: number, dirZ: number): void {
      if (speed < WARP.minSpeed) {
        for (const layer of warpLines) layer.setVisible(false)
        return
      }
      const k = Math.min(speed / WARP.speedRef, 1)
      for (let layer = 0; layer < warpLines.length; layer++) {
        const radius = RENDER.starLayerRadii[layer]
        // 线长（世界单位）：屏幕上的 maxStretchPx 换算到该层的距离——层越远同样的像素角对应越长
        const length = ((WARP.maxStretchPx * k) / 800) * radius
        warpLines[layer].setVisible(true)
        warpLines[layer].setDirectionAndLength(-dirX, -dirY, -dirZ, length)
      }
    },

    setCameraReach(cameraReach: number): void {
      const next = backgroundScaleFor(cameraReach, RENDER.starLayerRadii[0], RENDER.backgroundReachMargin)
      if (next === scale) return
      scale = next
      root.scale.setScalar(scale)
    },

    dispose(): void {
      for (const item of disposables) item.dispose()
    }
  }
}
