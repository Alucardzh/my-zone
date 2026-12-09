// 三维向量工具：星图布局的几何基础。
// 本目录模块保持纯净：不依赖 three.js / Vue，不访问 DOM，
// 全部是纯函数——返回新对象，不修改入参。

/** 三维向量：x/y/z 三个分量 */
export interface Vec3 {
  x: number
  y: number
  z: number
}

/** 构造一个三维向量 */
export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z }
}

/** 向量长度（模） */
export function vecLength(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)
}

/** 两点（或两向量）之间的距离 */
export function vecDistance(a: Vec3, b: Vec3): number {
  return vecLength(vecSub(a, b))
}

/**
 * 归一化：缩放到长度 1、方向不变。
 * 零向量没有方向，约定返回 (0, 1, 0)，避免产生 NaN。
 */
export function vecNormalize(a: Vec3): Vec3 {
  const length = vecLength(a)
  if (length === 0) {
    return vec3(0, 1, 0)
  }
  // 逐分量除以长度（而不是乘 1/length）：3/5 恰好得 0.6，
  // 而 3 × (1/5) 会得到 0.6000000000000001 的浮点噪声
  return vec3(a.x / length, a.y / length, a.z / length)
}

/** 标量缩放：各分量乘以 s */
export function vecScale(a: Vec3, s: number): Vec3 {
  return vec3(a.x * s, a.y * s, a.z * s)
}

/** 逐分量相加 */
export function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return vec3(a.x + b.x, a.y + b.y, a.z + b.z)
}

/** 逐分量相减（a - b） */
export function vecSub(a: Vec3, b: Vec3): Vec3 {
  return vec3(a.x - b.x, a.y - b.y, a.z - b.z)
}

/** 点积：逐分量乘积之和 */
export function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

/** 线性插值：t = 0 得 a，t = 1 得 b */
export function vecLerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return vec3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)
}
