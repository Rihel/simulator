export type MessagePayload = {
  type: string
  data: any
}

/**
 * IPC 传输层：父进程传 execa 子进程，worker 传 execa 的顶层 IPC 方法。
 * 两边都走 execa 的 IPC 封装，不再自己操作 child.send / process.on('message')。
 */
export type ProtocolTransport = {
  sendMessage(message: MessagePayload): Promise<void>
  getEachMessage(): AsyncIterableIterator<unknown>
}

type MessageHandler = (payload: MessagePayload) => Promise<void> | void

export class SandboxProtocol {
  private handlers = new Map<string, Set<MessageHandler>>()
  private reading = false

  constructor(private transport: ProtocolTransport) {}

  async sendMessage(type: string, data: any) {
    await this.transport.sendMessage({ type, data })
  }

  /** 注册消息处理器；同一个 type 可以注册多个，首个注册会启动读取循环 */
  onMessage(type: string, cb: MessageHandler) {
    const handlers = this.handlers.get(type) ?? new Set<MessageHandler>()
    handlers.add(cb)
    this.handlers.set(type, handlers)

    if (!this.reading) {
      this.reading = true
      void this.readLoop()
    }
  }

  private async readLoop() {
    try {
      for await (const message of this.transport.getEachMessage()) {
        const payload = this.parse(message)
        if (!payload) {
          continue
        }

        for (const handler of this.handlers.get(payload.type) ?? []) {
          try {
            await handler(payload)
          } catch (error) {
            console.error('Error handling message:', error)
          }
        }
      }
    } catch (error) {
      console.error('IPC 读取失败:', error)
    }
  }

  /** 校验消息形状；非法消息只告警并丢弃，不打断后续消息 */
  private parse(message: unknown): MessagePayload | null {
    if (typeof message !== 'object' || message === null) {
      console.error('Invalid message format')
      return null
    }

    const payload = message as Partial<MessagePayload>
    if (typeof payload.type !== 'string' || payload.type.length === 0) {
      console.error('Message missing type')
      return null
    }

    return { type: payload.type, data: payload.data }
  }
}
