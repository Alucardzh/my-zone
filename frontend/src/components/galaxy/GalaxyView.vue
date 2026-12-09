<template>
  <div ref="rootRef" class="relative h-full w-full overflow-hidden select-none">
    <canvas ref="canvasRef" class="block h-full w-full touch-none outline-none"></canvas>

    <!-- 星球悬浮提示 -->
    <div
      v-if="tooltip.visible"
      class="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full"
      :style="{ left: `${tooltip.x}px`, top: `${tooltip.y - 14}px` }"
    >
      <div class="rounded-xl border border-white/10 bg-[#0a0f1c]/90 px-3 py-2 text-xs shadow-2xl backdrop-blur-md">
        <div class="flex items-center gap-2">
          <span :class="['size-2 rounded-full', tooltip.dotClass]"></span>
          <span class="font-semibold text-white">{{ tooltip.name }}</span>
        </div>
        <p class="mt-1 text-slate-400">{{ tooltip.status }}</p>
      </div>
    </div>

    <!-- 右键菜单 -->
    <ContextMenu
      :visible="menu.visible"
      :position="menu.position"
      :items="menu.items"
      @close="menu.visible = false"
    />

    <!-- 空状态 -->
    <div
      v-if="!hasClusters"
      class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-center"
    >
      <span class="material-symbols-outlined text-5xl text-slate-600">hub</span>
      <p class="text-base font-medium text-slate-300">还没有星团</p>
      <p class="max-w-xs text-sm text-slate-500">
        展开左上角菜单，点击「添加分类」创建第一个星团
      </p>
    </div>

    <!-- 编辑模式提示 -->
    <div
      v-if="uiStore.isEditMode"
      class="pointer-events-none absolute left-1/2 top-20 z-10 -translate-x-1/2 rounded-full border border-primary-400/40 bg-primary-900/40 px-4 py-1.5 text-xs text-primary-200 backdrop-blur-md"
    >
      编辑模式：点击星球编辑 · 拖拽星球可移动到其他星团 · 右键打开菜单
    </div>

    <!-- 回到全景 -->
    <button
      v-if="uiStore.focusedCategoryId !== null"
      class="absolute bottom-5 left-5 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-[#0a0f1c]/80 px-4 py-2 text-sm text-slate-200 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white"
      @click="uiStore.focusCategory(null)"
    >
      <span class="material-symbols-outlined text-lg">zoom_out_map</span>
      <span>回到全景</span>
    </button>

    <!-- 图例 -->
    <div
      class="pointer-events-none absolute bottom-5 right-5 z-10 hidden items-center gap-4 rounded-full border border-white/10 bg-[#0a0f1c]/70 px-4 py-2 text-xs text-slate-300 backdrop-blur-md sm:flex"
    >
      <span class="flex items-center gap-1.5">
        <span class="size-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"></span>可连接
      </span>
      <span class="flex items-center gap-1.5">
        <span class="size-2 rounded-full bg-emerald-400 ring-2 ring-sky-400"></span>备用可连接
      </span>
      <span class="flex items-center gap-1.5">
        <span class="size-2 rounded-full bg-slate-500"></span>不可连接
      </span>
      <span class="flex items-center gap-1.5">
        <span class="size-2 animate-pulse rounded-full bg-amber-400"></span>检测中
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { useWebsitesStore } from '@/stores/websites'
import { useUIStore } from '@/stores/ui'
import { useToastStore } from '@/stores/toast'
import { ConnectionStatus, type Category, type Website } from '@/types'
import ContextMenu, { type ContextMenuItem } from '@/components/common/ContextMenu.vue'

const emit = defineEmits<{
  editWebsite: [website: Website]
  addWebsite: [categoryId: number]
  editCategory: [category: Category]
}>()

const websitesStore = useWebsitesStore()
const uiStore = useUIStore()
const toastStore = useToastStore()

const rootRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const hasClusters = ref(false)

const tooltip = ref({ visible: false, x: 0, y: 0, name: '', status: '', dotClass: '' })
const menu = ref<{ visible: boolean; position: { x: number; y: number }; items: ContextMenuItem[] }>({
  visible: false,
  position: { x: 0, y: 0 },
  items: []
})

// ============ 常量 ============
const ACCENTS = ['#f59e0b', '#38bdf8', '#a78bfa', '#f472b6', '#34d399', '#fb7185', '#60a5fa', '#facc15']
const PLANET_RADIUS = 0.92
const RING_BASE = 3.7
const RING_GAP = 2.9
const CAM_ELEVATION = THREE.MathUtils.degToRad(40)
const MIN_DISTANCE = 8
const MAX_DISTANCE = 600

interface StatusVisual {
  color: number
  emissive: number
  emissiveIntensity: number
  halo: number
  haloOpacity: number
  scale: number
  spin: number
  bob: number
}

const statusVisual = (status: ConnectionStatus): StatusVisual => {
  switch (status) {
    case ConnectionStatus.AVAILABLE:
      return { color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 0.85, halo: 0x34d399, haloOpacity: 0.8, scale: 1.06, spin: 0.9, bob: 0.14 }
    case ConnectionStatus.BACKUP_AVAILABLE:
      return { color: 0x34d399, emissive: 0x0ea5e9, emissiveIntensity: 0.7, halo: 0x60a5fa, haloOpacity: 0.7, scale: 1.04, spin: 0.8, bob: 0.12 }
    case ConnectionStatus.UNAVAILABLE:
      // 不可连接：灰色、死气沉沉——几乎不自转、无光晕、不浮动
      return { color: 0x4b5563, emissive: 0x1f2937, emissiveIntensity: 0.12, halo: 0x6b7280, haloOpacity: 0.04, scale: 0.9, spin: 0.04, bob: 0 }
    case ConnectionStatus.CHECKING:
      return { color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.1, halo: 0xfbbf24, haloOpacity: 0.6, scale: 1.08, spin: 3.4, bob: 0.05 }
    default:
      return { color: 0x93a6c8, emissive: 0x2a3952, emissiveIntensity: 0.5, halo: 0x94a3b8, haloOpacity: 0.24, scale: 1, spin: 0.45, bob: 0.04 }
  }
}

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  [ConnectionStatus.UNTESTED]: '未检测',
  [ConnectionStatus.CHECKING]: '检测中…',
  [ConnectionStatus.AVAILABLE]: '可连接',
  [ConnectionStatus.BACKUP_AVAILABLE]: '备用链接可连接',
  [ConnectionStatus.UNAVAILABLE]: '不可连接'
}

const STATUS_DOT: Record<ConnectionStatus, string> = {
  [ConnectionStatus.UNTESTED]: 'bg-slate-400',
  [ConnectionStatus.CHECKING]: 'bg-amber-400 animate-pulse',
  [ConnectionStatus.AVAILABLE]: 'bg-emerald-400',
  [ConnectionStatus.BACKUP_AVAILABLE]: 'bg-emerald-400 ring-2 ring-sky-400',
  [ConnectionStatus.UNAVAILABLE]: 'bg-slate-600'
}

// ============ 场景对象 ============
interface PlanetNode {
  id: number
  website: Website
  clusterId: number
  group: THREE.Group
  mesh: THREE.Mesh
  material: THREE.MeshStandardMaterial
  haloMaterial: THREE.SpriteMaterial
  backupRingMaterial: THREE.MeshBasicMaterial
  editRingMaterial: THREE.MeshBasicMaterial
  scanRing: THREE.Mesh
  scanMaterial: THREE.MeshBasicMaterial
  iconSprite: THREE.Sprite
  orbitRadius: number
  orbitAngle: number
  orbitSpeed: number
  status: ConnectionStatus
  dim: number
  dimTarget: number
  phase: number
  dragging: boolean
}

interface ClusterNode {
  id: number
  category: Category
  group: THREE.Group
  core: THREE.Mesh
  coreMaterial: THREE.MeshStandardMaterial
  center: THREE.Vector3
  radius: number
  accent: string
}

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let rootGroup: THREE.Group | null = null
let starField: THREE.Points | null = null
let rafId = 0
let lastTime = 0
let resizeObserver: ResizeObserver | null = null

const planets = new Map<number, PlanetNode>()
const clusters = new Map<number, ClusterNode>()
let planetMeshes: THREE.Mesh[] = []
let disposables: Array<{ dispose: () => void }> = []

const shared = {
  planetGeometry: new THREE.SphereGeometry(PLANET_RADIUS, 40, 28),
  coreGeometry: new THREE.SphereGeometry(1, 32, 24),
  ringGeometry: new THREE.TorusGeometry(PLANET_RADIUS * 1.45, 0.03, 8, 64),
  haloTexture: null as THREE.Texture | null,
  planetTexture: null as THREE.Texture | null
}

const loader = new THREE.TextureLoader()
const raycaster = new THREE.Raycaster()
const pointerNdc = new THREE.Vector2()
const tmpVector = new THREE.Vector3()
const tmpVector2 = new THREE.Vector3()
const galaxyPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

const cam = {
  target: new THREE.Vector3(),
  goalTarget: new THREE.Vector3(),
  distance: 80,
  goalDistance: 80
}

let gridExtent = { width: 40, depth: 40 }
const overviewCenter = new THREE.Vector3()
let hoveredPlanetId: number | null = null
let dropClusterId: number | null = null

// 拖拽 / 点击状态
const pointer = {
  down: false,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  moved: false,
  dragCandidate: null as PlanetNode | null,
  dragging: false,
  panning: false
}

// ============ 纹理 ============
const createHaloTexture = (): THREE.Texture => {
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

const createPlanetTexture = (): THREE.Texture => {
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

const FONT = '600 48px Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

const createLabelSprite = (text: string): THREE.Sprite => {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  ctx.font = FONT
  const width = Math.ceil(ctx.measureText(text).width) + 48
  canvas.width = width
  canvas.height = 72
  ctx.font = FONT
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillStyle = 'rgba(226,232,240,0.92)'
  ctx.fillText(text, width / 2, 36)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  disposables.push(texture)

  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
  disposables.push(material)

  const sprite = new THREE.Sprite(material)
  sprite.scale.set((width / 72) * 1.5, 1.5, 1)
  return sprite
}

const createCharSprite = (char: string): THREE.Sprite => {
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

// ============ 场景初始化 ============
const initScene = () => {
  const canvas = canvasRef.value
  if (!canvas) return

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setClearColor(0x05070f, 1)

  scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2(0x05070f, 0.0035)

  // 较窄的视场角可以减弱近大远小，让远近星团大小更均匀
  camera = new THREE.PerspectiveCamera(36, 1, 0.1, 4000)

  scene.add(new THREE.AmbientLight(0x93a5c8, 1.15))
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.7)
  keyLight.position.set(40, 80, 50)
  scene.add(keyLight)

  shared.haloTexture = createHaloTexture()
  shared.planetTexture = createPlanetTexture()

  // 星空背景
  const starCount = 3200
  const positions = new Float32Array(starCount * 3)
  const colors = new Float32Array(starCount * 3)
  for (let i = 0; i < starCount; i++) {
    const radius = 260 + Math.random() * 700
    const theta = Math.random() * Math.PI * 2
    const phi = Math.acos(2 * Math.random() - 1)
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta)
    positions[i * 3 + 1] = radius * Math.cos(phi)
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta)

    const tint = Math.random()
    colors[i * 3] = 0.75 + tint * 0.25
    colors[i * 3 + 1] = 0.8 + tint * 0.2
    colors[i * 3 + 2] = 0.9 + tint * 0.1
  }
  const starGeometry = new THREE.BufferGeometry()
  starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  starGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const starMaterial = new THREE.PointsMaterial({
    size: 1.7,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.85
  })
  starField = new THREE.Points(starGeometry, starMaterial)
  scene.add(starField)

  rootGroup = new THREE.Group()
  scene.add(rootGroup)

  resize()
  resizeObserver = new ResizeObserver(() => resize())
  if (rootRef.value) resizeObserver.observe(rootRef.value)
}

const resize = () => {
  if (!renderer || !camera || !rootRef.value) return
  const width = rootRef.value.clientWidth || 1
  const height = rootRef.value.clientHeight || 1
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}

// ============ 星团构建 ============
const packRings = (count: number): number[] => {
  const rings: number[] = []
  let remaining = count
  let ring = 0
  while (remaining > 0) {
    const capacity = 6 + ring * 4
    const size = Math.min(capacity, remaining)
    rings.push(size)
    remaining -= size
    ring++
  }
  return rings
}

const disposeScene = () => {
  if (!rootGroup) return
  rootGroup.clear()
  for (const item of disposables) {
    item.dispose()
  }
  disposables = []
  planets.clear()
  clusters.clear()
  planetMeshes = []
  hoveredPlanetId = null
  dropClusterId = null
  tooltip.value.visible = false
}

const buildScene = () => {
  if (!rootGroup) return
  disposeScene()

  const categories = websitesStore.visibleCategories
  hasClusters.value = categories.length > 0

  const layouts = categories.map((category, index) => {
    const sites = websitesStore.websites
      .filter(site => site.category_id === category.id)
      .sort((a, b) => (b.sort_order || 0) - (a.sort_order || 0))
    const rings = packRings(sites.length)
    const radius = rings.length === 0 ? 3 : RING_BASE + (rings.length - 1) * RING_GAP + 1.8
    return { category, sites, rings, radius, accent: ACCENTS[index % ACCENTS.length] }
  })

  const cols = Math.max(1, Math.ceil(Math.sqrt(layouts.length)))
  const rows = Math.max(1, Math.ceil(layouts.length / cols))
  const maxRadius = layouts.reduce((max, layout) => Math.max(max, layout.radius), 3)
  const spacing = maxRadius * 2 + 7

  layouts.forEach((layout, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)
    const center = new THREE.Vector3(
      (col - (cols - 1) / 2) * spacing,
      0,
      (row - (rows - 1) / 2) * spacing
    )

    const group = new THREE.Group()
    group.position.copy(center)
    rootGroup!.add(group)

    // 星云
    const nebulaMaterial = new THREE.SpriteMaterial({
      map: shared.haloTexture,
      color: layout.accent,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    disposables.push(nebulaMaterial)
    const nebula = new THREE.Sprite(nebulaMaterial)
    nebula.scale.setScalar(layout.radius * 3.4)
    group.add(nebula)

    // 星团核心
    const coreMaterial = new THREE.MeshStandardMaterial({
      color: layout.accent,
      emissive: layout.accent,
      emissiveIntensity: 1.25,
      roughness: 0.35
    })
    disposables.push(coreMaterial)
    const core = new THREE.Mesh(shared.coreGeometry, coreMaterial)
    core.scale.setScalar(1.4)
    group.add(core)

    const coreHaloMaterial = new THREE.SpriteMaterial({
      map: shared.haloTexture,
      color: layout.accent,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    disposables.push(coreHaloMaterial)
    const coreHalo = new THREE.Sprite(coreHaloMaterial)
    coreHalo.scale.setScalar(7.5)
    group.add(coreHalo)

    // 星团名称
    const label = createLabelSprite(layout.category.name)
    label.position.set(0, 1.2, -(layout.radius + 1.6))
    group.add(label)

    // 轨道
    layout.rings.forEach((_, ringIndex) => {
      const orbitRadius = RING_BASE + ringIndex * RING_GAP
      const points: THREE.Vector3[] = []
      const segments = 96
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2
        points.push(new THREE.Vector3(Math.cos(angle) * orbitRadius, 0, Math.sin(angle) * orbitRadius))
      }
      const orbitGeometry = new THREE.BufferGeometry().setFromPoints(points)
      const orbitMaterial = new THREE.LineBasicMaterial({
        color: layout.accent,
        transparent: true,
        opacity: 0.16
      })
      disposables.push(orbitGeometry, orbitMaterial)
      group.add(new THREE.LineLoop(orbitGeometry, orbitMaterial))
    })

    // 星球
    let siteIndex = 0
    layout.rings.forEach((ringSize, ringIndex) => {
      const orbitRadius = RING_BASE + ringIndex * RING_GAP
      const direction = ringIndex % 2 === 0 ? 1 : -1
      const orbitSpeed = (0.32 / (1 + ringIndex * 0.4)) * direction

      for (let i = 0; i < ringSize; i++) {
        const site = layout.sites[siteIndex++]
        if (!site) continue
        createPlanet(site, group, layout.category.id, orbitRadius, (i / ringSize) * Math.PI * 2 + ringIndex * 0.8, orbitSpeed)
      }
    })

    clusters.set(layout.category.id, {
      id: layout.category.id,
      category: layout.category,
      group,
      core,
      coreMaterial,
      center,
      radius: layout.radius,
      accent: layout.accent
    })
  })

  // 以实际星团包围盒为准（网格可能有空位），避免画面偏斜
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const cluster of clusters.values()) {
    minX = Math.min(minX, cluster.center.x - cluster.radius)
    maxX = Math.max(maxX, cluster.center.x + cluster.radius)
    minZ = Math.min(minZ, cluster.center.z - cluster.radius)
    maxZ = Math.max(maxZ, cluster.center.z + cluster.radius)
  }
  if (clusters.size === 0) {
    minX = maxX = minZ = maxZ = 0
  }

  gridExtent = { width: maxX - minX, depth: maxZ - minZ }
  overviewCenter.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2)

  syncStatuses()
  applySearch()

  // 保持当前镜头意图：聚焦中的星团仍存在则继续聚焦，否则回到全景
  const focused = uiStore.focusedCategoryId
  if (focused !== null && clusters.has(focused)) {
    focusCluster(focused, true)
  } else {
    if (focused !== null) uiStore.focusCategory(null)
    fitOverview(true)
  }
}

const createPlanet = (
  site: Website,
  clusterGroup: THREE.Group,
  clusterId: number,
  orbitRadius: number,
  orbitAngle: number,
  orbitSpeed: number
) => {
  const status = site.connectionStatus?.urlStatus ?? ConnectionStatus.UNTESTED
  const visual = statusVisual(status)

  const group = new THREE.Group()
  clusterGroup.add(group)

  const material = new THREE.MeshStandardMaterial({
    color: visual.color,
    emissive: visual.emissive,
    emissiveIntensity: visual.emissiveIntensity,
    roughness: 0.6,
    metalness: 0.05,
    map: shared.planetTexture
  })
  disposables.push(material)

  const mesh = new THREE.Mesh(shared.planetGeometry, material)
  mesh.userData = { type: 'planet', id: site.id }
  mesh.rotation.x = 0.35
  group.add(mesh)
  planetMeshes.push(mesh)

  const haloMaterial = new THREE.SpriteMaterial({
    map: shared.haloTexture,
    color: visual.halo,
    transparent: true,
    opacity: visual.haloOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  disposables.push(haloMaterial)
  const halo = new THREE.Sprite(haloMaterial)
  halo.scale.setScalar(PLANET_RADIUS * 4.6)
  group.add(halo)

  // 备用链接可连接时的蓝色光环
  const backupRingMaterial = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0,
    depthWrite: false
  })
  disposables.push(backupRingMaterial)
  const backupRing = new THREE.Mesh(shared.ringGeometry, backupRingMaterial)
  backupRing.rotation.x = Math.PI / 2
  group.add(backupRing)

  // 编辑模式下的红色光环
  const editRingMaterial = new THREE.MeshBasicMaterial({
    color: 0xf87171,
    transparent: true,
    opacity: 0,
    depthWrite: false
  })
  disposables.push(editRingMaterial)
  const editRing = new THREE.Mesh(shared.ringGeometry, editRingMaterial)
  editRing.rotation.x = Math.PI / 2.6
  editRing.scale.setScalar(1.12)
  group.add(editRing)

  // 检测中的扫描环
  const scanMaterial = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0,
    depthWrite: false
  })
  disposables.push(scanMaterial)
  const scanRing = new THREE.Mesh(shared.ringGeometry, scanMaterial)
  scanRing.rotation.x = Math.PI / 2
  scanRing.visible = false
  group.add(scanRing)

  // 图标（加载失败时用站名首字）
  const iconSprite = createCharSprite((site.name?.trim() || '?').charAt(0).toUpperCase())
  group.add(iconSprite)

  if (site.icon) {
    loader.load(
      `/api/icons/${site.icon}`,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace
        disposables.push(texture)
        const iconMaterial = iconSprite.material as THREE.SpriteMaterial
        iconMaterial.map = texture
        iconMaterial.needsUpdate = true
      },
      undefined,
      () => {
        // 图标加载失败：保留首字占位
      }
    )
  }

  const node: PlanetNode = {
    id: site.id,
    website: site,
    clusterId,
    group,
    mesh,
    material,
    haloMaterial,
    backupRingMaterial,
    editRingMaterial,
    scanRing,
    scanMaterial,
    iconSprite,
    orbitRadius,
    orbitAngle,
    orbitSpeed,
    status,
    dim: 1,
    dimTarget: 1,
    phase: Math.random() * Math.PI * 2,
    dragging: false
  }

  planets.set(site.id, node)
}

// ============ 状态同步 ============
const syncStatuses = () => {
  for (const node of planets.values()) {
    node.status = node.website.connectionStatus?.urlStatus ?? ConnectionStatus.UNTESTED
  }
}

const applySearch = () => {
  const query = websitesStore.searchQuery.trim().toLowerCase()
  for (const node of planets.values()) {
    node.dimTarget = !query || node.website.name.toLowerCase().includes(query) ? 1 : 0.16
  }
}

const structureKey = computed(() => {
  const categories = websitesStore.visibleCategories
    .map(category => `${category.id}:${category.name}:${category.icon ?? ''}`)
    .join('|')
  const sites = websitesStore.websites
    .map(site => `${site.id}:${site.category_id ?? ''}:${site.url}:${site.back_url ?? ''}:${site.icon ?? ''}:${site.sort_order ?? 0}`)
    .join('|')
  return `${categories}##${sites}`
})

const statusKey = computed(() =>
  websitesStore.websites
    .map(site => `${site.id}:${site.connectionStatus?.urlStatus ?? 'untested'}`)
    .join('|')
)

// ============ 镜头 ============
const fitOverview = (instant = false) => {
  const verticalFov = THREE.MathUtils.degToRad(camera?.fov ?? 36)
  const aspect = camera?.aspect ?? 1.6
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect)

  const fitWidth = gridExtent.width / (2 * Math.tan(horizontalFov / 2))
  // 地面深度在俯视角下会被压缩，按 sin(仰角) 折算
  const fitDepth = (gridExtent.depth * Math.sin(CAM_ELEVATION)) / (2 * Math.tan(verticalFov / 2))
  // 单个星团时也要留足距离，避免星团名称标签过大
  const distance = THREE.MathUtils.clamp(Math.max(fitWidth, fitDepth) * 1.7, 32, MAX_DISTANCE)

  cam.goalTarget.copy(overviewCenter)
  cam.goalDistance = distance

  if (instant) {
    cam.target.copy(cam.goalTarget)
    cam.distance = distance
  }
}

const focusCluster = (categoryId: number | null, instant = false) => {
  if (categoryId === null) {
    fitOverview(instant)
    return
  }

  const cluster = clusters.get(categoryId)
  if (!cluster) return

  cam.goalTarget.copy(cluster.center)
  cam.goalDistance = THREE.MathUtils.clamp(cluster.radius * 3.3 + 7, MIN_DISTANCE, MAX_DISTANCE)

  if (instant) {
    cam.target.copy(cam.goalTarget)
    cam.distance = cam.goalDistance
  }
}

// ============ 动画循环 ============
const tmpColor = new THREE.Color()

const animate = (now: number) => {
  rafId = requestAnimationFrame(animate)
  if (!renderer || !scene || !camera) return

  const dt = Math.min((now - lastTime) / 1000, 0.1)
  lastTime = now
  const time = now / 1000

  // 镜头
  cam.target.lerp(cam.goalTarget, 0.08)
  cam.distance += (cam.goalDistance - cam.distance) * 0.08
  camera.position.set(
    cam.target.x,
    cam.target.y + Math.sin(CAM_ELEVATION) * cam.distance,
    cam.target.z + Math.cos(CAM_ELEVATION) * cam.distance
  )
  camera.lookAt(cam.target)

  if (starField) {
    starField.rotation.y = time * 0.006
  }

  // 星团核心呼吸 + 拖拽目标高亮
  for (const cluster of clusters.values()) {
    const isDropTarget = dropClusterId === cluster.id
    const targetScale = isDropTarget ? 2.1 : 1.4
    const current = cluster.core.scale.x
    cluster.core.scale.setScalar(current + (targetScale - current) * 0.15)
    cluster.coreMaterial.emissiveIntensity = 1.15 + Math.sin(time * 1.6 + cluster.center.x) * 0.25
  }

  // 星球
  for (const node of planets.values()) {
    const visual = statusVisual(node.status)

    // 轨道运动（拖拽中的星球暂停）
    if (!node.dragging) {
      node.orbitAngle += node.orbitSpeed * dt
      const bob = visual.bob * Math.sin(time * 1.3 + node.phase)
      node.group.position.set(
        Math.cos(node.orbitAngle) * node.orbitRadius,
        bob,
        Math.sin(node.orbitAngle) * node.orbitRadius
      )
    }

    // 自转
    node.mesh.rotation.y += visual.spin * dt

    // 颜色与光晕过渡
    node.material.color.lerp(tmpColor.setHex(visual.color), 0.08)
    node.material.emissive.lerp(tmpColor.setHex(visual.emissive), 0.08)

    let emissiveTarget = visual.emissiveIntensity
    let scaleTarget = visual.scale
    if (node.status === ConnectionStatus.CHECKING) {
      // 检测中：呼吸闪烁
      emissiveTarget = 0.7 + Math.abs(Math.sin(time * 6 + node.phase)) * 0.9
      scaleTarget = visual.scale + Math.sin(time * 6 + node.phase) * 0.05
    } else if (
      node.status === ConnectionStatus.AVAILABLE ||
      node.status === ConnectionStatus.BACKUP_AVAILABLE
    ) {
      // 可连接：轻微呼吸，生机盎然
      emissiveTarget = visual.emissiveIntensity * (1 + Math.sin(time * 1.8 + node.phase) * 0.16)
    }
    node.material.emissiveIntensity += (emissiveTarget - node.material.emissiveIntensity) * 0.1

    node.haloMaterial.color.lerp(tmpColor.setHex(visual.halo), 0.08)
    const haloTarget = visual.haloOpacity * (0.35 + node.dim * 0.65)
    node.haloMaterial.opacity += (haloTarget - node.haloMaterial.opacity) * 0.1

    // 搜索淡化
    node.dim += (node.dimTarget - node.dim) * 0.12
    const currentScale = node.group.scale.x
    const targetScale = scaleTarget * (0.55 + node.dim * 0.45)
    node.group.scale.setScalar(currentScale + (targetScale - currentScale) * 0.12)

    // 备用链接光环
    const backupTarget = node.status === ConnectionStatus.BACKUP_AVAILABLE ? 0.9 : 0
    node.backupRingMaterial.opacity += (backupTarget - node.backupRingMaterial.opacity) * 0.1

    // 编辑模式光环
    const editTarget = uiStore.isEditMode ? 0.75 : 0
    node.editRingMaterial.opacity += (editTarget - node.editRingMaterial.opacity) * 0.12

    // 检测扫描环
    if (node.status === ConnectionStatus.CHECKING) {
      node.scanRing.visible = true
      const progress = ((time * 1.2 + node.phase) % 1 + 1) % 1
      node.scanRing.scale.setScalar(1 + progress * 1.8)
      node.scanMaterial.opacity = (1 - progress) * 0.9
    } else if (node.scanRing.visible) {
      node.scanMaterial.opacity *= 0.85
      if (node.scanMaterial.opacity < 0.02) {
        node.scanRing.visible = false
      }
    }

    // 图标始终朝向镜头并略微前置，避免被球体遮挡
    node.group.getWorldPosition(tmpVector)
    tmpVector2.copy(camera.position).sub(tmpVector).normalize()
    node.iconSprite.position.copy(tmpVector2).multiplyScalar(PLANET_RADIUS * 1.05)
    ;(node.iconSprite.material as THREE.SpriteMaterial).opacity = 0.35 + node.dim * 0.65
  }

  renderer.render(scene, camera)

  // 悬浮提示跟随
  if (hoveredPlanetId !== null) {
    const node = planets.get(hoveredPlanetId)
    if (node) {
      node.group.getWorldPosition(tmpVector)
      tmpVector.project(camera)
      const width = rootRef.value?.clientWidth ?? 0
      const height = rootRef.value?.clientHeight ?? 0
      tooltip.value.x = (tmpVector.x * 0.5 + 0.5) * width
      tooltip.value.y = (-tmpVector.y * 0.5 + 0.5) * height
      // 状态检测后名称/状态可能变化，悬浮提示需实时跟随
      const name = node.website.name
      const statusText = STATUS_TEXT[node.status]
      if (tooltip.value.name !== name || tooltip.value.status !== statusText) {
        tooltip.value.name = name
        tooltip.value.status = statusText
        tooltip.value.dotClass = STATUS_DOT[node.status]
      }
    }
  }
}

// ============ 交互 ============
const updatePointer = (event: PointerEvent | MouseEvent) => {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect) return null
  pointerNdc.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  )
  return rect
}

const pickPlanet = (): PlanetNode | null => {
  if (!camera) return null
  raycaster.setFromCamera(pointerNdc, camera)
  const hits = raycaster.intersectObjects(planetMeshes, false)
  if (hits.length === 0) return null
  const id = hits[0].object.userData.id as number
  return planets.get(id) ?? null
}

// 指针射线与星系平面（y=0）求交，用于星团级别的拾取
const pickCluster = (): ClusterNode | null => {
  if (!camera) return null
  raycaster.setFromCamera(pointerNdc, camera)
  const point = new THREE.Vector3()
  if (!raycaster.ray.intersectPlane(galaxyPlane, point)) return null

  let best: ClusterNode | null = null
  let bestDistance = Infinity
  for (const cluster of clusters.values()) {
    const distance = Math.hypot(point.x - cluster.center.x, point.z - cluster.center.z)
    if (distance <= cluster.radius + 1 && distance < bestDistance) {
      best = cluster
      bestDistance = distance
    }
  }
  return best
}

const setHover = (node: PlanetNode | null) => {
  const nextId = node?.id ?? null
  if (nextId === hoveredPlanetId) return

  hoveredPlanetId = nextId
  if (node) {
    tooltip.value = {
      visible: true,
      x: tooltip.value.x,
      y: tooltip.value.y,
      name: node.website.name,
      status: STATUS_TEXT[node.status],
      dotClass: STATUS_DOT[node.status]
    }
  } else {
    tooltip.value.visible = false
  }

  if (canvasRef.value) {
    canvasRef.value.style.cursor = node ? 'pointer' : 'grab'
  }
}

const onPointerDown = (event: PointerEvent) => {
  if (event.button !== 0) return
  updatePointer(event)

  pointer.down = true
  pointer.moved = false
  pointer.startX = event.clientX
  pointer.startY = event.clientY
  pointer.lastX = event.clientX
  pointer.lastY = event.clientY
  pointer.dragCandidate = null
  pointer.dragging = false
  pointer.panning = false

  const planet = pickPlanet()
  if (planet && uiStore.isEditMode) {
    pointer.dragCandidate = planet
  }
  canvasRef.value?.setPointerCapture(event.pointerId)
}

const onPointerMove = (event: PointerEvent) => {
  updatePointer(event)

  if (!pointer.down) {
    setHover(pickPlanet())
    return
  }

  const dx = event.clientX - pointer.lastX
  const dy = event.clientY - pointer.lastY
  pointer.lastX = event.clientX
  pointer.lastY = event.clientY

  if (!pointer.moved && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 6) {
    pointer.moved = true
    if (pointer.dragCandidate) {
      pointer.dragging = true
      pointer.dragCandidate.dragging = true
      setHover(null)
    } else {
      pointer.panning = true
      if (canvasRef.value) canvasRef.value.style.cursor = 'grabbing'
    }
  }

  if (pointer.dragging && pointer.dragCandidate && camera) {
    // 沿星系平面拖动星球
    raycaster.setFromCamera(pointerNdc, camera)
    const point = new THREE.Vector3()
    if (raycaster.ray.intersectPlane(galaxyPlane, point)) {
      const cluster = clusters.get(pointer.dragCandidate.clusterId)
      if (cluster) {
        pointer.dragCandidate.group.position.set(
          point.x - cluster.center.x,
          0,
          point.z - cluster.center.z
        )
      }
    }

    // 计算落点：最近的星团
    let nearest: ClusterNode | null = null
    let nearestDistance = Infinity
    const dragPoint = new THREE.Vector3()
    pointer.dragCandidate.group.getWorldPosition(dragPoint)
    for (const cluster of clusters.values()) {
      const distance = Math.hypot(dragPoint.x - cluster.center.x, dragPoint.z - cluster.center.z)
      if (distance < nearestDistance) {
        nearest = cluster
        nearestDistance = distance
      }
    }
    dropClusterId = nearest?.id ?? null
    return
  }

  if (pointer.panning) {
    const factor = cam.distance * 0.0016
    cam.goalTarget.x -= dx * factor
    cam.goalTarget.z -= dy * factor * 1.4
  }
}

const onPointerUp = (event: PointerEvent) => {
  if (!pointer.down) return
  pointer.down = false
  canvasRef.value?.releasePointerCapture(event.pointerId)

  if (pointer.dragging && pointer.dragCandidate) {
    const node = pointer.dragCandidate
    // 落点必须先取出：applyDrop 读取的是拖拽过程中算出的目标星团
    const targetClusterId = dropClusterId
    node.dragging = false
    pointer.dragCandidate = null
    pointer.dragging = false
    dropClusterId = null
    void applyDrop(node, targetClusterId)
    return
  }

  if (pointer.panning) {
    pointer.panning = false
    if (canvasRef.value) canvasRef.value.style.cursor = 'grab'
    return
  }

  if (!pointer.moved) {
    updatePointer(event)
    const planet = pickPlanet()
    if (planet) {
      if (uiStore.isEditMode) {
        emit('editWebsite', planet.website)
      } else {
        void websitesStore.recordVisit(planet.website.id)
        window.open(websitesStore.getPreferredUrl(planet.website), '_blank')
      }
    }
  }
}

const onWheel = (event: WheelEvent) => {
  event.preventDefault()
  const factor = event.deltaY > 0 ? 1.12 : 0.89
  cam.goalDistance = THREE.MathUtils.clamp(cam.goalDistance * factor, MIN_DISTANCE, MAX_DISTANCE)
}

const onContextMenu = (event: MouseEvent) => {
  event.preventDefault()
  updatePointer(event)

  const planet = pickPlanet()
  if (planet) {
    openPlanetMenu(planet, event.clientX, event.clientY)
    return
  }

  const cluster = pickCluster()
  if (cluster) {
    openClusterMenu(cluster, event.clientX, event.clientY)
  }
}

// ============ 菜单 ============
const openPlanetMenu = (node: PlanetNode, x: number, y: number) => {
  const website = node.website
  const items: ContextMenuItem[] = [
    {
      label: '打开网站',
      icon: 'open_in_new',
      action: () => {
        void websitesStore.recordVisit(website.id)
        window.open(websitesStore.getPreferredUrl(website), '_blank')
      }
    }
  ]

  if (website.back_url) {
    items.push({
      label: '打开备用链接',
      icon: 'link',
      action: () => {
        void websitesStore.recordVisit(website.id)
        window.open(website.back_url!, '_blank')
      }
    })
  }

  items.push({
    label: '检测连接',
    icon: 'wifi_tethering',
    action: () => {
      void websitesStore.checkWebsiteConnection(website)
    }
  })

  items.push({
    label: '编辑',
    icon: 'edit',
    action: () => emit('editWebsite', website)
  })

  items.push({
    label: '删除',
    icon: 'delete',
    danger: true,
    action: () => {
      void handleDeleteWebsite(website)
    }
  })

  menu.value = { visible: true, position: { x, y }, items }
}

const openClusterMenu = (cluster: ClusterNode, x: number, y: number) => {
  const items: ContextMenuItem[] = [
    {
      label: '添加网站',
      icon: 'add',
      action: () => emit('addWebsite', cluster.id)
    },
    {
      label: '修改分类',
      icon: 'tune',
      action: () => emit('editCategory', cluster.category)
    },
    {
      label: '删除分类',
      icon: 'delete',
      danger: true,
      action: () => {
        void handleDeleteCategory(cluster.category)
      }
    }
  ]

  menu.value = { visible: true, position: { x, y }, items }
}

const handleDeleteWebsite = async (website: Website) => {
  const confirmed = await toastStore.confirm({
    title: '删除网站',
    message: `确定要删除「${website.name}」吗？`,
    confirmText: '删除',
    cancelText: '取消',
    type: 'error'
  })

  if (!confirmed) return

  try {
    await websitesStore.deleteWebsite(website.id)
    toastStore.success('网站删除成功')
  } catch (error) {
    toastStore.error('删除网站失败', (error as Error).message)
  }
}

const handleDeleteCategory = async (category: Category) => {
  const confirmed = await toastStore.confirm({
    title: '删除分类',
    message: `确定要删除「${category.name}」星团吗？这将删除其中的所有星球。`,
    confirmText: '删除',
    cancelText: '取消',
    type: 'error'
  })

  if (!confirmed) return

  try {
    await websitesStore.deleteCategory(category.id)
    toastStore.success('分类删除成功')
  } catch (error) {
    toastStore.error('删除分类失败', (error as Error).message)
  }
}

// ============ 拖拽落点 ============
const applyDrop = async (node: PlanetNode, targetCategoryId: number | null) => {
  if (targetCategoryId === null) return
  const siblings = websitesStore.websites
    .filter(site => site.category_id === targetCategoryId && site.id !== node.id)
    .sort((a, b) => (b.sort_order || 0) - (a.sort_order || 0))

  const ordered = [...siblings, node.website]
  const updates = ordered
    .map((site, index) => ({
      id: site.id,
      sort_order: (ordered.length - index) * 10,
      category_id: targetCategoryId
    }))
    .filter(update => {
      const current = websitesStore.websites.find(site => site.id === update.id)
      return !!current && (current.sort_order !== update.sort_order || current.category_id !== update.category_id)
    })

  if (updates.length === 0) return

  const results = await Promise.allSettled(
    updates.map(update =>
      websitesStore.updateWebsite(update.id, {
        sort_order: update.sort_order,
        category_id: update.category_id
      })
    )
  )

  const failed = results.filter(result => result.status === 'rejected').length
  if (failed > 0) {
    toastStore.error(`${failed} 个星球移动失败`, '请刷新后重试')
    await websitesStore.fetchWebsites()
  } else {
    toastStore.success('星球已移动')
  }
}

// ============ 生命周期 ============
onMounted(() => {
  initScene()
  buildScene()
  lastTime = performance.now()
  rafId = requestAnimationFrame(animate)

  const canvas = canvasRef.value
  canvas?.addEventListener('pointerdown', onPointerDown)
  canvas?.addEventListener('pointermove', onPointerMove)
  canvas?.addEventListener('pointerup', onPointerUp)
  canvas?.addEventListener('pointercancel', onPointerUp)
  canvas?.addEventListener('wheel', onWheel, { passive: false })
  canvas?.addEventListener('contextmenu', onContextMenu)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()

  const canvas = canvasRef.value
  canvas?.removeEventListener('pointerdown', onPointerDown)
  canvas?.removeEventListener('pointermove', onPointerMove)
  canvas?.removeEventListener('pointerup', onPointerUp)
  canvas?.removeEventListener('pointercancel', onPointerUp)
  canvas?.removeEventListener('wheel', onWheel)
  canvas?.removeEventListener('contextmenu', onContextMenu)

  disposeScene()
  shared.planetGeometry.dispose()
  shared.coreGeometry.dispose()
  shared.ringGeometry.dispose()
  shared.haloTexture?.dispose()
  shared.planetTexture?.dispose()
  starField?.geometry.dispose()
  ;(starField?.material as THREE.Material | undefined)?.dispose()
  renderer?.dispose()
  renderer = null
  scene = null
  camera = null
})

watch(structureKey, () => buildScene())
watch(statusKey, () => syncStatuses())
watch(() => websitesStore.searchQuery, () => applySearch())
watch(() => uiStore.focusedCategoryId, id => focusCluster(id))
</script>
