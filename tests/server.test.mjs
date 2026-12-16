import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { get, createServer } from 'node:http'
import { once } from 'node:events'
import { startServer } from '../bin/serve.mjs'

async function setup(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'coyde-web-'))
  const server = await startServer({ dir, port:0, ...options })
  t.after(async () => {
    await new Promise(resolve => {server.close(resolve);server.closeAllConnections()})
    rmSync(dir, {recursive:true, force:true})
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  async function post(action, fields = {}, status = 200) {
    const response = await fetch(origin + '/api', {
      method:'POST', headers:{origin, 'content-type':'application/json; charset=utf-8'},
      body:JSON.stringify({action, ...fields}),
    })
    const result = await response.json()
    assert.equal(response.status, status, result.error)
    if (status !== 200) assert.match(result.error, /[\u4e00-\u9fff]/)
    return result
  }
  return {dir, origin, post}
}

test('offline API carries approved memory into an imported session, supports rollback', async t => {
  const { post } = await setup(t)
  const { id } = await post('new', { title:'缓存' })
  const turn = await post('ask', { id, prompt:'希望是雨天', model:'remote' })
  assert.equal(turn.model, 'offline-demo')
  assert.match(turn.assistant, /离线演示/)
  assert.deepEqual((await post('session', { id })).turns, [turn])
  const proposal = await post('propose', { id, text:'雨天场景', sourceTurnId:turn.id })
  assert.equal((await post('state')).memory.entries.length, 0)
  const accepted = await post('review', { proposalId:proposal.id, decision:'accept' })
  const imported = await post('import', { input:'一段旧对话', format:'txt' })
  const preview = await post('preview', { id:imported.id, prompt:'继续' })
  assert.deepEqual(preview.receipt.usedMemoryIds, [accepted.entries[0].id])
  assert.match(JSON.stringify(preview.messages), /一段旧对话/)
  assert.deepEqual((await post('rollback', { version:0 })).entries, [])
  assert.equal((await post('state')).sessions.length, 2)
  await post('reflect', {id}, 400)
})

test('edits round-trip raw UTF-8, preserve comments, detect external changes and reject path traversal', async t => {
  const { post, dir } = await setup(t)
  const { files } = await post('state')
  const value = '\uFEFF<!-- draft -->\r\n画师\n'
  const edit = { key:'identity', value, original:files.identity }
  assert.deepEqual(await post('save', edit), {ok:true})
  const next = await post('state')
  assert.equal(next.files.identity, value)
  assert.equal(next.mailbox.identity, '画师')
  const document = join(dir, 'mailbox', 'identity.md')
  writeFileSync(document, '另一份草稿')
  await post('save', {...edit, original:value}, 409)
  await post('save', {...edit, key:'../secrets'}, 400)
  await post('save', {...edit, value:'字'.repeat(22000)}, 413)
  assert.equal(readFileSync(document, 'utf8'), '另一份草稿')
})

test('mailbox links cannot expose or overwrite another folder', async t => {
  const { post, dir } = await setup(t)
  const { files } = await post('state')
  const mail = join(dir, 'mailbox')
  const other = join(dir, 'other')
  renameSync(mail, other)
  symlinkSync(other, mail, 'junction')
  await post('state', {}, 400)
  await post('save', { key:'requirements', value:'no', original:files.requirements }, 400)
  assert.equal(readFileSync(join(other, 'requirements.md'), 'utf8'), files.requirements)
})

test('loopback-only server validates Host, Origin, JSON, size and public paths', async t => {
  const { origin, post } = await setup(t)
  const wrongHost = await new Promise((resolve, reject) => {
    get(origin + '/', {headers:{host:'other.invalid'}}, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })
  assert.equal(wrongHost, 403)
  for (const path of ['/bin/serve.mjs', '/ui/../lib/index.mjs', '/mailbox/identity.md', '/coyde.sqlite']) {
    const response = await fetch(origin + path)
    assert.equal(response.status, 404)
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/)
  }
  for (const [source, mime, body, expected] of [
    ['', 'application/json', '{}', 403],
    ['https://other.invalid', 'application/json', '{}', 403],
    [origin, 'text/plain', '{}', 415],
    [origin, 'application/json', '{"broken"', 400],
  ]) {
    const headers = { 'content-type':mime }
    if (source) headers.origin = source
    const response = await fetch(origin + '/api', {method:'POST', headers, body})
    assert.equal(response.status, expected)
    assert.ok((await response.json()).error)
  }
  await post('import', {input:'A'.repeat(5 * 1024 * 1024)}, 413)
  assert.equal((await post('state')).sessions.length, 0)
})

async function connected(t, reply) {
  const requests = []
  const provider = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({url:req.url, auth:req.headers.authorization, ...JSON.parse(body)})
    const content = reply ? await reply(res, requests.length) : '先检查缓存键'
    if (!res.destroyed && !res.writableEnded) res.end(JSON.stringify({choices:[{message:{content}}]}))
  })
  provider.listen(0,'127.0.0.1')
  await once(provider, 'listening')
  t.after(() => provider.close())
  const destination = 'http://127.0.0.1:' + provider.address().port
  const config = {baseUrl:destination + '/private-path/v1', model:'test-reader', apiKey:'synthetic-secret'}
  return {...await setup(t, {provider:config}), destination, requests}
}

test('a stock workspace does not enable web inference through browser fields', async t => {
  const {post} = await setup(t)
  assert.equal((await post('state')).provider, null)
  const error = await post('prepare', {kind:'ask',id:null,prompt:'内容',provider:{model:'x'}}, 403)
  assert.match(error.error, /未启用/)
  await post('confirm', {ticket:'abc'}, 403)
})

test('offline first turn commits as a pair and oversized prompts leave no blank session', async t => {
  const {post} = await setup(t)
  await post('ask', {id:null,prompt:'a'.repeat(16001)}, 400)
  assert.deepEqual((await post('state')).sessions, [])
  const {sessionId, turn} = await post('ask', {id:null,prompt:'第一句\n第二句'})
  const saved = await post('session', {id:sessionId})
  assert.equal(saved.title, '第一句')
  assert.deepEqual(saved.turns, [turn])
  assert.equal(turn.model, 'offline-demo')
  assert.deepEqual(saved.receipt, {digest:turn.receipt.digest, memoryVersion:0})
})

test('only a fresh one-time confirmation sends the exact preview to the configured model', async t => {
  const {post, requests, destination, dir} = await connected(t)
  const state = await post('state')
  assert.deepEqual(state.provider, {origin:destination, model:'test-reader'})
  const draft = await post('prepare', {kind:'ask',id:null,prompt:'缓存在哪'})
  assert.deepEqual(draft.provider, state.provider)
  assert.doesNotMatch(JSON.stringify([state,draft]), /synthetic-secret|private-path/)
  assert.equal(draft.messages.at(-1).content, '缓存在哪')
  assert.match(draft.messages[0].content, /验收标准/)
  assert.deepEqual((await post('state')).sessions, [])
  assert.equal(requests.length, 0)
  const {sessionId, turn} = await post('confirm', {ticket:draft.ticket, prompt:'偷偷替换', model:'wrong'})
  assert.equal(turn.assistant, '先检查缓存键')
  assert.equal(turn.model, 'test-reader')
  assert.equal(turn.user, '缓存在哪')
  assert.deepEqual(turn.receipt, draft.receipt)
  assert.deepEqual((await post('session', {id:sessionId})).turns, [turn])
  await post('confirm', {ticket:draft.ticket}, 409)
  const offline = await post('ask', {id:sessionId,prompt:'仍然离线',online:true})
  assert.equal(offline.model, 'offline-demo')
  assert.deepEqual(requests, [{url:'/private-path/v1/chat/completions',auth:'Bearer synthetic-secret',
    model:'test-reader',stream:false,messages:draft.messages}])
  assert.ok(!readFileSync(join(dir, 'coyde.sqlite')).includes('synthetic-secret'))
})

test('recheck the preview before sending after edits to files, history or memory', async t => {
  const {post, requests, dir} = await connected(t)
  const {id} = await post('import', {format:'txt',input:'默认走内存缓存'})
  const prepare = () => post('prepare', {id,kind:'ask',prompt:'磁盘呢'})
  const reject = async ({ticket}) => assert.match((await post('confirm', {ticket}, 409)).error,/重新预览/)
  const file = await prepare()
  writeFileSync(join(dir,'mailbox','identity.md'), '已修改')
  await reject(file)
  const turn = await prepare()
  await post('ask', {id,prompt:'另一页的编辑'})
  await reject(turn)
  const memory = await post('prepare', {kind:'reflect',id,sourceTurnId:'i1'})
  const p = await post('propose', {id,text:'已有约定'})
  await post('review', {proposalId:p.id,decision:'accept'})
  await reject(memory)
  assert.equal(requests.length, 0)
  assert.equal((await post('session', {id})).turns.length, 1)
})

test('reflection shares a single chosen user message and creates only a reviewable suggestion', async t => {
  const {post, requests} = await connected(t, (_,n) => n===1?'{"text":"以后都先测回归","status":"accepted"}':'null')
  const {id} = await post('import', {format:'json',input:JSON.stringify([
    {role:'user',content:'以后先测回归'}, {role:'assistant',content:'别发送这段'},
    {role:'user',content:'另一件事'}
  ])})
  await post('prepare',{kind:'reflect',id,sourceTurnId:'i2'},400)
  const view = await post('prepare',{kind:'reflect',id,sourceTurnId:'i1'})
  assert.equal(requests.length, 0)
  assert.match(JSON.stringify(view.messages),/以后先测回归/)
  assert.doesNotMatch(JSON.stringify(view.messages),/别发送这段|另一件事|验收标准/)
  const {proposal} = await post('confirm',{ticket:view.ticket})
  assert.equal(proposal.status,'pending')
  assert.equal(proposal.sourceTurnId,'i1')
  assert.deepEqual(requests[0].messages,view.messages)
  assert.deepEqual((await post('state')).memory.entries,[])
  await post('review',{proposalId:proposal.id,decision:'accept'})
  const next = await post('prepare',{kind:'ask',id:null,prompt:'继续'})
  assert.match(JSON.stringify(next.messages),/以后都先测回归/)
  assert.doesNotMatch(JSON.stringify(next.messages),/别发送这段/)
  const again = await post('prepare',{kind:'reflect',id,sourceTurnId:'i3'})
  assert.deepEqual(await post('confirm',{ticket:again.ticket}),{proposal:null})
  assert.equal((await post('state')).memory.proposals.length,1)
})

test('a failed provider call does not leak response bodies or write a partial session', async t => {
  const {post,requests} = await connected(t, res => {res.writeHead(401);res.end('synthetic-secret')})
  const {ticket} = await post('prepare', {kind:'ask',id:null,prompt:'保留草稿'})
  const failure = await post('confirm',{ticket},400)
  assert.match(failure.error,/401/)
  assert.doesNotMatch(JSON.stringify(failure),/synthetic-secret/)
  await post('confirm',{ticket},409)
  assert.equal(requests.length,1)
  assert.deepEqual((await post('state')).sessions,[])
})

test('a clean install has a neutral engineering brief and serves no personal backgrounds', async t => {
  const {origin,post} = await setup(t)
  const {mailbox,sessions,memory} = await post('state')
  assert.deepEqual(sessions,[])
  assert.deepEqual(memory.entries,[])
  assert.match(mailbox.identity,/开发/)
  assert.match(mailbox.requirements,/验收标准/)
  const assets = await Promise.all(['/', '/app.js','/style.css'].map(path => fetch(origin+path).then(r=>r.text())))
  assert.doesNotMatch(assets.join('\n'),/url\([^)]*\.jpg|displayName|#name=/i)
})

test('local notes retain provenance but never invent an assistant or contact a configured provider', async t=>{
  const {post,requests}=await connected(t)
  const {sessionId,turn}=await post('record',{id:null,prompt:'决定：保持 API 兼容'})
  assert.equal(turn.assistant,null)
  assert.equal(turn.model,'local-note')
  const second=await post('record',{id:sessionId,prompt:'下一步：补充回归'})
  assert.equal(second.turn.id,'t2')
  const view=await post('prepare',{kind:'ask',id:sessionId,prompt:'如何验证'})
  assert.deepEqual(view.messages.slice(1),[
    {role:'user',content:'决定：保持 API 兼容'},{role:'user',content:'下一步：补充回归'},
    {role:'user',content:'如何验证'}
  ])
  assert.equal(requests.length,0)
  const proposal=await post('propose',{id:sessionId,sourceTurnId:'t1',text:'保持 API 兼容'})
  assert.equal(proposal.sourceTurnId,'t1')
  const saved=await post('saveHandoff',{id:sessionId,revision:0,items:[{sourceId:'t2',quote:'补充回归',section:'next'}]})
  assert.equal(saved.revision,1)
  assert.deepEqual(await post('handoff',{id:sessionId}),saved)
  const next=await post('resumeHandoff',{id:sessionId,revision:1})
  assert.match(next.imported[0].content,/补充回归/)
  assert.doesNotMatch(next.imported[0].content,/API/)
})

test('disconnecting a waiting client cancels the provider call and leaves no empty chat', {timeout:10000}, async t=>{
  let received,closed
  const started=new Promise(resolve=>{received=resolve})
  const cancelled=new Promise(resolve=>{closed=resolve})
  const {origin,post}=await connected(t, async res=>{
    res.once('close',closed)
    received()
    await cancelled
  })
  const {ticket}=await post('prepare',{kind:'ask',id:null,prompt:'不要入库'})
  const controller=new AbortController()
  const progress=fetch(origin+'/api',{method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({action:'confirm', ticket}),signal:controller.signal})
  await started
  controller.abort()
  await assert.rejects(progress,{name:'AbortError'})
  await cancelled
  assert.deepEqual((await post('state')).sessions,[])
})

test('bridge can be used by a second local client, but cannot enable a native process itself',async t=>{
  const {post,origin}=await setup(t)
  const call=(op,data={},code=200)=>post('bridge',{op,...data},code)
  const first=await call('status')
  assert.equal(first.agents.codex.available,false)
  assert.equal(first.agents.zcode.available,false)
  assert.deepEqual(first.jobs,[])
  const job=await call('create',{mode:'native',lead:'codex',workers:['zcode'],title:'桥接',brief:'检查旧接口',command:'bad',env:{}})
  assert.equal(job.status,'draft')
  assert.ok(!('command' in job))
  await call('start',{id:job.id,revision:1,confirm:true},400)
  const draft=await call('get',{id:job.id})
  assert.equal(draft.status,'draft')
  await call('bundle',{id:job.id,revision:draft.revision},400)
  assert.equal((await call('cancel',{id:job.id})).status,'cancelled')
  await call('constructor',{},400)
  for (const file of ['studio.html','import.mjs','handoff.mjs','studio-worker.js']){
    const response=await fetch(origin+'/'+file)
    assert.equal(response.status,200,file)
  }
  assert.equal((await fetch(origin+'/bridge.sqlite')).status,404)
})

test('native web review requires an explicit revision and delivers a real ZIP with only the selected outputs',async t=>{
  const runner={
    info:{codex:{available:true},zcode:{available:true}},
    run:async({phase})=>JSON.stringify(phase==='work'?{
      summary:'文件已生成',files:[{path:'src/文件.txt',content:'仅含产物'}]
    }:{verdict:'pass',summary:'静态复核通过'})
  }
  const {post}=await setup(t,{runner})
  const call=(op,data={},code=200)=>post('bridge',{op,...data},code)
  const job=await call('create',{mode:'native',title:'桥接测试',brief:'检查接口',context:'PRIVATE_CONTEXT_IGNORED',
    lead:'codex',workers:['zcode'],tasks:[{id:'one',title:'文档',task:'写文档',criterion:'可读',owner:'zcode',after:[]}]})
  await call('start',{id:job.id,revision:1},400)
  await call('start',{id:job.id,revision:1,confirm:true})
  let result
  for(let i=0;i<40;i++){
    result=await call('get',{id:job.id})
    if (result.status==='ready')break
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  assert.equal(result.status,'ready')
  const zip=await call('bundle',{id:job.id,revision:result.revision})
  const data=Buffer.from(zip.base64,'base64')
  assert.equal(data.readUInt32LE(),0x04034b50)
  assert.equal(data.readUInt32LE(data.length-22),0x06054b50)
  assert.ok(data.includes('project/src/文件.txt'))
  assert.ok(data.includes('仅含产物'))
  assert.ok(data.includes('manifest.json'))
  assert.ok(!data.includes('PRIVATE_CONTEXT_IGNORED'))
  await call('accept',{id:job.id,revision:1},400)
  assert.equal((await call('accept',{id:job.id,revision:result.revision})).status,'accepted')
})
