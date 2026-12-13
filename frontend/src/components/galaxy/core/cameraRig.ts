// 镜头状态机：把「目标值」与「当前值」分开。
// 用户操作（平移、缩放、环绕）只改目标值，每帧 update 让当前值按指数平滑逼近；
// flyTo 则在规定时长内沿缓动路径把当前值直接送到目标值（不经平滑）。
// 本模块保持纯净：不依赖 three.js / Vue，不访问 DOM，无随机数。

import { CAMERA } from '../settings'
import { vec3, vecAdd, vecLength, vecLerp, vecScale, vecSub, type Vec3 } from './vec'
import { clampPolar, directionFromSpherical, shortestAngleDelta } from './spherical'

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
 * GalaxyView 用它比较镜头的目标值与规范聚焦状态（窗口宽高比变化后要不要重新取景），以及重建前后的规范聚焦状态。
 */
export const sameView = (a: CameraState, b: CameraState): boolean =>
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
  // 松手后的余势：方位角与极角的角速度（弧度/秒），update 按它推进目标值并逐帧衰减
  private spin = { azimuth: 0, polar: 0 }
  // 拖动中（调过 orbit 还没调 endOrbit）：这一帧里 orbit 累计的角增量（弧度），update 把它记进流水
  private orbitStep = { azimuth: 0, polar: 0 }
  private orbitActive = false
  // 拖动中的流水：最近 inertiaWindowSeconds 内每一帧的角增量（弧度）与帧时长（秒），endOrbit 用它估松手时的速度
  private orbitLog: { azimuth: number; polar: number; dt: number }[] = []
  // 拖动中最近一帧的时长（秒）：最后一笔增量没等到下一帧就松开时，按它计入流水
  private orbitLastDt = 0

  constructor(bounds: CameraRigBounds) {
    this.bounds = { ...bounds }
    this.now = overviewStateFor(bounds)
    this.want = cloneState(this.now)
  }

  /**
   * 星图范围变化（重建场景、窗口宽高比变化）后调用：只把目标值的距离收进允许范围，其余不动。
   * 之前停在全景上（isAtOverview）的话，目标距离换成新的全景距离：全景距离随星图大小与宽高比变，
   * 不换的话窗口一变星图就被裁掉，「停在全景上」这个状态也从此丢失。只动距离，不碰方位角与极角——
   * 目标值里的方位角不回卷，改写成规范值的话平滑插值会空转整圈。正在飞向全景的途中也适用：
   * 飞行的终点就是目标值，飞完停在新全景上。
   * 当前值不硬钳——它经平滑自己跟上去，镜头停在最远处、包围球缩小时就不会先跳一下。
   */
  setBounds(bounds: CameraRigBounds): void {
    const atOverview = this.isAtOverview()
    this.bounds = { ...bounds }
    this.want.distance = this.clampDistance(this.want.distance)
    if (atOverview) this.want.distance = this.bounds.overviewDistance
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

  /**
   * 目标值是否就是当前的默认全景视角：目标点、距离与朝向逐项相等（朝向按方向向量比，方位角差 2π 的整数倍也算）。
   * 按目标值算，所以正在飞向全景的途中也算。滚轮缩放或平移过的全景不算——那是用户挪过的镜头。
   */
  isAtOverview(): boolean {
    return sameView(this.want, this.overviewState())
  }

  /** 当前距离相对全景距离的比例：越小镜头越近 */
  zoomRatio(): number {
    return this.now.distance / this.bounds.overviewDistance
  }

  /** 立即跳转并结束飞行；缺的字段沿用当前值 */
  jumpTo(state: Partial<CameraState>): void {
    this.stopInertia()
    this.want = mergeState(this.now, state)
    this.now = cloneState(this.want)
    this.flight = null
  }

  /**
   * 飞向新的目标值：从当前值出发（途中再次调用不会跳变），缺的字段沿用调用当时的目标值。
   * 规定时长后到达，方位角走最短弧。
   */
  flyTo(state: Partial<CameraState>, seconds: number = CAMERA.flightSeconds): void {
    // 余势不带进飞行：否则飞到之后镜头还会自己滑
    this.stopInertia()
    this.flight = { from: this.current(), elapsed: 0, seconds }
    this.want = mergeState(this.want, state)
  }

  /** 取消飞行：目标值设为当前值，镜头停在原地 */
  cancelFlight(): void {
    this.flight = null
    this.want = this.current()
    this.stopInertia()
  }

  isFlying(): boolean {
    return this.flight !== null
  }

  /**
   * 巡航环绕（阶段 4，§5.13）：每帧推进目标方位角 deltaRad（1°/s 量级的匀速旋转）。
   * 与 orbit 的区别：不记流水（匀速环绕不该产生余势）、不取消飞行（进入巡航的那一帧
   * flyTo 全景还没飞完，环绕从飞行终点起算——飞完 update 的平滑自然接上）。
   * 极角不动（环绕是水平转圈）。
   */
  cruiseSpin(deltaRad: number): void {
    this.want.azimuth += deltaRad
  }

  /**
   * 取消拖动与余势（新的拖动开始、指针被系统打断、捕获丢失、改做别的操作时调用）：
   * 清掉拖动状态、流水与速度，镜头不再滑。不动目标值、不打断飞行
   */
  stopInertia(): void {
    this.spin.azimuth = 0
    this.spin.polar = 0
    this.orbitStep.azimuth = 0
    this.orbitStep.polar = 0
    this.orbitActive = false
    this.orbitLog.length = 0
    this.orbitLastDt = 0
  }

  // 用户操作前先停下飞行：飞行中则目标值设为当前值。
  // 没在飞行时不动目标值——还没平滑到达的那部分要留着，连续的操作才能在同一份目标值上累加
  private stopFlight(): void {
    if (this.flight !== null) this.cancelFlight()
  }

  /**
   * 只改目标点（Task 4 的锁定跟随）：方位角、极角与距离一律不动，也不取消飞行、不清余势——
   * 与 orbit / pan / zoom 的 stopFlight 语义刻意相反：锁定星球在公转（或镜头还在飞向它）期间
   * 每帧把目标点改到它此刻的位置，用户随后滚轮缩放仍基于新的目标点、朝向与距离照旧。
   * current 经每帧 update 平滑跟上；飞行中调用时终点（飞行的目标值）随动，时长与进度不变。
   */
  retarget(x: number, y: number, z: number): void {
    this.want.target = { x, y, z }
  }

  /**
   * 环绕：目标值的方位角增加 dx 像素 × 灵敏度（向右拖，画面跟着手向右转——镜头绕到目标左边，与 pan 同向）、
   * 极角减少 dy 像素 × 灵敏度（向下拖，画面跟手向下，镜头升高、更俯视），极角收在 8°–172°。
   * 与 pan / zoom 同一口径：飞行进行中才取消飞行。
   * 目标值当场改变并进入拖动中；这一笔实际转过的角度由 update 记进流水，拖动中镜头不滑行
   */
  orbit(dxPx: number, dyPx: number): void {
    this.stopFlight()
    const dAzimuth = dxPx * CAMERA.orbitSensitivity
    const polar = clampPolar(this.want.polar - dyPx * CAMERA.orbitSensitivity)
    // 顶在 8° / 172° 上的那一段不算：记的是钳制之后实际转过的量
    const dPolar = polar - this.want.polar
    this.want.azimuth += dAzimuth
    this.want.polar = polar
    this.orbitStep.azimuth += dAzimuth
    this.orbitStep.polar += dPolar
    this.orbitActive = true
  }

  /**
   * 指针松开时调用：结束拖动，按最近 inertiaWindowSeconds 内的增量之和 ÷ 这段时间里各帧时长之和
   * 算出两个轴的角速度（各自封顶到 inertiaMaxRadPerSecond），之后由 update 推进。
   * 这段时间里没有增量（按住停稳后再松手）就没有余势。没在拖动中时什么都不做，不打断飞行
   */
  endOrbit(): void {
    if (!this.orbitActive) return
    this.orbitActive = false
    const step = this.orbitStep
    const log = this.orbitLog
    // 最后一笔还没等到下一帧就松开了：按上一帧的时长记进流水（一帧都没等到时按窗口时长算）
    if (step.azimuth !== 0 || step.polar !== 0) {
      log.push({
        azimuth: step.azimuth,
        polar: step.polar,
        dt: this.orbitLastDt > 0 ? this.orbitLastDt : CAMERA.inertiaWindowSeconds
      })
    }
    this.orbitStep.azimuth = 0
    this.orbitStep.polar = 0
    this.orbitLastDt = 0
    this.trimOrbitLog()

    let azimuth = 0
    let polar = 0
    let seconds = 0
    for (const frame of log) {
      azimuth += frame.azimuth
      polar += frame.polar
      seconds += frame.dt
    }
    log.length = 0
    this.spin.azimuth = this.clampSpin(azimuth, seconds)
    this.spin.polar = this.clampSpin(polar, seconds)
  }

  /** 一段时间内的角增量换算成角速度（弧度/秒），绝对值不超过 inertiaMaxRadPerSecond；时长为 0 或没有增量时是 0 */
  private clampSpin(delta: number, seconds: number): number {
    if (seconds <= 0 || delta === 0) return 0
    const max = CAMERA.inertiaMaxRadPerSecond
    return Math.min(max, Math.max(-max, delta / seconds))
  }

  /** 流水只留最近 inertiaWindowSeconds 内的帧：从后往前累加各帧时长，结束时刻离现在已满窗口的帧丢掉 */
  private trimOrbitLog(): void {
    const log = this.orbitLog
    let span = 0
    for (const frame of log) span += frame.dt
    while (log.length > 0 && span - log[0].dt >= CAMERA.inertiaWindowSeconds) {
      span -= log[0].dt
      log.shift()
    }
  }

  /** 平移：拖动 dx 像素目标点向镜头左方移、拖动 dy 像素目标点向镜头上方移（画面跟着手走） */
  pan(dxPx: number, dyPx: number): void {
    this.stopFlight()
    this.stopInertia()
    const { right, up } = cameraFrame(this.want)
    // 距离取当前值（用户实际看到的远近）；右、上方向取目标值的方位角与极角
    const scale = this.now.distance * CAMERA.panFactor
    const moved = vecAdd(this.want.target, vecScale(up, dyPx * scale))
    this.want.target = this.limitTarget(vecSub(moved, vecScale(right, dxPx * scale)))
  }

  /** 缩放：目标距离乘 factor 后收进距离范围；指针不在画面正中时，目标点朝指针所在的点推进 */
  zoom(factor: number, cursorNdcX: number = 0, cursorNdcY: number = 0): void {
    this.stopFlight()
    this.stopInertia()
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

  /** 每帧调用：飞行中当前值取缓动路径上的值；否则先推进松手后的余势，再向目标值平滑逼近 */
  update(dt: number): void {
    // dt ≤ 0（同一时间戳的两帧）或为 NaN 时什么都不做：拖动增量留到下一帧一起结算（与 dilation 的 smoothToward 同一口径）
    if (!(dt > 0)) return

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

    // 拖动中不滑行：只把这一帧的拖动增量记进流水
    if (this.orbitActive) this.logOrbitFrame(dt)
    else this.applyInertia(dt)

    // 平滑：这一帧走完剩余差距的 1 − exp(−smoothRate × dt)
    const s = 1 - Math.exp(-CAMERA.smoothRate * dt)
    this.now = {
      target: vecLerp(this.now.target, this.want.target, s),
      azimuth: lerp(this.now.azimuth, this.want.azimuth, s),
      polar: lerp(this.now.polar, this.want.polar, s),
      distance: lerp(this.now.distance, this.want.distance, s)
    }
  }

  // 拖动中的一帧：把这一帧的拖动增量记进流水（按住不动就是一笔 0），目标值不往前滑
  private logOrbitFrame(dt: number): void {
    this.orbitLog.push({ azimuth: this.orbitStep.azimuth, polar: this.orbitStep.polar, dt })
    this.orbitStep.azimuth = 0
    this.orbitStep.polar = 0
    this.orbitLastDt = dt
    this.trimOrbitLog()
  }

  /**
   * 松手后的余势：速度先按「每秒保留 inertiaKeepPerSecond」衰减，降到 inertiaStopRadPerSecond 以下归零，
   * 再按衰减后的速度推进目标值（先衰减后推进：松手后的第一帧不会按封顶值全速走）。
   * 极角被钳到 8° / 172° 时极角的余势归零
   */
  private applyInertia(dt: number): void {
    const spin = this.spin
    if (spin.azimuth === 0 && spin.polar === 0) return

    const keep = Math.pow(CAMERA.inertiaKeepPerSecond, dt)
    spin.azimuth *= keep
    spin.polar *= keep
    if (Math.abs(spin.azimuth) < CAMERA.inertiaStopRadPerSecond) spin.azimuth = 0
    if (Math.abs(spin.polar) < CAMERA.inertiaStopRadPerSecond) spin.polar = 0

    this.want.azimuth += spin.azimuth * dt
    const polar = this.want.polar + spin.polar * dt
    this.want.polar = clampPolar(polar)
    // 被钳到 8° / 172°：极角的余势归零，不在边界上积着速度
    if (this.want.polar !== polar) spin.polar = 0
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
