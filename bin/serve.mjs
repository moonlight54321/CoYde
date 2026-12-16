#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { initialize, openWorkspace, createModel, createBridge, createNativeRunner } from '../lib/index.mjs'
import { ModelError } from '../lib/models.mjs'
import { DispatchError } from '../lib/dispatch-plan.mjs'
import { bundle } from '../lib/bundle.mjs'
import { connector } from '../lib/connect.mjs'
import { createConnections } from '../lib/connections.mjs'
import { example, sampleReply } from '../lib/rehearsal.mjs'

const host = '127.0.0.1'
const defaultDir = fileURLToPath(new URL('../../CoYde-Workspace', import.meta.url))
const ui = fileURLToPath(new URL('../ui', import.meta.url))
const lib = fileURLToPath(new URL('../lib', import.meta.url))
const shared = new Set(['handoff.mjs','import.mjs','json-compare.mjs'])
const caseStudy=fileURLToPath(new URL('../examples/latency', import.meta.url))
const specimens=new Set(['before.mjs','after.mjs','cases.json'])
const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['style.css', 'text/css; charset=utf-8'],
  ['companions.css', 'text/css; charset=utf-8'],
  ['companions.js', 'text/javascript; charset=utf-8'],
  ['acceptance.js', 'text/javascript; charset=utf-8'],
  ['direct.js', 'text/javascript; charset=utf-8'],
  ...['dragon', 'fish', 'fox'].flatMap(name => [
    [name + '.png', 'image/png'],
    [name + '-happy.png', 'image/png'],
  ]),
  ['icons.js', 'text/javascript; charset=utf-8'],
  ['mark.svg', 'image/svg+xml'],
  ['studio.html', 'text/html; charset=utf-8'],
  ['studio.css', 'text/css; charset=utf-8'],
  ['about.html', 'text/html; charset=utf-8'],
  ['about.css', 'text/css; charset=utf-8'],
  ['case.html', 'text/html; charset=utf-8'],
  ['case.css', 'text/css; charset=utf-8'],
  ['case.js', 'text/javascript; charset=utf-8'],
  ['before.mjs', 'text/javascript; charset=utf-8'],
  ['after.mjs', 'text/javascript; charset=utf-8'],
  ['cases.json', 'application/json; charset=utf-8'],
  ...['studio.js','studio-view.js','studio-worker.js','studio-import.js','about.js','board.js','forms.js',...shared].map(name=>[name,'text/javascript; charset=utf-8']),
])
const maxRequest = 5 * 1024 * 1024 // room for escaped JSON around a 2 MiB import
const inspect = path => lstatSync(path, { throwIfNoEntry: false })

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function mailboxFile(root, key) {
  if (!['identity', 'requirements'].includes(key)) throw new RequestError(400, '未知信箱文件')
  const dir = join(root, 'mailbox')
  const path = join(dir, key + '.md')
  if (!inspect(root)?.isDirectory() || !inspect(dir)?.isDirectory() || !inspect(path)?.isFile()) {
    throw new RequestError(400, '信箱文件缺失或为链接')
  }
  if (inspect(path).size > 65536) throw new RequestError(400, '信箱文件超过 64 KiB')
  return { path, raw: new TextDecoder('utf8', { fatal:true, ignoreBOM:true }).decode(readFileSync(path)) }
}

function save(root, { key, value, original }) {
  if (typeof value !== 'string' || typeof original !== 'string' || !value.isWellFormed()) {
    throw new RequestError(400, '请提供原文和有效的新文本')
  }
  if (Buffer.byteLength(value) > 65536) throw new RequestError(413, '信箱文件超过 64 KiB')
  const { path } = mailboxFile(root, key)
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, value, { flag:'wx', mode:0o600, flush:true })
  try {
    if (mailboxFile(root, key).raw !== original) {
      throw new RequestError(409, '文件已被其他编辑器修改，请保留草稿并刷新后重试')
    }
    renameSync(temp, path)
    return { ok:true }
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

const fingerprint = request => createHash('sha256').update(JSON.stringify(request)).digest('hex')

// Only the launching process can configure a provider. A ticket refers to a single
// reviewed request, never to a URL, key or message list supplied on confirmation.
function webModel(config) {
  if (!config) return null
  const model = createModel(config)
  const provider = {origin:new URL(config.baseUrl).origin, model:model.id}
  const pending = new Map()
  const stale = () => new RequestError(409,'预览已失效或内容有变化，请重新预览')
  return {
    provider,
    prepare(ws, {kind,id,prompt,sourceTurnId}) {
      if (kind !== 'ask' && kind !== 'reflect') throw new RequestError(400,'未知模型操作')
      if (kind === 'reflect' && typeof sourceTurnId !== 'string') throw new RequestError(400,'请选择要提炼的用户发言')
      const preview = kind === 'ask' ? ws.preview(id,prompt) : ws.previewReflection(id,sourceTurnId)
      const ticket = randomUUID()
      const now = Date.now()
      for (const [key,item] of pending) if (item.expires <= now) pending.delete(key)
      if (pending.size >= 32) pending.delete(pending.keys().next().value)
      pending.set(ticket, {kind,id,prompt:kind==='ask'?prompt:null,sourceTurnId:preview.sourceTurnId,
        hash:fingerprint(preview),expires:now+300_000})
      return {kind,provider,ticket,...preview}
    },
    async confirm(ws,ticket,signal) {
      const item = pending.get(ticket)
      pending.delete(ticket)
      if (!item || item.expires <= Date.now()) throw stale()
      const options = {model,signal,beforeSend(request) {
        if (fingerprint(request) !== item.hash) throw stale()
      }}
      if (item.kind === 'reflect') {
        return {proposal:await ws.reflect(item.id,item.sourceTurnId,options)}
      }
      const result = await ws.ask(item.id,item.prompt,options)
      return item.id === null ? result : {sessionId:item.id,turn:result}
    },
  }
}

function bridgeAction(bridge,body) {
  switch(body.op) {
    case 'example': return {...example,id:'sample',status:'preview',events:[],tasks:sampleReply('plan').tasks.map(t=>({...t,status:'pending',attempts:0}))}
    case 'status': return {...bridge.info(),jobs:bridge.list()}
    case 'get': return bridge.get(body.id)
    case 'bundle': {
      const job=bridge.get(body.id)
      if (job.revision!==body.revision) throw new RequestError(409,'工程已更新，请刷新')
      return bundle(job,body.taskId)
    }
    case 'delegate': case 'decide': case 'localReview': case 'reorder':
    case 'create': case 'start': case 'approve': case 'retry': case 'rework': case 'restore': case 'cancel': case 'accept': case 'verify': case 'recheck':
      return bridge[body.op](body)
    default: throw new RequestError(400,'未知调度操作')
  }
}

function dispatch(ws, body, online, signal, bridge, port) {
  switch (body?.action) {
    case 'providers': return bridge.providers(body)
    case 'connect': return connector({port,allowRun:body.allowRun===true,session:body.session===true})
    case 'bridge': return bridgeAction(bridge,body)
    case 'state':
      return {
        files: {
          identity: mailboxFile(ws.root, 'identity').raw,
          requirements: mailboxFile(ws.root, 'requirements').raw,
        },
        mailbox: ws.mailbox(), memory: ws.memory(), sessions: ws.list(), provider:online?.provider ?? null,
      }
    case 'save': return save(ws.root, body)
    case 'new': return ws.newSession(body.title)
    case 'import': return ws.importSession(body.input, body.format)
    case 'session': return ws.session(body.id)
    case 'handoff': return ws.handoff(body.id)
    case 'saveHandoff': return ws.saveHandoff(body.id,body)
    case 'resumeHandoff': return ws.resumeHandoff(body.id,body.revision,body.language)
    case 'ask': return ws.ask(body.id, body.prompt, {signal})
    case 'record': return ws.record(body.id,body.prompt)
    case 'prepare': case 'confirm':
      if (!online) throw new RequestError(403, '本机服务未启用模型连接')
      return body.action === 'prepare' ? online.prepare(ws,body) : online.confirm(ws,body.ticket,signal)
    case 'preview': return ws.preview(body.id, body.prompt)
    case 'propose': return ws.propose(body.id, body.text, {
      targetId: body.targetId, sourceTurnId: body.sourceTurnId,
    })
    case 'review': return ws.review(body.proposalId, body.decision)
    case 'rollback': return ws.rollback(body.version)
    default: throw new RequestError(400, '不支持此操作')
  }
}

async function readBody(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')) {
    throw new RequestError(415, '请使用 application/json')
  }
  const chunks = []
  let size = 0
  // Drain oversized uploads without retaining excess data, so the browser gets a 413.
  for await (const chunk of req) {
    size += chunk.length
    if (size <= maxRequest) chunks.push(chunk)
  }
  if (size > maxRequest) throw new RequestError(413, '请求过大')
  try {
    return JSON.parse(new TextDecoder('utf8', {fatal:true}).decode(Buffer.concat(chunks)))
  } catch {
    throw new RequestError(400, '请求必须为 UTF-8 JSON')
  }
}

function serveAsset(req, res) {
  if (req.method !== 'GET') throw new RequestError(405, '请求方法不支持')
  const path = req.url.split('?')[0]
  const name = path === '/' ? 'index.html' : path.replace(/^\/(?:ui\/)?/, '')
  const dir = shared.has(name)?lib:specimens.has(name)?caseStudy:ui
  if (!assets.has(name) || !inspect(dir)?.isDirectory() || !inspect(join(dir, name))?.isFile()) {
    throw new RequestError(404, '找不到页面')
  }
  const bytes = readFileSync(join(dir, name))
  // Only the bundled illustrations can be reused between page updates.
  if (assets.get(name) === 'image/png') res.setHeader('Cache-Control', 'private, max-age=600')
  res.writeHead(200, { 'Content-Type': assets.get(name) })
  res.end(bytes)
}

export async function startServer({ dir = defaultDir, port = 43173, provider, native=false, runner, parallel=2,
  direct=native,providerCall,customBaseUrl } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('端口须为 0 至 65535 的整数')
  const online = webModel(provider)
  const connections=direct?createConnections({customBaseUrl,providerCall}):null
  const root = resolve(dir)
  const existing = inspect(root)
  if (existing && !existing.isDirectory()) throw new Error('工作区须为普通目录')
  if (!inspect(join(root, 'coyde.sqlite'))) initialize(root, 'developer')
  const ws = openWorkspace(root)
  let bridge
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-CoYde-Local', '1')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      const allowed = host + ':' + req.socket.localPort
      if (req.headers.host !== allowed || req.headersDistinct.host?.length !== 1) {
        throw new RequestError(403, '仅接受本机地址')
      }
      if (req.url !== '/api') return serveAsset(req, res)
      if (req.method !== 'POST') throw new RequestError(405, '接口仅支持 POST')
      if (req.headers.origin !== 'http://' + allowed) throw new RequestError(403, '仅接受同源请求')
      const controller = new AbortController()
      res.once('close', () => { if (!res.writableEnded) controller.abort() })
      const body=await readBody(req)
      if(body?.action!=='providers')connections?.guard(body)
      const result = await dispatch(ws, body, online, controller.signal,bridge,req.socket.localPort)
      if (res.destroyed) return
      res.end(JSON.stringify(result))
    } catch (err) {
      if (res.destroyed) return
      // Filesystem and SQLite errors may include local paths. Only forward domain messages.
      const message = err instanceof RequestError || err instanceof ModelError || err instanceof DispatchError || (err.constructor === Error && !err.code && /[\u4e00-\u9fff]/.test(err.message))
        ? err.message : '无法完成操作，请检查参数和本地工作区'
      res.statusCode = err instanceof RequestError ? err.status : 400
      if (!req.complete) res.setHeader('Connection', 'close')
      res.end(JSON.stringify({ error:message }))
    }
  })
  try {
    server.listen(port, host)
    await once(server, 'listening')
    bridge=createBridge(root,{runner:runner??(native?createNativeRunner(root):null),parallel,connections})
  } catch (err) {
    if (server.listening) server.close()
    ws.close()
    throw err
  }
  server.once('close', ()=>{ws.close();void bridge.close()})
  server.shutdown=async()=>{
    const stopped=once(server,'close')
    server.close()
    await bridge.close()
    await stopped
  }
  return server
}

function openPage(origin) {
  const windows=process.platform==='win32'
  const command=windows?join(process.env.SystemRoot,'System32','rundll32.exe'):
    process.platform==='darwin'?'/usr/bin/open':'xdg-open'
  const child=spawn(command,windows?['url.dll,FileProtocolHandler',origin]:[origin],
    {windowsHide:true,detached:true,stdio:'ignore',shell:false})
  child.once('error',()=>console.log('请在浏览器打开 '+origin))
  child.unref()
}

async function alreadyRunning(origin) {
  try {
    const res=await fetch(origin,{redirect:'error',signal:AbortSignal.timeout(1700)})
    await res.body?.cancel()
    return res.ok&&res.headers.get('x-coyde-local')==='1'
  } catch {return false}
}

async function main() {
    const { values } = parseArgs({ options: { dir:{type:'string'}, port:{type:'string'}, online:{type:'boolean'},
      agents:{type:'boolean'},api:{type:'boolean'}, parallel:{type:'string'},open:{type:'boolean'},help:{type:'boolean',short:'h'} } })
    if(values.help){
      console.log('CoYde · node bin/serve.mjs [--agents | --api] [--open] [--online] [--port 43173] [--parallel 2] [--dir path]')
      console.log('--agents 启用 CLI 和 API，--api 只启用 API，--open 在浏览器打开，--online 单独启用会话模型。默认仅本机演练。')
      return
    }
    if (values.port !== undefined && !/^\d+$/.test(values.port)) throw new Error('端口格式无效')
    const provider = values.online ? {
      baseUrl:process.env.COYDE_BASE_URL,model:process.env.COYDE_MODEL,apiKey:process.env.COYDE_API_KEY
    } : undefined
    const port=Number(values.port??43173)
    const url=p=>'http://'+host+':'+p+'/'
    let server
    try{
      server=await startServer({dir:values.dir,port,provider,native:!!values.agents,direct:!!(values.agents||values.api),
        customBaseUrl:process.env.COYDE_CUSTOM_BASE_URL,parallel:Number(values.parallel??2)})
    }catch(err){
      if(err.code==='EADDRINUSE'&&values.open&&!values.dir&&!values.online&&await alreadyRunning(url(port))){
        console.log('正在打开现有工作台 '+url(port))
        openPage(url(port))
        return
      }
      throw err
    }
    const halt=()=>{void server.shutdown()}
    process.once('SIGINT',halt)
    process.once('SIGTERM',halt)
    console.log('CoYde   '+url(server.address().port))
    if(values.open)openPage(url(server.address().port))
    console.log(values.agents ? 'CLI 和 API 派工已启用，确认派发后才调用模型' : values.api?'API 直连已启用，确认派发后才调用模型':'本地演练模式')
    if(provider) console.log('会话页已配置模型，网页每次请求前均需确认')
    console.log('按 Ctrl+C 停止服务')
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  main().catch(err=>{
    console.error(err.code === 'EADDRINUSE' ? '端口已被占用，请用 --port 指定其他端口' : err.message)
    process.exitCode = 1
  })
}
