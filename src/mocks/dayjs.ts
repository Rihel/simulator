import original from 'sandbox:original:dayjs'

/**
 * 示例 npm 模块劫持：在格式化结果后面加标记。
 * mock 模块通过 `sandbox:original:<包名>` 拿到原模块，再决定怎么包装它。
 */
function mockedDayjs(...args: any[]) {
  const instance = original(...args)
  const format = instance.format.bind(instance)
  instance.format = (...formatArgs: any[]) =>
    `${format(...formatArgs)} [mocked]`
  return instance
}

export default mockedDayjs
