/**
 * mock 模块里用 `import original from 'sandbox:original:<包名>'`
 * 拿到被劫持前的原模块。
 */
declare module 'sandbox:original:*' {
  const original: any
  export default original
}

declare module 'sandbox:original:@redis/client' {
  export * from '@redis/client'
}
