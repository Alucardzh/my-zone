// API 通用函数

// 请求队列接口
interface QueuedRequest {
  input: RequestInfo | URL
  init?: RequestInit
  resolve: (value: Response) => void
  reject: (reason?: any) => void
}

// 保存原始的 fetch（绑定 window，避免 Illegal invocation），避免递归调用
const originalFetch = window.fetch.bind(window)

/**
 * 原始 fetch：用于探测第三方 URL 连通性等不应携带认证信息的请求。
 * 注意：不要用它请求本站 /api/ 接口，否则不会附带 Authorization。
 */
export const rawFetch = originalFetch

// 正在刷新 token 的 Promise（同一时刻只允许一次刷新，避免 refresh_token 被并发轮换）
let refreshPromise: Promise<boolean> | null = null
// 等待重试的请求队列
let requestQueue: QueuedRequest[] = []

// 判断是否为需要认证拦截的本站 API 请求
const resolveUrl = (input: RequestInfo | URL): URL | null => {
  try {
    if (typeof input === 'string') return new URL(input, window.location.origin)
    if (input instanceof URL) return input
    return new URL(input.url, window.location.origin)
  } catch {
    return null
  }
}

const isApiRequest = (input: RequestInfo | URL): boolean => {
  const url = resolveUrl(input)
  return !!url && url.origin === window.location.origin && url.pathname.startsWith('/api/')
}

// 认证相关接口自身返回 401 时不做刷新（避免密码错误触发刷新/登出）
const isAuthEndpoint = (input: RequestInfo | URL): boolean => {
  const url = resolveUrl(input)
  if (!url) return false
  return url.pathname.startsWith('/api/auth/login') || url.pathname.startsWith('/api/auth/refresh')
}

// 获取认证 header
export const getAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  const token = localStorage.getItem('access_token')
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  return headers
}

// 处理请求队列
const processQueue = (error: Error | null = null) => {
  for (const request of requestQueue) {
    if (error) {
      request.reject(error)
    } else {
      // 重新执行请求
      executeRequest(request.input, request.init)
        .then(request.resolve)
        .catch(request.reject)
    }
  }
  requestQueue = []
}

// 执行请求（使用原始fetch，避免递归）
const executeRequest = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const headers = new Headers(init?.headers)
  const token = localStorage.getItem('access_token')
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const modifiedInit: RequestInit = {
    ...init,
    headers
  }

  return originalFetch(input, modifiedInit)
}

// 尝试刷新token
const refreshToken = async (): Promise<boolean> => {
  const refreshTokenValue = localStorage.getItem('refresh_token')
  if (!refreshTokenValue) {
    return false
  }

  try {
    const response = await originalFetch('/api/auth/refresh', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        refresh_token: refreshTokenValue
      }),
    })

    if (!response.ok) {
      return false
    }

    const data = await response.json()
    localStorage.setItem('access_token', data.access_token)
    if (data.refresh_token) {
      localStorage.setItem('refresh_token', data.refresh_token)
    }

    return true
  } catch (error) {
    console.error('Refresh token failed:', error)
    return false
  }
}

// 并发 401 时共享同一次刷新，避免多次刷新把 refresh_token 轮换掉导致被登出
const refreshTokenOnce = (): Promise<boolean> => {
  if (!refreshPromise) {
    refreshPromise = refreshToken().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

// 清除认证信息并跳转登录
const clearAuthAndRedirect = () => {
  localStorage.removeItem('access_token')
  localStorage.removeItem('refresh_token')

  if (window.location.pathname !== '/login') {
    window.location.href = '/login'
  }
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  // 非本站 API 请求（例如第三方 URL 连通性探测）直接放行：
  // 不注入 Authorization，也不做 401 刷新/登出处理
  if (!isApiRequest(input)) {
    return originalFetch(input, init)
  }

  // 正在刷新token，将请求加入队列
  if (refreshPromise) {
    return new Promise<Response>((resolve, reject) => {
      requestQueue.push({ input, init, resolve, reject })
    })
  }

  try {
    const response = await executeRequest(input, init)

    // 处理 401 未授权错误
    if (response.status === 401) {
      // 登录/刷新接口自身的 401 直接返回
      if (isAuthEndpoint(input)) {
        return response
      }

      const refreshTokenValue = localStorage.getItem('refresh_token')

      // 如果没有refresh token，直接跳转登录
      if (!refreshTokenValue) {
        clearAuthAndRedirect()
        return response
      }

      // 开始刷新token（并发 401 共享同一次刷新）
      try {
        const refreshed = await refreshTokenOnce()

        if (refreshed) {
          // 刷新成功，处理队列中的请求
          processQueue(null)

          // 重新执行当前请求
          return await executeRequest(input, init)
        } else {
          // 刷新失败，清除认证信息并跳转登录
          clearAuthAndRedirect()
          processQueue(new Error('认证已过期'))
          return response
        }
      } catch (error) {
        // 刷新过程中出错
        clearAuthAndRedirect()
        processQueue(error instanceof Error ? error : new Error('刷新token失败'))
        return response
      }
    }

    // 429 限流：写操作自动等待 Retry-After 后重试一次（2026-12-14，
    // 编辑密集操作偶发限流的兜底；GET 不重试，避免放大量）
    if (response.status === 429) {
      const method = (init?.method ?? 'GET').toUpperCase()
      const isWrite = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)
      const retryAfter = Math.min(Number(response.headers.get('Retry-After') ?? 1) || 1, 5)
      if (isWrite && !(init as RetryInit)?._retried429) {
        await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000))
        return window.fetch(input, { ...init, _retried429: true } as RequestInit)
      }
    }

    return response
  } catch (error) {
    throw error
  }
}

/** 429 重试标记：挂到 RequestInit 上防止无限重试 */
type RetryInit = RequestInit & { _retried429?: boolean }

// 处理 API 错误
export class ApiError extends Error {
  constructor(
    message: string,
    public statusCode?: number,
    public details?: any
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

// 统一的错误处理
export const handleApiError = (error: unknown): string => {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return '发生未知错误'
}
