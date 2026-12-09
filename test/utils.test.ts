import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  defineValue,
  isObject,
  parseJsonEnv,
  toFileUrl,
} from '../src/common/utils.js'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('defineValue', () => {
  it('默认 writable/configurable 为 true，enumerable 为 false', () => {
    const target: Record<string, unknown> = {}
    defineValue(target, 'foo', 1)

    expect(target.foo).toBe(1)
    const descriptor = Object.getOwnPropertyDescriptor(target, 'foo')!
    expect(descriptor.writable).toBe(true)
    expect(descriptor.configurable).toBe(true)
    expect(descriptor.enumerable).toBe(false)
  })

  it('可以保留原属性的可枚举性', () => {
    const target = { foo: 1 }
    defineValue(target, 'foo', 2, { enumerable: true })

    expect(target.foo).toBe(2)
    expect(Object.getOwnPropertyDescriptor(target, 'foo')!.enumerable).toBe(true)
  })
})

describe('toFileUrl', () => {
  it('把相对路径转成 file URL', () => {
    const url = toFileUrl('src/common/utils.ts')
    expect(url.startsWith('file://')).toBe(true)
    expect(url.endsWith('/src/common/utils.ts')).toBe(true)
  })
})

describe('isObject', () => {
  it('object / array / function 返回 true', () => {
    expect(isObject({})).toBe(true)
    expect(isObject([])).toBe(true)
    expect(isObject(() => {})).toBe(true)
  })

  it('null / undefined / 基础类型返回 false', () => {
    expect(isObject(null)).toBe(false)
    expect(isObject(undefined)).toBe(false)
    expect(isObject(1)).toBe(false)
    expect(isObject('x')).toBe(false)
  })
})

describe('parseJsonEnv', () => {
  it('解析合法的 JSON 环境变量', () => {
    const value = parseJsonEnv<{ a: number }>(
      { SANDBOX_TEST: '{"a":1}' },
      'SANDBOX_TEST',
      {},
    )
    expect(value).toEqual({ a: 1 })
  })

  it('缺失时返回 fallback', () => {
    expect(parseJsonEnv({}, 'SANDBOX_TEST', { fallback: true })).toEqual({
      fallback: true,
    })
  })

  it('非法 JSON 时告警并返回 fallback', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(parseJsonEnv({ SANDBOX_TEST: '{bad' }, 'SANDBOX_TEST', [])).toEqual(
      [],
    )
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
