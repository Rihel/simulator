import { describe, expect, it } from 'vitest'
import {
  findGlobalKey,
  getGlobalValue,
  resolveGlobalOwner,
} from '../src/common/global-path.js'

describe('findGlobalKey', () => {
  it('找到顶层全局对应的属性名', () => {
    expect(findGlobalKey(Date)).toBe('Date')
    expect(findGlobalKey(Math)).toBe('Math')
  })

  it('找不到时返回 undefined', () => {
    expect(findGlobalKey({})).toBeUndefined()
  })
})

describe('getGlobalValue', () => {
  it('按路径取值', () => {
    expect(getGlobalValue(['Math', 'max'])).toBe(Math.max)
    expect(getGlobalValue(['JSON'])).toBe(JSON)
  })

  it('路径不存在时抛错', () => {
    expect(() => getGlobalValue(['Math', 'nope'])).toThrow(
      '找不到全局属性 Math.nope',
    )
  })
})

describe('resolveGlobalOwner', () => {
  it('返回宿主对象和末端 key', () => {
    const resolved = resolveGlobalOwner(['Math', 'random'])
    expect(resolved?.owner).toBe(Math)
    expect(resolved?.key).toBe('random')
  })

  it('顶层路径的宿主是 globalThis', () => {
    expect(resolveGlobalOwner(['Date'])?.owner).toBe(globalThis)
  })

  it('路径不存在时返回 null', () => {
    expect(resolveGlobalOwner(['NotExists', 'x'])).toBeNull()
  })
})
