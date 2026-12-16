const maxBodyBytes = 1024 * 1024
const maxReplyLength = 65_536
const roles = new Set(['system', 'developer', 'user', 'assistant'])

// Keep the caller's local session, provenance and memory metadata off the wire.
function wireMessages(messages) {
  if (!Array.isArray(messages) || !messages.length) throw new Error('请提供对话消息')
  return messages.map(message => {
    if (!roles.has(message?.role) || typeof message.content !== 'string') {
      throw new Error('模型消息必须包含有效角色和纯文本内容')
    }
    return { role: message.role, content: message.content }
  })
}

function chatUrl(baseUrl) {
  const invalid = '模型服务地址应以 /v1 结尾，且不能包含登录信息、参数或片段'
  if (typeof baseUrl !== 'string' || !/^https?:\/\//i.test(baseUrl)
      || /[\\\s?#@]/.test(baseUrl) || !URL.canParse(baseUrl)) throw new Error(invalid)
  const url = new URL(baseUrl)
  if (url.username || url.password || !/\/v1\/?$/.test(url.pathname)) throw new Error(invalid)
  const local = url.hostname === 'localhost' || url.hostname === '[::1]'
    || /^127\.\d+\.\d+\.\d+$/.test(url.hostname)
  if (url.protocol !== 'https:' && !local) throw new Error('非本机模型服务必须使用 HTTPS')
  url.pathname = url.pathname.replace(/\/$/, '') + '/chat/completions'
  return url.href
}

export class ModelError extends Error {}

async function readReply(response, signal) {
  if (response.redirected) throw new ModelError('模型服务不允许重定向')
  if (!response.ok) {
    const status = Number.isInteger(response.status) ? response.status : 'unknown'
    throw new ModelError(`模型请求失败（HTTP ${status}）`)
  }
  // Count decoded bytes even when the server streams or compresses the JSON.
  if (!response.body) throw new ModelError('模型未返回有效的文本回复')
  const reader = response.body.getReader()
  const cancel = () => reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  const chunks = []
  let size = 0
  try {
    if (signal.aborted) cancel()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBodyBytes) {
        cancel()
        throw new ModelError('模型响应超过 1 MiB')
      }
      chunks.push(value)
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
  } catch {
    throw new ModelError('模型响应不是有效的 JSON')
  }
  const text = data?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) throw new ModelError('模型未返回有效的文本回复')
  if (text.length > maxReplyLength) throw new ModelError('模型文本回复超过长度上限')
  return text
}

export function createModel({ baseUrl, apiKey, model, timeoutMs = 60_000, fetchImpl = globalThis.fetch } = {}) {
  const endpoint = chatUrl(baseUrl)
  if (typeof model !== 'string' || !model.trim()) throw new Error('请指定模型名称')
  if (apiKey != null && (typeof apiKey !== 'string' || /[\r\n]/.test(apiKey))) throw new Error('模型密钥格式无效')
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new Error('模型超时必须是有效的正整数毫秒数')
  }
  const id = model.trim()
  return {
    id,
    async complete(messages, { signal } = {}) {
      if (signal?.aborted) throw new Error('模型请求已取消')
      const body = JSON.stringify({ model: id, messages: wireMessages(messages), stream: false })
      const headers = { 'Content-Type': 'application/json' }
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`

      const controller = new AbortController()
      const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      const cancelled = new Promise((_, reject) => {
        combined.addEventListener('abort', () => reject(new Error()), { once: true })
      })
      try {
        const request = async () => {
          const res = await fetchImpl(endpoint, { method: 'POST', headers, body, redirect: 'error', signal: combined })
          return readReply(res, combined)
        }
        return await Promise.race([request(), cancelled])
      } catch (err) {
        // Transport errors and provider responses may contain credentials or private messages.
        if (signal?.aborted) throw new Error('模型请求已取消')
        if (controller.signal.aborted) throw new Error('模型请求超时')
        if (err instanceof ModelError) throw err
        throw new Error('无法连接模型服务，请检查服务地址和网络')
      } finally {
        clearTimeout(timer)
        controller.abort()
      }
    },
  }
}

export function createDemoModel() {
  return {
    id: 'offline-demo',
    async complete(messages, { signal } = {}) {
      if (signal?.aborted) throw new Error('模型请求已取消')
      const count = wireMessages(messages).length
      return `【离线演示】本轮已组装 ${count} 条消息，未联网或调用推理模型。`
    },
  }
}
