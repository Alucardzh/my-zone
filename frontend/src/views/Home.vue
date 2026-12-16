<template>
  <div class="relative h-full w-full">
    <!-- 星团视图 -->
    <GalaxyView
      @edit-website="handleEditWebsite"
      @add-website="handleAddWebsite"
      @edit-category="handleEditCategory"
    />

    <!-- 添加分类对话框 -->
    <Teleport to="body">
      <div
        v-if="showAddCategoryDialog"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
        @click.self="showAddCategoryDialog = false"
      >
        <div class="w-full max-w-md rounded-3xl border border-white/10 bg-[#0d1322]/95 p-6 shadow-2xl">
          <h3 class="mb-4 text-xl font-bold text-white">创建新星团</h3>

          <div class="space-y-4">
            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">
                分类名称 <span class="text-red-400">*</span>
              </label>
              <input
                v-model="newCategory.name"
                type="text"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="例如：生产力工具"
              />
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">选择图标（可选）</label>
              <IconPicker v-model="newCategory.icon" />
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">排序（数字越大越靠前）</label>
              <input
                v-model.number="newCategory.sort_order"
                type="number"
                min="0"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="0"
              />
            </div>
          </div>

          <div class="mt-6 flex gap-3">
            <button
              type="button"
              class="flex-1 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10"
              @click="showAddCategoryDialog = false"
            >
              取消
            </button>
            <button
              type="button"
              class="flex-1 rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="!newCategory.name"
              @click="handleCreateCategory"
            >
              创建
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 编辑分类对话框 -->
    <Teleport to="body">
      <div
        v-if="showEditCategoryDialog"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
        @click.self="closeEditCategoryDialog"
      >
        <div class="w-full max-w-md rounded-3xl border border-white/10 bg-[#0d1322]/95 p-6 shadow-2xl">
          <h3 class="mb-4 text-xl font-bold text-white">修改星团</h3>

          <div class="space-y-4">
            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">
                分类名称 <span class="text-red-400">*</span>
              </label>
              <input
                v-model="categoryForm.name"
                type="text"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
              />
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">图标</label>
              <IconPicker v-model="categoryForm.icon" />
            </div>
          </div>

          <div class="mt-6 flex gap-3">
            <button
              type="button"
              class="flex-1 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10"
              @click="closeEditCategoryDialog"
            >
              取消
            </button>
            <button
              type="button"
              class="flex-1 rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="!categoryForm.name"
              @click="handleSaveCategory"
            >
              保存
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 添加 / 编辑网站对话框 -->
    <Teleport to="body">
      <div
        v-if="showWebsiteDialog"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
        @click.self="closeWebsiteDialog"
      >
        <div class="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/10 bg-[#0d1322]/95 p-6 shadow-2xl">
          <h3 class="mb-4 text-xl font-bold text-white">
            {{ editingWebsite ? '编辑星球' : '添加星球' }}
          </h3>

          <div class="space-y-4">
            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">
                网站名称 <span class="text-red-400">*</span>
              </label>
              <input
                v-model="websiteForm.name"
                type="text"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="例如：Google"
              />
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">
                网站地址 <span class="text-red-400">*</span>
              </label>
              <input
                v-model="websiteForm.url"
                type="url"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="https://example.com"
                @blur="normalizeUrl('url')"
              />
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">备用链接（可选）</label>
              <input
                v-model="websiteForm.back_url"
                type="url"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="https://backup.example.com"
                @blur="normalizeUrl('back_url')"
              />
              <p class="mt-1 text-xs text-slate-500">主链接不可达时，星球会亮起蓝色光环</p>
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">图标地址（可选）</label>
              <input
                v-model="websiteForm.icon_url"
                type="url"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="http://192.168.3.10:3430/icons/favicon.svg"
              />
              <p class="mt-1 text-xs text-slate-500">
                填了则优先抓这个地址的图标（内网自建服务等主站找不到图标的场景）；留空自动探测
              </p>
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">描述（可选）</label>
              <textarea
                v-model="websiteForm.description"
                rows="2"
                class="w-full resize-none rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="简短描述这个网站..."
              />
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">所属星团</label>
              <select
                v-model="currentCategoryId"
                class="w-full rounded-xl border border-white/10 bg-[#111a2e] px-3.5 py-2.5 text-sm text-white focus:border-primary-400 focus:outline-none"
              >
                <option :value="0">不改动</option>
                <option
                  v-for="category in websitesStore.categories"
                  :key="category.id"
                  :value="category.id"
                >
                  {{ category.name }}
                </option>
              </select>
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-slate-300">排序（数字越大越靠前）</label>
              <input
                v-model.number="websiteForm.sort_order"
                type="number"
                min="0"
                class="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-primary-400 focus:outline-none"
                placeholder="0"
              />
            </div>
          </div>

          <div class="mt-6 flex gap-3">
            <button
              type="button"
              class="flex-1 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10"
              @click="closeWebsiteDialog"
            >
              取消
            </button>
            <button
              type="button"
              class="flex-1 rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="!websiteForm.name || !websiteForm.url"
              @click="handleSaveWebsite"
            >
              {{ editingWebsite ? '保存' : '添加' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useWebsitesStore, type WebsiteCreateInput } from '@/stores/websites'
import { useUIStore } from '@/stores/ui'
import { useToastStore } from '@/stores/toast'
import GalaxyView from '@/components/galaxy/GalaxyView.vue'
import IconPicker from '@/components/common/IconPicker.vue'
import type { Category, Website } from '@/types'

const websitesStore = useWebsitesStore()
const uiStore = useUIStore()
const toastStore = useToastStore()
const route = useRoute()

// ============ 分类对话框 ============
const showAddCategoryDialog = ref(false)
const newCategory = ref({ name: '', icon: 'bookmark', sort_order: 0 })

const showEditCategoryDialog = ref(false)
const editingCategory = ref<Category | null>(null)
const categoryForm = ref({ name: '', icon: 'bookmark' })

// 侧边栏触发「添加分类」
watch(
  () => uiStore.addCategoryRequest,
  () => {
    newCategory.value = { name: '', icon: 'bookmark', sort_order: 0 }
    showAddCategoryDialog.value = true
  }
)

const handleCreateCategory = async () => {
  if (!newCategory.value.name) return

  try {
    await websitesStore.addCategory({
      name: newCategory.value.name,
      icon: newCategory.value.icon || 'bookmark',
      sort_order: newCategory.value.sort_order || 0
    })

    newCategory.value = { name: '', icon: 'bookmark', sort_order: 0 }
    showAddCategoryDialog.value = false
    toastStore.success('星团创建成功')
  } catch (error) {
    console.error('Failed to create category:', error)
    toastStore.error('创建分类失败', (error as Error).message)
  }
}

const handleEditCategory = (category: Category) => {
  editingCategory.value = category
  categoryForm.value = { name: category.name, icon: category.icon || 'bookmark' }
  showEditCategoryDialog.value = true
}

const closeEditCategoryDialog = () => {
  showEditCategoryDialog.value = false
  editingCategory.value = null
}

const handleSaveCategory = async () => {
  if (!editingCategory.value || !categoryForm.value.name) return

  try {
    await websitesStore.updateCategory(editingCategory.value.id, {
      name: categoryForm.value.name,
      icon: categoryForm.value.icon || 'bookmark'
    })
    closeEditCategoryDialog()
    toastStore.success('星团已更新')
  } catch (error) {
    toastStore.error('更新分类失败', (error as Error).message)
  }
}

// ============ 网站对话框 ============
const showWebsiteDialog = ref(false)
const editingWebsite = ref<Website | null>(null)
const currentCategoryId = ref<number>(0)
const websiteForm = ref({
  name: '',
  url: '',
  back_url: '',
  description: '',
  icon: '',
  icon_url: '',
  sort_order: 0
})

// 自动补全 URL 协议
const normalizeUrl = (field: 'url' | 'back_url') => {
  const value = websiteForm.value[field]
  if (!value) return

  if (!/^https?:\/\//i.test(value)) {
    websiteForm.value[field] = `https://${value}`
  }
}

const handleAddWebsite = (categoryId: number) => {
  currentCategoryId.value = categoryId
  editingWebsite.value = null
  websiteForm.value = {
    name: '',
    url: '',
    back_url: '',
    description: '',
    icon: '',
    icon_url: '',
    sort_order: 0
  }
  showWebsiteDialog.value = true
}

const handleEditWebsite = (website: Website) => {
  editingWebsite.value = website
  currentCategoryId.value = website.category_id || 0
  websiteForm.value = {
    name: website.name,
    url: website.url,
    back_url: website.back_url || '',
    description: website.description || '',
    icon: website.icon || '',
    icon_url: website.icon_url || '',
    sort_order: website.sort_order || 0
  }
  showWebsiteDialog.value = true
}

const handleSaveWebsite = async () => {
  if (!websiteForm.value.name || !websiteForm.value.url) return

  normalizeUrl('url')
  if (websiteForm.value.back_url) {
    normalizeUrl('back_url')
  }

  const isEditing = !!editingWebsite.value

  // 组装提交数据
  const payload: WebsiteCreateInput = {
    name: websiteForm.value.name,
    url: websiteForm.value.url,
    // 空值用 null 提交（后端 exclude_unset 会识别为"清空该字段"），不能用 undefined
    back_url: websiteForm.value.back_url || null,
    description: websiteForm.value.description || null,
    icon: websiteForm.value.icon || undefined,
    icon_url: websiteForm.value.icon_url || null,
    sort_order: websiteForm.value.sort_order || 0
  }

  // 分类选择「不改动」(0) 时不提交 category_id：
  // 否则后端会按 id=0 查分类并返回 404「未发现分类」，导致保存失败
  if (currentCategoryId.value > 0) {
    payload.category_id = currentCategoryId.value
  }

  try {
    if (editingWebsite.value) {
      await websitesStore.updateWebsite(editingWebsite.value.id, payload)
    } else {
      await websitesStore.addWebsite(payload)
    }

    closeWebsiteDialog()
    toastStore.success(isEditing ? '星球已更新' : '星球添加成功')
  } catch (error) {
    console.error('Failed to save website:', error)
    toastStore.error('保存网站失败', (error as Error).message)
  }
}

const closeWebsiteDialog = () => {
  showWebsiteDialog.value = false
  editingWebsite.value = null
  websiteForm.value = {
    name: '',
    url: '',
    back_url: '',
    description: '',
    icon: '',
    icon_url: '',
    sort_order: 0
  }
}

// 开发预览（仅开发环境的 /dev/starmap）：把 store 换成模拟数据的沙盒——预览期间 store 的写动作不调接口，
// 见 stores/websites.ts 的 enterPreview。
// 动态 import 必须留在 import.meta.env.DEV 的判断里面：生产构建下 import.meta.env.DEV 为 false，整段被裁剪，
// 模拟数据不进生产包
const isPreviewRoute = () => import.meta.env.DEV && route.meta.mockData === true
const enterPreview = async () => {
  if (import.meta.env.DEV) {
    const { buildMockData, mockVariantFromLocation } = await import(
      '@/components/galaxy/dev/mockData'
    )
    const mock = buildMockData(mockVariantFromLocation())
    websitesStore.enterPreview(mock.categories, mock.websites)
  }
}

onMounted(async () => {
  if (isPreviewRoute()) {
    await enterPreview()
    return
  }
  await websitesStore.initData()
})

// 应用内在 / 与 /dev/starmap 之间切换时，两条路由共用本组件、不会重新挂载：预览的注入与撤销要跟着路由走。
// 进入预览：注入模拟数据；离开预览：撤销并加载真实数据。首次挂载由上面的 onMounted 处理，这里不重复请求
watch(isPreviewRoute, async isPreview => {
  if (isPreview) {
    await enterPreview()
    return
  }
  websitesStore.leavePreview()
  await websitesStore.initData()
})

// 预览途中本组件被直接卸载（比如跳去登录页）时上面的监听不再触发：卸载时撤掉沙盒，模拟数据不会留在 store 里
onBeforeUnmount(() => {
  if (websitesStore.isPreview) websitesStore.leavePreview()
})
</script>
