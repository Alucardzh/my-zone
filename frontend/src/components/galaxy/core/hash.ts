// 确定性哈希：把 (seed, salt) 映射到 [0, 1) 内的一个数。
// 星图布局用它给每个星团生成固有方向（同样的 id 永远得到同样的方向），
// 星团主色（accents.ts）、航线微粒（routeParticles.ts）与背景（background.ts）也用它——
// 同样的输入永远得到同样的数，不用 Math.random，任何环境下逐位可复现。

// 下面各十六进制常数是哈希算法自带的混合常数，
// 结果必须逐位可复现（测试里的「原地不动」依赖它），不要改。

// 2 的 32 次方：把 32 位无符号整数除以它，归一化到 [0, 1)
const POW_2_32 = 4294967296

export function hashUnit(seed: number, salt: number): number {
  let x = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x7f4a7c15, 0xc2b2ae35)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0
  return ((x ^ (x >>> 16)) >>> 0) / POW_2_32
}
