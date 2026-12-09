import { afterEach, describe, expect, it } from 'vitest'
import { SandboxProxy } from '../src/preload/sandbox-proxy.js'

const globalScope = globalThis as Record<string, any>

afterEach(() => {
  delete globalScope.__SandboxWidget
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
