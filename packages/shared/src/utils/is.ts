/**
 * 类型断言。取自 billy-cli 的 @repo/shared，去掉 lodash 依赖后按需精简。
 */

/** 非 null 的 object，或 function */
export function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

export function isFunction(value: unknown): value is (...args: any[]) => any {
  return typeof value === 'function'
}
