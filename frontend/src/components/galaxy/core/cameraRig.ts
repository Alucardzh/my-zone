// 镜头状态机：把「目标值」与「当前值」分开。
// 用户操作（平移、缩放、环绕）只改目标值，每帧 update 让当前值按指数平滑逼近；
// flyTo 则在规定时长内沿缓动路径把当前值直接送到目标值（不经平滑）。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM，无随机数。

import { CAMERA } from '../settings'
import { vec3, vecAdd, vecLength, vecLerp, vecScale, vecSub, type Vec3 } from './vec'
import { directionFromSpherical, shortestAngleDelta } from './spherical'

/** 镜头状态：目标点、方位角（弧度）、极角（弧度，从 +Y 量起）、镜头到目标点的距离 */
export interface CameraState {
  target: Vec3
  azimuth: number
  polar: number
  distance: number
}

/** 星图的范围：全景距离与全图包围球半径（以星图中心为球心） */
export interface CameraRigBounds {
  overviewDistance: number
  mapRadius: number
}

/** 一次飞行：起点、已飞时长、总时长；终点就是目标值 */
interface Flight {
  from: CameraState
  elapsed: number
  seconds: number
}

const degToRad = (degrees: number): number => (degrees * Math.PI) / 180

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** 缓动：两头慢、中间快；t = 0 得 0、t = 1 得 1 */
const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

const cloneState = (state: CameraState): CameraState => ({ ...state, target: { ...state.target } })

/** 合并镜头状态：patch 里给了的字段生效，没给的沿用 base；目标点总是复制一份，不引用调用方传入的对象 */
const mergeState = (base: CameraState, patch: Partial<CameraState>): CameraState => ({
  target: { ...(patch.target ?? base.target) },
  azimuth: patch.azimuth ?? base.azimuth,
  polar: patch.polar ?? base.polar,
  distance: patch.distance ?? base.distance
})

/** 默认全景视角：看原点、默认方位角与极角、全景距离 */
export function overviewStateFor(bounds: CameraRigBounds): CameraState {
  return {
    target: vec3(0, 0, 0),
    azimuth: degToRad(CAMERA.defaultAzimuthDeg),
    polar: degToRad(CAMERA.defaultPolarDeg),
    distance: bounds.overviewDistance
  }
}

// 「同一个视角」的比较容差：只用来吸收浮点误差（用户的一次滚轮、一次拖动都远大于它）
const VIEW_EPSILON = 1e-6

/**
 * 两个镜头状态是不是同一个视角：目标点与距离逐项相等，朝向按方向向量比较。
 * 不直接比方位角——它可能差 2π 的整数倍（飞行结束时的方位角取路径上连续的那个值，不回卷）。
 */
const sameView = (a: CameraState, b: CameraState): boolean =>
  Math.abs(a.target.x - b.target.x) < VIEW_EPSILON &&
  Math.abs(a.target.y - b.target.y) < VIEW_EPSILON &&
  Math.abs(a.target.z - b.target.z) < VIEW_EPSILON &&
  Math.abs(a.distance - b.distance) < VIEW_EPSILON &&
  vecLength(vecSub(directionFromSpherical(a), directionFromSpherical(b))) < VIEW_EPSILON

/** 镜头右方向（屏幕向右）与上方向（屏幕向上），由方位角 a 与极角 p 决定 */
function cameraFrame(state: Pick<CameraState, 'azimuth' | 'polar'>): { right: Vec3; up: Vec3 } {
  const cosA = Math.cos(state.azimuth)
  const sinA = Math.sin(state.azimuth)
  const cosP = Math.cos(state.polar)
  return {
    right: vec3(sinA, 0, -cosA),
    up: vec3(-cosP * cosA, Math.sin(state.polar), -cosP * sinA)
  }
}

export class CameraRig {
  private bounds: CameraRigBounds
  // 当前值（用户实际看到的）与目标值
  private now: CameraState
  private want: CameraState
  private fovRad = degToRad(CAMERA.fov)
  private aspect = 1
  private flight: Flight | null = null

  constructor(bounds: CameraRigBounds) {
    this.bounds = { ...bounds }
    this.now = overviewStateFor(bounds)
    this.want = cloneState(this.now)
  }

  /**
   * 星图范围变化（重建场景、窗口宽高比变化）后调用：只把目标值的距离收进允许范围，其余不动。
   * 当前值不硬钳——它经平滑自己跟上去，镜头停在最远处、包围球缩小时就不会先跳一下。
   */
  setBounds(bounds: CameraRigBounds): void {
    this.bounds = { ...bounds }
    this.want.distance = this.clampDistance(this.want.distance)
  }

  /** 镜头视场角（弧度）与画面宽高比：朝指针缩放时换算屏幕上的偏移用 */
  setLens(fovRad: number, aspect: number): void {
    this.fovRad = fovRad
    this.aspect = aspect
  }

  /** 当前值（平滑后的，用户实际看到的）；返回副本，改它不影响镜头 */
  current(): CameraState {
    return cloneState(this.now)
  }

  /** 目标值：飞行中是飞行的终点，否则是用户操作累积出来的目标；返回副本 */
  goal(): CameraState {
    return cloneState(this.want)
  }

  /** 看原点的默认全景视角 */
  overviewState(): CameraState {
    return overviewStateFor(this.bounds)
  }

  /** 目标值是否就是当前的全景状态（用户没有把镜头从全景挪开）；方位角差 2π 的整数倍也算 */
  isAtOverview(): boolean {
    return sameView(this.want, this.overviewState())
  }

  /** 当前距离相对全景距离的比例：越小镜头越近 */
  zoomRatio(): number {
    return this.now.distance / this.bounds.overviewDistance
  }

  /** 立即跳转并结束飞行；缺的字段沿用当前值 */
  jumpTo(state: Partial<CameraState>): void {
    this.want = mergeState(this.now, state)
    this.now = cloneState(this.want)
    this.flight = null
  }

  /**
   * 飞向新的目标值：从当前值出发（途中再次调用不会跳变），缺的字段沿用调用当时的目标值。
   * 规定时长后到达，方位角走最短弧。
   */
  flyTo(state: Partial<CameraState>, seconds: number = CAMERA.flightSeconds): void {
    this.flight = { from: this.current(), elapsed: 0, seconds }
    this.want = mergeState(this.want, state)
  }

  /** 取消飞行：目标值设为当前值，镜头停在原地 */
  cancelFlight(): void {
    this.flight = null
    this.want = this.current()
  }

  isFlying(): boolean {
    return this.flight !== null
  }

  // 用户操作前先停下飞行：飞行中则目标值设为当前值。
  // 没在飞行时不动目标值——还没平滑到达的那部分要留着，连续的操作才能在同一份目标值上累加
  private stopFlight(): void {
    if (this.flight !== null) this.cancelFlight()
  }

  /** 平移：拖动 dx 像素目标点向镜头左方移、拖动 dy 像素目标点向镜头上方移（画面跟着手走） */
  pan(dxPx: number, dyPx: number): void {
    this.stopFlight()
    const { right, up } = cameraFrame(this.want)
    // 距离取当前值（用户实际看到的远近）；右、上方向取目标值的方位角与极角
    const scale = this.now.distance * CAMERA.panFactor
    const moved = vecAdd(this.want.target, vecScale(up, dyPx * scale))
    this.want.target = this.limitTarget(vecSub(moved, vecScale(right, dxPx * scale)))
  }

  /** 缩放：目标距离乘 factor 后收进距离范围；指针不在画面正中时，目标点朝指针所在的点推进 */
  zoom(factor: number, cursorNdcX: number = 0, cursorNdcY: number = 0): void {
    this.stopFlight()
    const before = this.want.distance
    const next = this.clampDistance(before * factor)
    // 实际缩放到的比例：已到距离上下限时为 1，目标点不再偏移
    const k = before > 0 ? next / before : 1
    const { right, up } = cameraFrame(this.want)
    const halfH = before * Math.tan(this.fovRad / 2)
    const halfW = halfH * this.aspect
    const toward = vecAdd(vecScale(right, cursorNdcX * halfW), vecScale(up, cursorNdcY * halfH))
    this.want.target = this.limitTarget(vecAdd(this.want.target, vecScale(toward, 1 - k)))
    this.want.distance = next
  }

  /** 每帧调用：飞行中当前值取缓动路径上的值；否则向目标值平滑逼近 */
  update(dt: number): void {
    const flight = this.flight
    if (flight !== null) {
      flight.elapsed += dt
      const done = flight.seconds > 0 ? flight.elapsed / flight.seconds : 1
      const k = easeInOutCubic(Math.min(done, 1))
      const from = flight.from
      const to = this.want
      const turn = shortestAngleDelta(from.azimuth, to.azimuth)
      this.now = {
        target: vecLerp(from.target, to.target, k),
        azimuth: from.azimuth + turn * k,
        polar: lerp(from.polar, to.polar, k),
        distance: lerp(from.distance, to.distance, k)
      }
      if (done >= 1) {
        // 飞行结束：当前值与目标值相等。位置各项直接取目标值（不带插值的浮点误差）；
        // 方位角取路径上连续的那个等价角，不跳 2π
        this.now = { ...cloneState(to), azimuth: from.azimuth + turn }
        this.want = cloneState(this.now)
        this.flight = null
      }
      return
    }

    // 平滑：这一帧走完剩余差距的 1 − exp(−smoothRate × dt)
    const s = 1 - Math.exp(-CAMERA.smoothRate * dt)
    this.now = {
      target: vecLerp(this.now.target, this.want.target, s),
      azimuth: lerp(this.now.azimuth, this.want.azimuth, s),
      polar: lerp(this.now.polar, this.want.polar, s),
      distance: lerp(this.now.distance, this.want.distance, s)
    }
  }

  private clampDistance(distance: number): number {
    return Math.min(Math.max(distance, CAMERA.minDistance), this.bounds.overviewDistance * CAMERA.maxDistanceFactor)
  }

  /** 目标点离星图中心超过包围球半径的 targetLimit 倍时，缩回到边界上 */
  private limitTarget(target: Vec3): Vec3 {
    const max = this.bounds.mapRadius * CAMERA.targetLimit
    const length = vecLength(target)
    return length > max ? vecScale(target, max / length) : target
  }
}
