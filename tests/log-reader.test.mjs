import test from 'node:test'
import assert from 'node:assert/strict'
import * as reader from '../lib/import.mjs'

const row = (role, content, id) => JSON.stringify({
  type:'response_item', payload:{type:'message', role, content:[{type:'input_text',text:content}], id}
})

test('large log review keeps ordered visible UTF-8 messages with line numbers despite oversized rows', async () => {
  assert.equal(typeof reader.scanLog,'function')
  const log = new Blob([
    '\uFEFF',row('user','🦊 复现方式','a'),'\r\n',
    JSON.stringify({type:'response_item',payload:{type:'function_call_output',output:'X'.repeat(3_000_000)}}),'\n',
    row('assistant','确认复现\n下一行','b'),'\n',
    row('assistant','重复的镜像','b'),'\n',
    row('user','<environment_context>private'),' \n',
    JSON.stringify({type:'event_msg',payload:{type:'user_message',message:'镜像'}}),'\n',
    JSON.stringify({type:'message',role:'developer',content:'hidden'}),'\n',
    row('user','下一步是写测试')
  ])
  const progress = []
  const result = await reader.scanLog(log,{onProgress:n=>progress.push(n)})
  assert.deepEqual(result.messages, [
    {role:'user',content:'🦊 复现方式',line:1}, {role:'assistant',content:'确认复现\n下一行',line:3},
    {role:'user',content:'下一步是写测试',line:8}
  ])
  assert.equal(result.lines,8)
  assert.equal(result.oversized,1)
  assert.equal(progress.at(-1),log.size)
  assert.ok(progress.length>1)
})

test('UTF-8 boundaries, non-UTF-8 rows and malformed JSON never expose ignored bytes', async () => {
  assert.equal(typeof reader.scanLog,'function')
  const log = new Blob([' '.repeat(262143),'{"role":"user","content":"🚤"}\n',
    row('assistant','好'),'\n',new Uint8Array([0xff,0xfe]),'\n','{"private":"secret"\n',
    row('user','x'.repeat(16001)),'\n',row('user','\u0000ignored'),'\n',
    row('user','<send_user_message_question_reply>internal'), '\n',
    row('assistant','尾声')])
  const result = await reader.scanLog(log)
  assert.equal(result.invalid,2)
  assert.equal(result.oversized,1)
  assert.deepEqual(result.messages.map(m=>m.content),['🚤','好','尾声'])
  assert.doesNotMatch(JSON.stringify(result),/secret|ignored|internal/)
})

test('recent-window limits are explicit and rescanning by keyword can recover earlier matches', async () => {
  assert.equal(typeof reader.scanLog,'function')
  const lines = [row('user','项目 A / Prefetch'), ...Array.from({length:504},(_,i)=>row('assistant','line'+i))]
  const log = new Blob([lines.join('\n')])
  const last = await reader.scanLog(log,{limit:500})
  assert.equal(last.messages.length,500)
  assert.equal(last.omitted,5)
  assert.equal(last.messages.at(-1).line,505)
  const filtered = await reader.scanLog(log,{query:'PREFETCH'})
  assert.deepEqual(filtered.messages,[{role:'user',content:'项目 A / Prefetch',line:1}])
  assert.equal(filtered.omitted,0)
  assert.equal(filtered.visible,505)
})

test('structured imports skip context wrappers, internal recipients and credentials in file references', () => {
  const wrappers = ['<send_user_message_question_reply>hidden','<local_command_stdout>hidden',
    '<turn_aborted>hidden', '<developer_message>hidden', '<system-reminder>hidden']
  const log=wrappers.map(s=>row('user',s)).concat(
    JSON.stringify({type:'response_item',payload:{type:'message',role:'assistant',recipient:'tools',content:'hidden'}}),
    row('user','# Files mentioned by the user:\nsecret\n## My request:\n<image name="one" path="private/path"></image>\n继续工程')
  ).join('\n')
  assert.deepEqual(reader.parseConversation(log,'jsonl').messages,[{role:'user',content:'继续工程'}])
})
