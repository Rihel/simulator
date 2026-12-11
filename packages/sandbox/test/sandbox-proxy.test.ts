import { afterEach, describe, expect, it } from 'vitest'
import { applyGlobalProxy, SandboxProxy } from '../src/preload/sandbox-proxy.js'

const globalScope = globalThis as Record<string, any>

afterEach(() => {
  delete globalScope.__SandboxWidget
  delete globalScope.__TestClass
  delete globalScope.__TestNamespace
})

describe('SandboxProxy', () => {
  it('proxy 立即应用，uninstall 后还原', async () => {
    class Widget {
      greet() {
        return 'hi'
      }
      static create() {
        return new Widget()
      }
    }
    globalScope.__SandboxWidget = Widget

    const sandboxProxy = new SandboxProxy()
    await sandboxProxy.proxy('__SandboxWidget', {
      instancesMethods: {
        greet: (original) => `${original()}!`,
      },
      staticMethods: {
        create: (original) => original(),
      },
    })

    expect(new globalScope.__SandboxWidget().greet()).toBe('hi!')

    await sandboxProxy.uninstall()

    expect(new Widget().greet()).toBe('hi')
    expect(new Widget().constructor).toBe(Widget)
  })
})

describe('applyGlobalProxy', () => {
  it('拦截 construct / 静态方法 / 实例方法，并能整体还原', () => {
    class Box {
      constructor(public value: number) {}
      hi() {
        return 'hi'
      }
      static make(value: number) {
        return new Box(value)
      }
    }
    globalScope.__TestClass = Box

    const restore = applyGlobalProxy(Box, ['__TestClass'], {
      construct: (target, args, newTarget) => Reflect.construct(target, [args[0] * 2], newTarget),
      staticMethods: {
        make: (original, value: number) => original(value + 1),
      },
      instancesMethods: {
        hi: (original) => `${original()}!`,
      },
    })

    const proxyClass = globalScope.__TestClass
    expect(new proxyClass(2).value).toBe(4)
    expect(proxyClass.make(1).value).toBe(2)
    expect(new proxyClass(1).hi()).toBe('hi!')
    expect(new proxyClass(1).constructor).toBe(proxyClass)

    restore()

    expect(new Box(2).value).toBe(2)
    expect(Box.make(1).value).toBe(1)
    expect(new Box(1).hi()).toBe('hi')
    expect(new Box(1).constructor).toBe(Box)
  })

  it('支持嵌套全局路径', () => {
    const namespace = { value: () => 'original' }
    globalScope.__TestNamespace = namespace

    const restore = applyGlobalProxy(namespace.value, ['__TestNamespace', 'value'], {
      apply: () => 'patched',
    })

    expect(globalScope.__TestNamespace.value()).toBe('patched')
    restore()
    expect(globalScope.__TestNamespace.value()).toBe('original')
  })
})
