import path from 'node:path'
import { pathToFileURL } from 'node:url'

type DefineOptions = {
  writable?: boolean
  configurable?: boolean
  enumerable?: boolean
}

/** 简化的 Object.defineProperty：默认 writable/configurable 为 true */
export function defineValue(
  target: object,
  key: PropertyKey,
  value: unknown,
  options: DefineOptions = {},
) {
  Object.defineProperty(target, key, {
    value,
    writable: options.writable ?? true,
    configurable: options.configurable ?? true,
    enumerable: options.enumerable ?? false,
  })
}

/** 本地路径 -> import() 可用的 file URL */
export function toFileUrl(filePath: string): string {
  return pathToFileURL(path.resolve(filePath)).href
}

/** 非 null 的 object，或 function */
export function isObject(value: unknown): value is object {
  return (
    (typeof value === 'object' && value !== null) || typeof value === 'function'
  )
}

/** 读取 JSON 形式的环境变量；缺失时用 fallback，解析失败告警后回落到 fallback */
export function parseJsonEnv<T>(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: T,
): T {
  const raw = env[key]
  if (raw === undefined || raw === '') {
    return fallback
  }
  try {
    return JSON.parse(raw) as T
  } catch (error) {
    console.warn(`[env] ${key} 解析失败:`, error)
    return fallback
  }
}
