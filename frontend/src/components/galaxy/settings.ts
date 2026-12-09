// 所有可调数值集中在本文件

// 热度半衰期（天）：距上次点击每经过这么长时间，热度衰减为原来的一半
export const HEAT_HALF_LIFE_DAYS = 30

// 星图布局常量：星球尺寸、星团内环/环距/容量、核心与展开程度、
// 星团间排布与重叠消解的迭代参数（后续任务逐项启用）
export const LAYOUT = {
  planetRadius: 0.92,
  ringBase: 3.7,
  ringGap: 2.9,
  ringCapacityBase: 6,
  ringCapacityStep: 4,
  spreadFar: 0.75,
  clusterMargin: 1.8,
  coreBaseRadius: 1.4,
  coreGrowthPerPlanet: 0.1,
  coreGrowthCap: 8,
  homeStarRadius: 2.2,
  mapGap: 4,
  mapRadiusStep: 14,
  mapMinMargin: 6,
  relaxSpringIterations: 120,
  relaxPolishIterations: 60,
  relaxPush: 0.6,
  relaxSpring: 0.03,
}
