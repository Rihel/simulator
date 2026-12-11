/** 找到 target 挂在 globalThis 顶层上的那个属性名，比如 Date -> 'Date' */
export function findGlobalKey(target: any): string | undefined {
  for (const key of Object.getOwnPropertyNames(globalThis)) {
    let value: any
    try {
      value = (globalThis as any)[key]
    } catch {
      continue
    }
    if (value === target) return key
  }
  return undefined
}

/** 按路径从 globalThis 上取值，比如 ['Math','random'] */
export function getGlobalValue(keys: string[]) {
  let value: any = globalThis
  for (const key of keys) {
    value = value?.[key]
  }
  if (value === undefined) {
    throw new Error(`找不到全局属性 ${keys.join('.')}`)
  }
  return value
}

/** 找到路径末端的宿主对象，比如 ['Math','random'] -> { owner: Math, key: 'random' } */
export function resolveGlobalOwner(keys: string[]) {
  let owner: any = globalThis
  for (const key of keys.slice(0, -1)) {
    owner = owner?.[key]
    if (owner === undefined || owner === null) return null
  }
  return { owner, key: keys[keys.length - 1]! }
}
