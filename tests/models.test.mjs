import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemoModel, createModel } from '../lib/models.mjs'

const config = { baseUrl: 'https://model.invalid/api/v1/', model: 'example-local' }
const messages = [{ role: 'system', content: '作家' }, { role: 'user', content: '写一首歌' }]
const answer = content => Response.json({ choices: [{ message: { content } }] })

test('the offline demo is explicit and does not echo private context', async () => {
  const demo = createDemoModel()
  assert.equal(demo.id, 'offline-demo')
  const text = await demo.complete(messages)
  assert.match(text, /离线演示.*2 条消息/)
  assert.equal(text, await demo.complete(messages))
  assert.doesNotMatch(text, /作家|写一首歌/)
})

test('serializes only the selected fields and uses a nonredirecting POST', async () => {
  const model = createModel({
    ...config,
    apiKey: 'fake-token',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://model.invalid/api/v1/chat/completions')
      assert.equal(init.method, 'POST')
      assert.equal(init.redirect, 'error')
      assert.equal(init.headers.Authorization, 'Bearer fake-token')
      assert.equal(init.headers['Content-Type'], 'application/json')
      assert.deepEqual(JSON.parse(init.body), { model: config.model, messages, stream: false })
      return answer('  保留缩进\n')
    },
  })
  assert.equal(model.id, config.model)
  assert.ok(!JSON.stringify(model).includes('fake-token'))
  assert.equal(await model.complete(messages.map(m => ({ ...m, private: 'memo' }))), '  保留缩进\n')
})

test('supports loopback over HTTP without a key', async () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const baseUrl = 'http://' + host + ':11434/v1'
    const model = createModel({ ...config, baseUrl, fetchImpl: async (url, init) => {
      assert.equal(url, baseUrl + '/chat/completions')
      assert.equal(init.headers.Authorization, undefined)
      return answer('本地')
    } })
    assert.equal(await model.complete(messages), '本地')
  }
})

test('rejects malformed configuration before making a request', () => {
  for (const baseUrl of [undefined, 'file:///v1', 'https://example.com', 'http://localhost.invalid/v1',
    'http://127.0.0.1.invalid/v1', 'http://0.0.0.0/v1', 'https://alice:secret@host.invalid/v1',
    'https://host.invalid/v1?key=secret', 'https://host.invalid/v1#secret', 'https://%/v1']) {
    assert.throws(() => createModel({ ...config, baseUrl }), err => !err.message.includes('secret'))
  }
  for (const timeoutMs of [0, NaN, 0.1, 2 ** 31]) assert.throws(() => createModel({ ...config, timeoutMs }), /超时/)
  assert.throws(() => createModel({ ...config, model: '  ' }), /模型名称/)
  assert.throws(() => createModel({ ...config, apiKey: 'bad\nkey' }), /密钥/)
})

test('invalid messages and precancelled calls never reach fetch', async () => {
  let called = false
  const model = createModel({ ...config, fetchImpl: () => { called = true } })
  for (const value of [[], null, [null], [{ role: 'user', content: 42 }], [{ role: 'file', content: 'hello' }]]) {
    await assert.rejects(model.complete(value), /消息/)
  }
  for (const m of [model, createDemoModel()]) {
    await assert.rejects(m.complete(messages, { signal: AbortSignal.abort('secret') }), /已取消/)
  }
  assert.equal(called, false)
})

test('hides provider error bodies and transport details', async () => {
  const failures = [
    [() => new Response('secret', { status: 401 }), /HTTP 401/],
    [() => { throw new Error('secret') }, /网络/],
    [() => new Response('secret'), /JSON/],
    [() => Response.json({ unexpected: 'secret' }), /文本回复/],
    [() => answer('  '), /文本回复/],
  ]
  for (const [fetchImpl, expected] of failures) {
    const model = createModel({ ...config, fetchImpl })
    await assert.rejects(model.complete(messages), err => expected.test(err.message) && !String(err.stack).includes('secret'))
  }
})

test('bounds streamed bytes before parsing and limits text separately', async () => {
  let cancelled = false
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(256 * 1024)) },
    cancel() { cancelled = true },
  })
  const oversized = createModel({ ...config, fetchImpl: () => new Response(stream) })
  await assert.rejects(oversized.complete(messages), /1 MiB/)
  assert.ok(cancelled)
  const long = createModel({ ...config, fetchImpl: () => answer('A'.repeat(65_537)) })
  await assert.rejects(long.complete(messages), /长度上限/)
})

test('deadline covers the body and user cancellation propagates to fetch', async () => {
  let closed = false
  const stream = new ReadableStream({ cancel() { closed = true } })
  const slow = createModel({ ...config, timeoutMs: 20, fetchImpl: () => new Response(stream) })
  await assert.rejects(slow.complete(messages), /超时/)
  assert.equal(closed, true)

  let requestSignal
  const pending = createModel({ ...config, fetchImpl: (url, init) => {
    requestSignal = init.signal
    return new Promise(() => {})
  } })
  const controller = new AbortController()
  const result = pending.complete(messages, { signal: controller.signal })
  controller.abort('secret')
  await assert.rejects(result, /已取消/)
  assert.equal(requestSignal.aborted, true)
})
