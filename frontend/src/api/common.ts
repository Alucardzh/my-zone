// API 通用函数

// 请求队列接口
interface QueuedRequest {
  input: RequestInfo | URL
  init?: RequestInit
  resolve: (value: Response) => void
  reject: (reason?: any) => void
}

// 保存原始的 fetch，避免递归调用
const originalFetch = window.fetch

// 正在刷新token的标志
let isRefreshing = false
// 等待重试的请求队列
let requestQueue: QueuedRequest[] = []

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

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {

  // 如果正在刷新token，将请求加入队列
  if (isRefreshing) {
    return new Promise<Response>((resolve, reject) => {
      requestQueue.push({ input, init, resolve, reject })
    })
  }

  try {
    const response = await executeRequest(input, init)

    // 处理 401 未授权错误
    if (response.status === 401) {
      const refreshTokenValue = localStorage.getItem('refresh_token')

      // 如果没有refresh token，直接跳转登录
      if (!refreshTokenValue) {
        localStorage.removeItem('access_token')
        if (window.location.pathname !== '/login') {
          window.location.href = '/login'
        }
        return response
      }

      // 开始刷新token
      isRefreshing = true

      try {
        const refreshed = await refreshToken()

        if (refreshed) {
          // 刷新成功，处理队列中的请求
          isRefreshing = false
          processQueue(null)

          // 重新执行当前请求
          return await executeRequest(input, init)
        } else {
          // 刷新失败，清除认证信息并跳转登录
          localStorage.removeItem('access_token')
          localStorage.removeItem('refresh_token')
          isRefreshing = false
          processQueue(new Error('认证已过期'))

          if (window.location.pathname !== '/login') {
            window.location.href = '/login'
          }

          return response
        }
      } catch (error) {
        // 刷新过程中出错
        localStorage.removeItem('access_token')
        localStorage.removeItem('refresh_token')
        isRefreshing = false
        processQueue(error instanceof Error ? error : new Error('刷新token失败'))

        if (window.location.pathname !== '/login') {
          window.location.href = '/login'
        }

        return response
      }
    }

    return response
  } catch (error) {
    throw error
  }
}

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

