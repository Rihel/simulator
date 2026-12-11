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
