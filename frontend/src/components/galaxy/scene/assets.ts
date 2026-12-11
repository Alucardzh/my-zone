// 星图场景的贴图与精灵工厂：都是用 canvas 画出来的，不加载外部图片。
// 工厂只负责创建；贴图与材质的释放由调用方登记（把 disposables 传进来）。

import * as THREE from 'three'

/** 可释放的资源：贴图、材质、几何体都实现了 dispose */
export interface Disposable {
  dispose: () => void
}

/** 星球半径（世界单位） */
export const PLANET_RADIUS = 0.92

export const createHaloTexture = (): THREE.Texture => {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.25, 'rgba(255,255,255,0.55)')
  gradient.addColorStop(0.6, 'rgba(255,255,255,0.12)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** 圆点贴图：中心实、边缘渐隐的径向渐变（灰度的，颜色由材质与顶点颜色染上去）。航线微粒用它，画出来是圆形的软点而不是方块 */
export const createDotTexture = (): THREE.Texture => {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.3, 'rgba(255,255,255,0.85)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export const createPlanetTexture = (): THREE.Texture => {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#d4d4d4'
  ctx.fillRect(0, 0, 256, 128)

  // 行星带状纹理
  for (let i = 0; i < 26; i++) {
    const y = Math.random() * 128
    const h = 2 + Math.random() * 12
    const shade = 150 + Math.floor(Math.random() * 105)
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${0.25 + Math.random() * 0.4})`
    ctx.fillRect(0, y, 256, h)
  }

  // 斑块
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * 256
    const y = Math.random() * 128
    const r = 1 + Math.random() * 5
    const shade = 110 + Math.floor(Math.random() * 145)
    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.35)`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** 单字占位精灵（图标加载前、或加载失败时显示站名首字）；贴图与材质登记进 disposables */
export const createCharSprite = (char: string, disposables: Disposable[]): THREE.Sprite => {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.font = '700 72px Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  ctx.fillText(char, 64, 68)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  disposables.push(texture)

  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
  disposables.push(material)

  const sprite = new THREE.Sprite(material)
  sprite.scale.setScalar(PLANET_RADIUS * 1.3)
  return sprite
}
