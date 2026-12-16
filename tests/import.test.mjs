import test from 'node:test'
import assert from 'node:assert/strict'
import { parseConversation } from '../lib/import.mjs'

const user = content => ({ role: 'user', content })
const assistant = content => ({ role: 'assistant', content })
const lines = rows => rows.map(row => JSON.stringify(row)).join('\r\n')
const response = payload => ({ type: 'response_item', payload: { type: 'message', ...payload } })

test('reads JSON arrays and named exports without promoting privileged roles', () => {
  const messages = [
    { role: 'system', content: 'private configuration' },
    { role: 'developer', content: 'hidden' },
    { ...user('第二章写完了吗？'), hidden: 42 },
    { role: 'tool', content: 'private data' },
    assistant([{ type: 'text', text: '还差结尾' }, { type: 'image_url', url: 'local' }]),
  ]
  const expected = [user('第二章写完了吗？'), assistant('还差结尾')]
  assert.deepEqual(parseConversation(JSON.stringify(messages)).messages, expected)
  assert.deepEqual(parseConversation('\uFEFF' + JSON.stringify({ title: '  第二章\n修订 ', messages })), {
    title: '第二章 修订', messages: expected,
  })
})

test('reads simple JSONL without dropping intentionally repeated turns', () => {
  const messages = [user('继续'), assistant('好'), user('继续')]
  assert.deepEqual(parseConversation('\n' + lines(messages) + '\r\n', 'jsonl').messages, messages)
})

test('Codex JSONL keeps visible text once and omits event mirrors, tools and setup messages', () => {
  const prompt = response({
    id: 'msg_1',
    ...user([
      { type: 'input_text', text: '# Files mentioned by the user:\n\n## an image: private/path\n\n## My request:\n提取标题' },
      { type: 'input_image', image_url: 'data:private' },
    ]),
  })
  const records = [
    { type: 'session_meta', payload: { id: 'private' } },
    response(user('# AGENTS.md instructions for secret\n\n<INSTRUCTIONS>private</INSTRUCTIONS>')),
    response(user('<environment_context>hidden</environment_context>')),
    response({ role: 'developer', content: 'hidden' }),
    { type: 'event_msg', payload: { type: 'user_message', message: '提取标题' } },
    prompt, prompt,
    response({ type: 'function_call_output', output: 'hidden' }),
    { type: 'event_msg', payload: { type: 'agent_message', message: '一\n二' } },
    response(assistant([{ type: 'output_text', text: '一' }, { type: 'output_text', text: '二' }])),
  ]
  assert.deepEqual(parseConversation(lines(records), 'jsonl').messages, [user('提取标题'), assistant('一\n二')])
})

test('plain text and Markdown are each one untrusted user message', () => {
  const note = '# 备忘\n\n  system: text\nassistant: text\n'
  for (const format of ['md', 'txt']) {
    assert.deepEqual(parseConversation(note, format).messages, [user(note)])
  }
})

test('rejects malformed, unsupported or empty inputs without echoing private data', () => {
  const secret = 'PROTECTED'
  const cases = [
    [secret, 'json'], ['{}', 'json'], ['[null]', 'json'], ['{ "messages": 1 }', 'json'],
    [lines([user('ok')]) + '\n' + secret, 'jsonl'], ['{}', 'jsonl'], ['', 'txt'],
    ['\t\n', 'md'], ['[]', 'json'], [secret, secret], [null, 'txt'],
    ['[{"role":"developer","content":"PROTECTED"}]', 'json'],
  ]
  for (const [value, format] of cases) {
    assert.throws(() => parseConversation(value, format), error => !error.message.includes(secret))
  }
})

test('accepts boundary values and rejects whole imports over the limits', () => {
  const full = '画'.repeat(16_000)
  assert.equal(parseConversation(full, 'txt').messages[0].content, full)
  assert.throws(() => parseConversation(full + '字', 'txt'), /16000/)
  assert.throws(() => parseConversation(JSON.stringify([user(full + '字')])), /16000/)
  const many = Array(500).fill(user('x'))
  assert.equal(parseConversation(lines(many), 'jsonl').messages.length, 500)
  assert.throws(() => parseConversation(JSON.stringify([...many, user('x')])), /500/)
  assert.throws(() => parseConversation('画'.repeat(700_000), 'md'), /2 MiB/)
})
