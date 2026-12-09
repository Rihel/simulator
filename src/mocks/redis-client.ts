import * as original from 'sandbox:original:@redis/client'

export * from 'sandbox:original:@redis/client'

/**
 * 把沙箱的 redis key 前缀注入到客户端：
 * 应用照常 `createClient({ url })`，完全不知道前缀存在；
 * 这里在创建客户端时把 REDIS_KEY_PREFIX 加到 keyPrefix 上。
 */
export function createClient(options: any = {}) {
  const prefix = process.env.REDIS_KEY_PREFIX
  if (!prefix) {
    return original.createClient(options)
  }

  // 应用自己配了 keyPrefix 时保留它，排在沙箱前缀之后
  const appPrefix =
    typeof options.keyPrefix === 'string' ? options.keyPrefix : ''

  return original.createClient({
    ...options,
    keyPrefix: `${prefix}${appPrefix}`,
  })
}
