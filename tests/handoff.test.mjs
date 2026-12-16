import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {initialize,openWorkspace} from '../lib/index.mjs'
import * as core from '../lib/index.mjs'

const fixture = {
  title:'Command menu',
  imported:[
    {role:'user',content:'目标：支持 Ctrl+K\n决定：不引入外部依赖',line:41},
    {role:'assistant',content:'已完成：键盘事件绑定\n阻塞：Safari 还没测'},
    {role:'user',content:'此处有一段无关聊天'},
  ],
  turns:[
    {id:'t1',model:'offline-demo',user:'下一步：补快捷键冲突测试',assistant:'已完成：离线模拟计数'},
    {id:'t2',model:'dev',user:'Any blockers?',assistant:'Next: Check focus restoration.'}
  ]
}
const items=[
  {section:'decision',sourceId:'i1',quote:'不引入外部依赖'},
  {section:'progress',sourceId:'i2',quote:'键盘事件绑定'},
  {section:'next',sourceId:'t1',quote:'补快捷键冲突测试'}
]

test('offline candidates are verbatim, distinguish both speakers and skip demo responses', () => {
  assert.equal(typeof core.suggestHandoff,'function')
  const candidates=core.suggestHandoff(fixture)
  assert.deepEqual(candidates.map(x=>[x.section,x.sourceId]),[
    ['goal','i1'],['decision','i1'],['progress','i2'],['blocker','i2'],['next','t1'],['next','t2a']
  ])
  assert.doesNotMatch(JSON.stringify(candidates),/离线模拟|无关聊天/)
  assert.equal(candidates[1].quote,'不引入外部依赖')
  assert.equal(candidates[5].quote,'Check focus restoration.')
})

test('a packet includes only reviewed excerpts and attributes them without inventing verification',()=>{
  assert.equal(typeof core.buildHandoff,'function')
  const packet=core.buildHandoff(fixture,{items,note:'优先测试输入法'})
  const text=packet.markdown
  assert.match(text,/不引入外部依赖/)
  assert.match(text,/开发者.*i1.*L41/)
  assert.match(text,/Agent.*i2/)
  assert.match(text,/开发者.*t1/)
  assert.match(text,/优先测试输入法/)
  assert.doesNotMatch(text,/Ctrl\+K|Safari|无关聊天|离线模拟|restoration/)
  assert.equal(packet.redactions,0)
  const english=core.buildHandoff(fixture,{items},'en')
  assert.match(english.markdown,/Decisions/)
  assert.match(english.markdown,/Developer.*i1/)
  assert.match(english.markdown,/不引入外部依赖/)
})

test('unknown, forged, oversized or duplicate excerpts cannot enter a packet',()=>{
  assert.equal(typeof core.buildHandoff,'function')
  for(const change of [{sourceId:'i3'},{sourceId:'i99'},{section:'admin'},{quote:'伪造'},
    {quote:' '},{quote:'a'.repeat(1201)},{sourceId:'t1a',quote:'离线模拟'}]) {
    assert.throws(()=>core.buildHandoff(fixture,{items:[{...items[0],...change}]}),/来源|交接|摘录/)
  }
  assert.throws(()=>core.buildHandoff(fixture,{items:[items[0],items[0]]}),/重复/)
  assert.throws(()=>core.buildHandoff(fixture,{items,note:'a'.repeat(1001)}),/补充/)
})

test('portable markdown masks common secrets, paths and partial credential excerpts without changing originals',()=>{
  assert.equal(typeof core.buildHandoff,'function')
  const user='缓存问题\nAPI_KEY="sample-cred-123456"\nAuthorization: Bearer xyz987secret\nC:\\Users\\tester\\src\n/home/tester/lib'
  const log={title:'review tester@example.org',imported:[{role:'user',content:user}],turns:[]}
  const note='contact dev@example.org\n sk-test123456789012345678901234567890\n<img src="https://test.invalid" />'
  const out=core.buildHandoff(log,{title:log.title,items:[{sourceId:'i1',quote:user,section:'blocker'}],note})
  assert.ok(out.redactions>=7)
  assert.doesNotMatch(out.markdown,/sample-cred|xyz987secret|tester|@example|sk-test/)
  assert.doesNotMatch(out.markdown,/^<img/m)
  assert.match(out.markdown,/缓存问题/)
  assert.equal(log.imported[0].content,user)
  const partial=core.buildHandoff(log,{items:[{sourceId:'i1',quote:'sample-cred-123456',section:'blocker'}]})
  assert.doesNotMatch(partial.markdown,/sample-cred|review/)
})

test('workspace drafts persist with revision checks and a new session receives only the reviewed packet',async t=>{
  const dir=initialize(mkdtempSync(join(tmpdir(),'coyde-packet-')),'developer')
  let ws=openWorkspace(dir)
  t.after(()=>{ws?.close();rmSync(dir,{recursive:true,force:true})})
  assert.equal(typeof ws.saveHandoff,'function')
  const first=ws.importSession(JSON.stringify({title:fixture.title,messages:fixture.imported}))
  assert.equal(first.imported[0].line,41)
  await ws.ask(first.id,'下一步：补快捷键冲突测试')
  assert.equal(ws.handoff(first.id).revision,0)
  assert.throws(()=>ws.resumeHandoff(first.id,0),/选择/)
  const draft=ws.saveHandoff(first.id,{revision:0,items,note:'mobile'})
  assert.equal(draft.revision,1)
  assert.throws(()=>ws.saveHandoff(first.id,{revision:0,items:[]}),/其他|已更新/)
  assert.throws(()=>ws.resumeHandoff(first.id,0),/已更新/)
  ws.close()
  ws=openWorkspace(dir)
  assert.deepEqual(ws.handoff(first.id),draft)
  const next=ws.resumeHandoff(first.id,draft.revision)
  assert.notEqual(next.id,first.id)
  const context=JSON.stringify(ws.preview(next.id,'继续').messages)
  assert.match(context,/键盘事件绑定/)
  assert.match(context,/L41/)
  assert.doesNotMatch(context,/无关聊天|Safari|Ctrl\+K/)
  assert.deepEqual(ws.memory().entries,[])
  assert.equal(ws.handoff(next.id).items.length,0)
  assert.equal(ws.session(first.id).turns.length,1)
})

test('prefixed secret assignments are masked, but environment references and explicit placeholders remain usable',()=>{
  const note='DEMO_API_KEY=test-value\nSERVICE_ACCESS_TOKEN=demo-token\nDEV_PASSWORD="abc123"\nCLIENT_SECRET: val456'
  const packet=core.buildHandoff(fixture,{items:[],note})
  assert.equal(packet.redactions,4)
  assert.doesNotMatch(packet.markdown,/test-value|demo-token|abc123|val456/)
  const safe='const API_KEY = process.env.API_KEY\nTOKEN=process.env.TOKEN\nCLIENT_SECRET=<REPLACE_ME>'
  assert.equal(core.buildHandoff(fixture,{items:[],note:safe}).redactions,0)
})
