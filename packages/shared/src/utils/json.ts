/** 解析 JSON；失败时调用 onError 并返回 fallback。 */
export function parseJson<T>(text: string, fallback: T, onError?: (error: unknown) => void): T {
  try {
    return JSON.parse(text) as T
  } catch (error) {
    onError?.(error)
    return fallback
  }
}

/** 读取 JSON 形式的环境变量；缺失时用 fallback，解析失败告警后回落到 fallback。 */
export function parseJsonEnv<T>(env: NodeJS.ProcessEnv, key: string, fallback: T): T {
  const raw = env[key]
  if (raw === undefined || raw === '') {
    return fallback
  }
  return parseJson(raw, fallback, (error) => {
    console.warn(`[env] ${key} 解析失败:`, error)
  })
}
