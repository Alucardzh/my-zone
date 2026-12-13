import { describe, it, expect } from 'vitest'
import { CameraRig, sameView } from '../cameraRig'
import { CAMERA } from '../../settings'
import { vec3, vecDot, vecLength, vecNormalize, type Vec3 } from '../vec'

const BOUNDS = { overviewDistance: 200, mapRadius: 100 }
const HOME = { target: vec3(0, 0, 0), azimuth: 0, polar: Math.PI / 2, distance: 200 }
const run = (rig: CameraRig, seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) rig.update(1 / 60) }

describe('CameraRig', () => {
  it('flyTo 在规定时长后到达目标并结束飞行', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.flyTo({ distance: 50 })
    expect(rig.isFlying()).toBe(true)
    run(rig, CAMERA.flightSeconds + 0.1)
    expect(rig.current().distance).toBeCloseTo(50, 5)
    expect(rig.isFlying()).toBe(false)
  })
  it('飞行途中取消：停在当前位置，之后不再移动', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.flyTo({ distance: 50 }); run(rig, 0.4); rig.cancelFlight()
    const d = rig.current().distance
    expect(d).toBeGreaterThan(50); expect(d).toBeLessThan(200)
    run(rig, 2)
    expect(rig.current().distance).toBeCloseTo(d, 5)
  })
  it('flyTo 只传部分字段时其余沿用当时的目标值', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.flyTo({ distance: 50 }); run(rig, 2)
    expect(rig.current().target).toEqual(HOME.target)
    expect(rig.current().azimuth).toBeCloseTo(0)
  })
  it('update 平滑逼近目标值', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.zoom(0.5); run(rig, 2)
    expect(rig.current().distance).toBeCloseTo(100, 3)
  })
  it('zoom 朝指针推进：指针在右侧时目标点向镜头右方偏移', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME); rig.setLens(Math.PI / 4, 2)
    rig.zoom(0.5, 1, 0)
    expect(rig.goal().distance).toBeCloseTo(100)
    const halfW = 200 * Math.tan(Math.PI / 8) * 2
    expect(rig.goal().target.z).toBeCloseTo(-0.5 * halfW)
    expect(rig.goal().target.x).toBeCloseTo(0)
  })
  it('zoom 有距离上下限', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.zoom(0.001); expect(rig.goal().distance).toBeCloseTo(CAMERA.minDistance)
    rig.jumpTo(HOME); rig.zoom(100); expect(rig.goal().distance).toBeCloseTo(200 * CAMERA.maxDistanceFactor)
  })
  it('pan 沿镜头的右、上方向移动目标点', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.pan(100, 0)
    expect(rig.goal().target.z).toBeCloseTo(100 * 200 * CAMERA.panFactor)
    rig.pan(0, 100)
    expect(rig.goal().target.y).toBeCloseTo(100 * 200 * CAMERA.panFactor)
  })
  it('目标点不会跑出全图包围球的 targetLimit 倍', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    for (let i = 0; i < 50; i++) rig.pan(500, 0)
    expect(vecLength(rig.goal().target)).toBeLessThanOrEqual(100 * CAMERA.targetLimit + 1e-6)
  })
  it('overviewState 是看原点的默认全景视角', () => {
    const o = new CameraRig(BOUNDS).overviewState()
    expect(o.target).toEqual(vec3(0, 0, 0))
    expect(o.distance).toBe(200)
    expect(o.azimuth).toBeCloseTo((-35 * Math.PI) / 180, 9)
    expect(o.polar).toBeCloseTo((62 * Math.PI) / 180, 9)
  })
  it('zoomRatio 是当前距离相对全景距离的比例', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo({ ...HOME, distance: 50 })
    expect(rig.zoomRatio()).toBeCloseTo(0.25)
  })
  it('setBounds 只钳目标值：当前距离不跳，目标距离收进新范围', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo({ ...HOME, distance: 200 * CAMERA.maxDistanceFactor })
    rig.setBounds({ overviewDistance: 100, mapRadius: 100 })
    expect(rig.current().distance).toBeCloseTo(200 * CAMERA.maxDistanceFactor)
    expect(rig.goal().distance).toBeCloseTo(100 * CAMERA.maxDistanceFactor)
  })
  it('停在全景上改范围：目标距离换成新的全景距离，仍认得停在全景上，镜头平滑跟过去', () => {
    const rig = new CameraRig(BOUNDS)
    rig.setBounds({ overviewDistance: 400, mapRadius: 100 })
    expect(rig.goal().distance).toBeCloseTo(400, 9)
    expect(rig.isAtOverview()).toBe(true)
    // 方位角、极角与目标点原样不动
    const overview = rig.overviewState()
    expect(rig.goal().azimuth).toBe(overview.azimuth)
    expect(rig.goal().polar).toBe(overview.polar)
    expect(rig.goal().target).toEqual(overview.target)
    run(rig, 2)
    expect(rig.current().distance).toBeCloseTo(400, 3)
  })
  it('不在全景上改范围：只把目标距离收进新范围，滚轮缩放或平移过的全景不会被拉回全景', () => {
    const zoomed = new CameraRig(BOUNDS)
    zoomed.zoom(0.75)
    zoomed.setBounds({ overviewDistance: 400, mapRadius: 100 })
    expect(zoomed.goal().distance).toBeCloseTo(150, 6)
    expect(zoomed.isAtOverview()).toBe(false)
    const panned = new CameraRig(BOUNDS)
    panned.pan(10, 0)
    const target = panned.goal().target
    panned.setBounds({ overviewDistance: 400, mapRadius: 100 })
    expect(panned.goal().target).toEqual(target)
    expect(panned.goal().distance).toBeCloseTo(200, 9)
    expect(panned.isAtOverview()).toBe(false)
    // 距离超出新范围时照旧收进来（放大到 300，新范围的最远是 100 × 1.6）
    const far = new CameraRig(BOUNDS)
    far.zoom(1.5); far.setBounds({ overviewDistance: 100, mapRadius: 100 })
    expect(far.goal().distance).toBeCloseTo(100 * CAMERA.maxDistanceFactor, 9)
  })
  it('飞向全景的途中范围变了：飞行不中断，飞完停在新全景上', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo({ ...HOME, distance: 50 })
    rig.flyTo(rig.overviewState()); run(rig, 0.5)
    expect(rig.isFlying()).toBe(true)
    rig.setBounds({ overviewDistance: 400, mapRadius: 100 })
    expect(rig.goal().distance).toBeCloseTo(400, 9)
    expect(rig.isFlying()).toBe(true)
    run(rig, CAMERA.flightSeconds + 0.1)
    expect(rig.isFlying()).toBe(false)
    expect(rig.current().distance).toBeCloseTo(400, 5)
    expect(rig.isAtOverview()).toBe(true)
  })
  it('范围过时时的「停在全景上」：镜头已飞向场景此刻的全景距离、状态机的范围还没同步，先同步再判断才认得出', () => {
    // 一帧之内连续两次重建（GalaxyView.rebuild）会走到这里：上一次重建把镜头飞向场景此刻的全景距离 400，
    // 每帧 animate 的 setBounds 还没把新范围告诉状态机，下一次重建就开始读镜头状态
    const rig = new CameraRig(BOUNDS)
    rig.flyTo({ ...rig.overviewState(), distance: 400 })
    // 对着手里的旧范围（全景距离还是 200）判断，会误报「不在全景上」——照这个结果走，镜头就不再飞向新的全景
    expect(rig.isAtOverview()).toBe(false)
    // 所以 rebuild 先把范围同步到场景此刻的范围，再判断
    rig.setBounds({ overviewDistance: 400, mapRadius: 100 })
    expect(rig.isAtOverview()).toBe(true)
  })
  it('传入的目标点事后被改，不影响镜头的目标值', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    const target = vec3(10, 0, 0)
    rig.flyTo({ target }); target.x = 99
    expect(rig.goal().target).toEqual(vec3(10, 0, 0))
    const other = vec3(0, 0, 5)
    rig.jumpTo({ target: other }); other.z = 99
    expect(rig.goal().target).toEqual(vec3(0, 0, 5))
  })
  it('isAtOverview：目标值是全景状态时为 true，方位角差 2π 的整数倍也算', () => {
    const rig = new CameraRig(BOUNDS)
    expect(rig.isAtOverview()).toBe(true)
    rig.jumpTo({ ...rig.overviewState(), azimuth: rig.overviewState().azimuth + 2 * Math.PI })
    expect(rig.isAtOverview()).toBe(true)
    rig.jumpTo(HOME)
    expect(rig.isAtOverview()).toBe(false)
    rig.jumpTo(rig.overviewState()); rig.zoom(0.5)
    expect(rig.isAtOverview()).toBe(false)
  })
  it('从背面飞回全景、飞行结束后仍认得出停在全景上', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo({ ...HOME, azimuth: Math.PI })
    rig.flyTo(rig.overviewState()); run(rig, CAMERA.flightSeconds + 0.1)
    expect(rig.isAtOverview()).toBe(true)
  })
  it('orbit 按拖动量改变方位角', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(100, 0)
    expect(rig.goal().azimuth).toBeCloseTo(100 * CAMERA.orbitSensitivity)
  })
  it('极角被限制在 8°–172°', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(0, -1e6); expect(rig.goal().polar).toBeCloseTo((172 * Math.PI) / 180)
    rig.orbit(0, 2e6); expect(rig.goal().polar).toBeCloseTo((8 * Math.PI) / 180)
  })
  it('松手后有余势，并会停下来', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(10, 0); rig.update(1 / 60); rig.endOrbit()
    const a0 = rig.goal().azimuth
    run(rig, 0.3); const a1 = rig.goal().azimuth
    expect(Math.abs(a1 - a0)).toBeGreaterThan(1e-4)
    run(rig, 3); const a2 = rig.goal().azimuth
    run(rig, 1)
    expect(Math.abs(rig.goal().azimuth - a2)).toBeLessThan(1e-6)
  })
  it('按住不动时不滑行；停稳后松手也没有余势', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(10, 0); rig.update(1 / 60); run(rig, 0.5)
    const a = rig.goal().azimuth
    expect(a).toBeCloseTo(10 * CAMERA.orbitSensitivity, 9)
    rig.endOrbit(); run(rig, 1)
    expect(rig.goal().azimuth).toBeCloseTo(a, 9)
  })
  it('余势有上限：一帧之内甩得再快，松手后滑过的角度也有界', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(600, 0); rig.update(1 / 60); rig.endOrbit()
    const a0 = rig.goal().azimuth
    run(rig, 1.5)
    const glide = Math.abs(rig.goal().azimuth - a0)
    expect(glide).toBeGreaterThan(0.9)
    expect(glide).toBeLessThan(1.05)
  })
  it('极角顶在边界后松手，极角没有余势；滑行撞到边界时极角速度归零', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(0, -400); rig.update(1 / 60); rig.endOrbit(); run(rig, 1)
    expect(rig.goal().polar).toBeCloseTo((172 * Math.PI) / 180, 9)
    const rig2 = new CameraRig(BOUNDS); rig2.jumpTo({ ...HOME, polar: (172 * Math.PI) / 180 - 0.1 })
    rig2.orbit(0, -400); rig2.update(1 / 60); rig2.endOrbit(); run(rig2, 1)
    expect(rig2.goal().polar).toBeCloseTo((172 * Math.PI) / 180, 9)
  })
  it('stopInertia 取消拖动与余势', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(10, 0); rig.update(1 / 60); rig.orbit(10, 0); rig.stopInertia()
    const a = rig.goal().azimuth
    run(rig, 1)
    expect(rig.goal().azimuth).toBeCloseTo(a, 9)
  })
  it('没在拖动时 endOrbit 不打断飞行', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.flyTo({ distance: 50 }); rig.endOrbit()
    expect(rig.isFlying()).toBe(true)
  })
  it('余势的方向与拖动方向一致', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.orbit(10, 0); rig.update(1 / 60); rig.endOrbit()
    const a0 = rig.goal().azimuth
    run(rig, 0.2)
    expect(rig.goal().azimuth).toBeGreaterThan(a0)
  })
  it('用户操作会取消飞行', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.flyTo({ distance: 50 }); rig.orbit(1, 0)
    expect(rig.isFlying()).toBe(false)
  })
  it('没在飞行时，连续操作在目标值上累加，不会互相覆盖', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.zoom(0.5); rig.zoom(0.5)
    expect(rig.goal().distance).toBeCloseTo(50)
  })
  it('retarget 只改目标点：方位角、极角、距离不动，当前值经平滑跟上', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.retarget(10, 20, 30)
    // 目标值里只有 target 变了，朝向与距离原样保留
    const goal = rig.goal()
    expect(goal.target).toEqual(vec3(10, 20, 30))
    expect(goal.azimuth).toBeCloseTo(0, 9)
    expect(goal.polar).toBeCloseTo(Math.PI / 2, 9)
    expect(goal.distance).toBeCloseTo(200, 9)
    // update 之后当前值向新目标点收敛，朝向与距离不动
    run(rig, 2)
    const now = rig.current()
    expect(now.target.x).toBeCloseTo(10, 3)
    expect(now.target.y).toBeCloseTo(20, 3)
    expect(now.target.z).toBeCloseTo(30, 3)
    expect(now.azimuth).toBeCloseTo(0, 9)
    expect(now.polar).toBeCloseTo(Math.PI / 2, 9)
    expect(now.distance).toBeCloseTo(200, 9)
  })
  it('飞行中 retarget：飞行不中断、进度不重置，终点改到新的目标点', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.flyTo({ target: vec3(50, 0, 0) })
    run(rig, 0.4)
    expect(rig.isFlying()).toBe(true)
    // 飞行已走到缓动曲线的 0.4 / 1.2 处：k = ease(1/3) = 4/27，当前 y 还在 0
    expect(rig.current().target.x).toBeCloseTo(50 * (4 / 27), 6)
    // 飞行途中 retarget 到 B 点：不取消飞行、进度不清零，终点（目标值）改成 B
    rig.retarget(0, 30, 0)
    expect(rig.isFlying()).toBe(true)
    const goal = rig.goal()
    expect(goal.target).toEqual(vec3(0, 30, 0))
    expect(goal.distance).toBeCloseTo(200, 9)
    // 再推一帧：进度接着走（elapsed 累计 0.4 + 1/60，k = ease(0.35) = 4 × 0.35³），
    // 当前点从起点向 B 插值——要是 retarget 重置了飞行，这里会跳回起点
    rig.update(1 / 60)
    expect(rig.current().target.y).toBeCloseTo(30 * 4 * Math.pow(0.4 + 1 / 60, 3) / Math.pow(1.2, 3), 6)
    // 飞行按原来的时长结束，终点是 B
    run(rig, CAMERA.flightSeconds)
    expect(rig.isFlying()).toBe(false)
    const now = rig.current()
    expect(now.target.x).toBeCloseTo(0, 5)
    expect(now.target.y).toBeCloseTo(30, 5)
    expect(now.target.z).toBeCloseTo(0, 5)
    expect(now.distance).toBeCloseTo(200, 5)
  })
  it('飞行途中平移：飞行取消，之后不再向原来的目的地收敛', () => {
    const rig = new CameraRig(BOUNDS); rig.jumpTo(HOME)
    rig.flyTo({ distance: 50 }); run(rig, 0.4); rig.pan(10, 0)
    expect(rig.isFlying()).toBe(false)
    const d = rig.current().distance
    run(rig, 2)
    expect(rig.current().distance).toBeGreaterThan(d - 1e-6)
  })
})

describe('sameView', () => {
  it('目标点、距离、朝向逐项相等就是同一个视角；方位角差 2π 的整数倍也算', () => {
    const a = new CameraRig(BOUNDS).overviewState()
    expect(sameView(a, { ...a })).toBe(true)
    expect(sameView(a, { ...a, azimuth: a.azimuth + 4 * Math.PI })).toBe(true)
  })
  it('缩放、平移、环绕过之后都不是同一个视角', () => {
    const a = new CameraRig(BOUNDS).overviewState()
    expect(sameView(a, { ...a, distance: a.distance + 1 })).toBe(false)
    expect(sameView(a, { ...a, target: vec3(1, 0, 0) })).toBe(false)
    expect(sameView(a, { ...a, azimuth: a.azimuth + 0.01 })).toBe(false)
    expect(sameView(a, { ...a, polar: a.polar + 0.01 })).toBe(false)
  })
})

describe('pan / zoom 的屏幕右、上方向（离开赤道的三个视角）', () => {
  // 默认视角（方位角 −35°、极角 62°）在这一组里；极角 8° 接近正上方、150° 在南半球，方位角 −166° 在背面
  const VIEWS = [
    { name: '默认视角（−35°, 62°）', azimuth: (-35 * Math.PI) / 180, polar: (62 * Math.PI) / 180 },
    { name: '接近正上方（132°, 8°）', azimuth: (132 * Math.PI) / 180, polar: (8 * Math.PI) / 180 },
    { name: '南半球背面（−166°, 150°）', azimuth: (-166 * Math.PI) / 180, polar: (150 * Math.PI) / 180 }
  ]
  const cross = (a: Vec3, b: Vec3): Vec3 => vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
  /**
   * 不依赖 CameraRig 的内部实现、在这里独立算的屏幕右、上方向：
   * 镜头停在「目标点 + 距离 × 方向」上（方向由球坐标给出，见 spherical.ts），前向是 −方向；
   * 屏幕右 = 前向 × 世界 +Y，屏幕上 = 右 × 前向（与 three 的 lookAt 同一个右手系）
   */
  const screenAxes = (view: { azimuth: number; polar: number }) => {
    const sinPolar = Math.sin(view.polar)
    const forward = vec3(-sinPolar * Math.cos(view.azimuth), -Math.cos(view.polar), -sinPolar * Math.sin(view.azimuth))
    const right = vecNormalize(cross(forward, vec3(0, 1, 0)))
    return { right, up: cross(right, forward) }
  }
  const cameraAt = (view: { azimuth: number; polar: number }): CameraRig => {
    const rig = new CameraRig(BOUNDS)
    rig.jumpTo({ target: vec3(0, 0, 0), azimuth: view.azimuth, polar: view.polar, distance: 200 })
    return rig
  }

  it.each(VIEWS)('$name：pan(0, 100) 的位移沿屏幕上方向、长度 = 100 × 距离 × panFactor', view => {
    const { right, up } = screenAxes(view)
    const step = 100 * 200 * CAMERA.panFactor
    const moved = cameraAt(view)
    moved.pan(0, 100)
    const target = moved.goal().target
    expect(vecDot(target, right)).toBeCloseTo(0, 9)
    expect(vecDot(target, up)).toBeCloseTo(step, 9)
    expect(vecLength(target)).toBeCloseTo(step, 9)
  })

  it.each(VIEWS)('$name：pan(100, 0) 的位移沿屏幕左方向（画面跟手向右）、长度 = 100 × 距离 × panFactor', view => {
    const { right, up } = screenAxes(view)
    const step = 100 * 200 * CAMERA.panFactor
    const moved = cameraAt(view)
    moved.pan(100, 0)
    const target = moved.goal().target
    expect(vecDot(target, up)).toBeCloseTo(0, 9)
    expect(vecDot(target, right)).toBeCloseTo(-step, 9)
    expect(vecLength(target)).toBeCloseTo(step, 9)
  })

  it.each(VIEWS)('$name：朝指针缩放时目标点朝指针所在的屏幕方向推进', view => {
    const { right, up } = screenAxes(view)
    const aspect = 1.5
    const moved = cameraAt(view)
    moved.setLens(Math.PI / 4, aspect)
    moved.zoom(0.5, 0.4, -0.3)
    const target = moved.goal().target
    // 指针在 NDC (0.4, −0.3)：离画面中心横向 0.4 × 半宽、纵向 0.3 × 半高（向下）；
    // 距离减半，目标点朝那一点走完剩余的一半
    const halfH = 200 * Math.tan(Math.PI / 8)
    const halfW = halfH * aspect
    expect(vecDot(target, right)).toBeCloseTo(0.4 * halfW * 0.5, 9)
    expect(vecDot(target, up)).toBeCloseTo(-0.3 * halfH * 0.5, 9)
    expect(vecLength(target)).toBeCloseTo(Math.hypot(0.4 * halfW, 0.3 * halfH) * 0.5, 9)
  })
})
