// End-to-end smoke test: client -> MCP -> scheduler -> real CLI subprocesses -> client.
// All four homes and both inference endpoints are synthetic and restricted to loopback.
// --session keeps planning and the final decision in the existing MCP conversation.
import {strict as assert} from 'node:assert'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {appendFileSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {startServer} from '../bin/serve.mjs'
import {connector} from '../lib/connect.mjs'
import {createNativeRunner,discoverAgents,gateway} from '../lib/index.mjs'
import {startFixture} from './native-fixture.mjs'
import {sampleReply} from '../lib/rehearsal.mjs'

const session=process.argv.includes('--session')
const operations=session?['coyde_delegate','coyde_wait','coyde_decide']:['coyde_dispatch','coyde_wait']
const paths=discoverAgents()
assert.ok(paths.codex&&paths.zcode,'Both CLIs are required')
const base=process.env.COYDE_QA_DIR||tmpdir()
mkdirSync(base,{recursive:true})
const root=mkdtempSync(join(base,'coyde-supervisor-'))
const seen=[],invoked=[],requested=new Map()
let leader,worker,server,supervisor
let next,jobId,tools,history,active,problem
const other=kind=>kind==='codex'?'zcode':'codex'
const assignment=kind=>({title:'Test '+kind,task:'Write search.mjs',criterion:'ES module',paths:['search.mjs'],id:'search'})

function configure(fixture,port) {
  const config=connector({port,allowRun:true,session})
  if(session){
    assert.match(config.codex,/"--as"\s*,\s*"codex"/)
    const {args}=JSON.parse(config.zcode).mcpServers.coyde
    assert.ok(args.includes('--as')&&args[args.indexOf('--as')+1]==='zcode')
  }
  // Consent exists only in this throwaway fixture, only for the chosen sequence.
  const consent=operations.map(tool=>
    '[mcp_servers.coyde.tools.'+tool+']\napproval_mode = "approve"').join('\n')
  appendFileSync(join(fixture.codex.env.CODEX_HOME,'config.toml'),'\n'+config.codex+'\n'+consent+'\n')
  const path=join(fixture.zcode.env.ZCODE_STORAGE_DIR,'config.json')
  const obj=JSON.parse(readFileSync(path))
  obj.features.mcp=true
  obj.mcp={servers:JSON.parse(config.zcode).mcpServers}
  writeFileSync(path,JSON.stringify(obj))
}

function lookup(kind,suffix) {
  if(kind==='codex'){
    const ns=tools.find(t=>t.name==='mcp__coyde')
    const fn=ns?.tools?.find(f=>f.name===suffix)
    if(fn)return {namespace:ns.name,name:fn.name}
  }
  const item=tools.find(t=>(t.function?.name||t.name)?.endsWith('__'+suffix))
  if(item)return {name:item.function?.name||item.name}
  throw new Error(kind+' is missing tool '+suffix)
}

function requestTool(kind,name,args) {
  assert.equal(name,operations[requested.size])
  requested.set(name,args)
  return {...lookup(kind,name),args}
}

// The CLIs can return the same JSON either as text or inside an MCP content block.
function readJob(result) {
  let value=result?.output??result?.content
  for(let i=0;i<8;i++){
    if(typeof value==='string')value=JSON.parse(value)
    else if(Array.isArray(value)){
      // Codex prefixes a separate wall-time block before the actual tool data.
      const payload=value.filter(block=>/^\s*\{/.test(block?.text))
      assert.equal(payload.length,1,'Expected exactly one JSON job from the tool')
      value=payload[0].text
    }
    else if(value?.id&&value?.status)return value
    else if(value?.text!=null||value?.content!=null)value=value.text??value.content
    else break
  }
  throw new Error('Missing job in MCP result')
}

function sessionController(kind,prompt,result) {
  if(next==='delegate'){
    assert.match(prompt,/SUPERVISE/)
    next='wait'
    return requestTool(kind,'coyde_delegate',assignment(kind))
  }
  const job=readJob(result)
  if(next==='wait'){
    assert.match(job.id,/^[0-9a-f-]{36}$/i)
    jobId=job.id
    next='decide'
    return requestTool(kind,'coyde_wait',{id:jobId,seconds:30})
  }
  assert.equal(job.id,jobId)
  assert.equal(job.lead,kind)
  assert.equal(job.tasks.length,1)
  assert.equal(job.tasks[0].owner,other(kind))
  assert.equal(job.tasks[0].status,'done')
  assert.deepEqual(job.tasks[0].output.files,sampleReply('work','search').files)
  if(next==='decide'){
    assert.equal(job.status,'decision')
    assert.ok(Number.isSafeInteger(job.revision)&&job.revision>0)
    assert.equal(job.review,null)
    next='finish'
    return requestTool(kind,'coyde_decide',{id:jobId,revision:job.revision,verdict:'pass',summary:'Reviewed',issues:[]})
  }
  assert.equal(next,'finish')
  assert.equal(job.status,'ready')
  assert.ok(job.revision>requested.get('coyde_decide').revision)
  assert.equal(job.review.verdict,'pass')
  assert.equal(job.review.summary,'Reviewed')
  next='done'
  return 'SUPERVISOR_SUCCESS'
}

function controller(kind,prompt) {
  try{
    assert.equal(kind,active)
    const results=history.filter(m=>m.type==='function_call_output'||m.role==='tool')
    if(session)return sessionController(kind,prompt,results.at(-1))
    let args
    if(next==='dispatch'){
      assert.match(prompt,/SUPERVISE/)
      args={title:'Test '+kind,brief:'Implement a command palette',lead:kind,
        workers:[kind,other(kind)],checkPlan:false,run:true}
      next='wait'
      return requestTool(kind,'coyde_dispatch',args)
    }
    const text=JSON.stringify(results.at(-1)?.output??results.at(-1)?.content??'').replaceAll('\\"','"')
    if(next==='wait'){
      jobId=text.match(/"id"\s*:\s*"([0-9a-f-]{36})"/i)?.[1]
      assert.ok(jobId,'Missing job ID after dispatch: '+text.slice(0,320))
      next='review'
      return requestTool(kind,'coyde_wait',{id:jobId,seconds:30})
    }
    assert.equal(next,'review')
    assert.ok(text.includes(jobId))
    assert.match(text,/"status"\s*:\s*"ready"/)
    assert.match(text,/test\.mjs/)
    assert.match(text,/search\.mjs/)
    assert.match(text,/"verdict"\s*:\s*"pass"/)
    next='done'
    return 'SUPERVISOR_SUCCESS'
  }catch(e){
    problem??=e
    return 'SUPERVISOR_ERROR'
  }
}

function child(kind,prompt) {
  const phase=prompt.match(/CoYde \/ (work|plan|review)/)?.[1]
  const payload=JSON.parse(prompt.split('\n').at(-1))
  assert.ok(phase)
  if(session){
    assert.equal(kind,other(active))
    assert.equal(phase,'work')
    assert.equal(payload.lead,active)
    const expected=assignment(active)
    for(const key of ['id','task','criterion','paths'])assert.deepEqual(payload.task[key],expected[key])
    assert.deepEqual(payload.dependencies,[])
  }
  const result=sampleReply(phase,payload.task?.id)
  seen.push([kind,phase,payload.task?.id])
  if(phase==='plan'){
    assert.equal(kind,active)
    return JSON.stringify({tasks:result.tasks.map((t,i)=>({...t,owner:i===1?kind:other(kind)}))})
  }
  if(phase==='review'){
    assert.equal(kind,active)
    assert.equal(payload.dependencies.length,3)
  }else {
    assert.equal(kind,payload.task.owner)
    if(payload.task.id==='verify')assert.equal(payload.dependencies.length,2)
  }
  return JSON.stringify(result)
}

// ZCode's headless prompt has no approval UI. Act as a tiny fixture host and
// approve exactly these synthetic requests, once each. Do not save permissions.
async function zcodeSession(port){
  const {env,cwd}=leader.zcode
  const script=/\.(?:cjs|js|mjs)$/i.test(paths.zcode)
  const args=['app-server','--stdio']
  const app=supervisor=spawn(script?process.execPath:paths.zcode,script?[paths.zcode,...args]:args,
    {env,cwd,stdio:'pipe',timeout:65_000,windowsHide:true})
  const lines=createInterface({input:app.stdout})
  const send=msg=>app.stdin.write(JSON.stringify(msg)+'\n')
  const names=operations.map(tool=>'mcp__coyde__'+tool)
  const approved=new Set()
  const mcp=JSON.parse(connector({port,allowRun:true,session}).zcode).mcpServers.coyde
  let error,sessionId,done=false,transcript,checks=0,stopping=false
  let tail=''
  app.stderr.setEncoding('utf8').on('data',s=>{tail=(tail+s).slice(-280)})
  const shut=()=>{stopping=true;app.stdin.end()}
  lines.on('line',line=>{
    if(stopping)return
    try {
      const {method,params,id,result,error:fault}=JSON.parse(line)
      if(id==null)return
      if(fault)throw new Error(JSON.stringify(fault).slice(0,450))
      if(method==='session/requestRuntimePreferences')return send({id,result:{nativeSearchEnhancementsEnabled:false}})
      if(method==='session/readReplyLanguage')return send({id,result:{language:null}})
      if(method==='interaction/requestPermission'){
        assert.equal(params.sessionId,sessionId)
        assert.ok(names.includes(params.toolName),'Unexpected tool '+params.toolName)
        const input=params.input
        if(session){
          const op=operations[names.indexOf(params.toolName)]
          assert.ok(requested.has(op)&&!approved.has(op))
          assert.deepEqual(input,requested.get(op))
          approved.add(op)
        }else if(params.toolName===names[0]) {
          assert.equal(input.title,'Test zcode')
          assert.equal(input.lead,'zcode')
          assert.equal(input.run,true)
          assert.equal(input.brief,'Implement a command palette')
        }else assert.equal(input.id,jobId)
        assert.ok(++checks<=operations.length)
        return send({id,result:{decision:'allow',reason:'One synthetic test call'}})
      }
      if(method)throw new Error('Unexpected request '+method)
      if(id==='open'){
        sessionId=result.session.sessionId
        send({id:'send',method:'session/send',params:{sessionId,content:'SUPERVISE / integrated local test'}})
      }else if(id==='send'||id==='read'){
        if(problem)throw problem
        if(id==='read'){
          transcript=JSON.stringify(result.messages)
          if(transcript.includes('SUPERVISOR_SUCCESS')){
            done=true
            shut()
            return
          }
        }
        setTimeout(()=>{if(!stopping&&app.exitCode===null)send({id:'read',method:'session/messages',params:{sessionId}})},240).unref()
      }
    }catch(e){error=e;shut()}
  })
  send({id:'open',method:'session/create',params:{workspace:{workspaceKey:'test',workspacePath:cwd},
    mode:'build',titleGenerationEnabled:false,toolAllowlist:names,
    mcpServers:[{name:'coyde',...mcp,env:[],alwaysLoad:true}]}})
  const [status]=await once(app,'close')
  stopping=true
  if(error||problem)throw error||problem
  assert.ok(done&&status===0,'ZCode session failed '+status+' '+next+' '+tail+' '+transcript?.slice(-260))
  assert.match(transcript,session?/search\.mjs/:/test\.mjs/)
  assert.equal(next,'done')
}

async function invoke(kind,port){
  if(kind==='zcode')return zcodeSession(port)
  const {env,cwd}=leader[kind]
  const prompt='SUPERVISE / integrated local test'
  const executable=paths.codex
  const script=/\.(?:cjs|js|mjs)$/i.test(executable)
  const args=['exec','--ephemeral','-s','read-only','--skip-git-repo-check','--json',prompt]
  supervisor=spawn(script?process.execPath:executable,script?[executable,...args]:args,
    {env,cwd,stdio:['ignore','pipe','pipe'],timeout:85_000,windowsHide:true})
  let stdout='',stderr=''
  supervisor.stdout.setEncoding('utf8').on('data',s=>stdout+=s)
  supervisor.stderr.setEncoding('utf8').on('data',s=>stderr+=s)
  const [code]=await once(supervisor,'close')
  if(problem)throw problem
  assert.equal(code,0,kind+' supervisor stopped: '+stderr.slice(-250)+' / '+stdout.slice(-250))
  assert.equal(next,'done',stdout.slice(-500))
  assert.match(stdout,/SUPERVISOR_SUCCESS/)
}

try{
  worker=await startFixture((kind,prompt)=>{
    try{return child(kind,prompt)}catch(error){problem??=error;throw error}
  },{root,zcodePath:paths.zcode,inspect:data=>{
    const names=(data.tools??[]).map(t=>t.name??t.function?.name??t.type)
    if(JSON.stringify(names).includes('coyde')||names.some(n=>['exec_command','multi_agent_v1','Bash','Agent','SendToSession','Write','Read'].includes(n))) {
      problem=new Error('Worker has inherited unwanted tools: '+names)
      throw problem
    }
  }})
  const runner=createNativeRunner(root,{paths,timeoutMs:30_000,
    environments:{codex:worker.codex.env,zcode:worker.zcode.env}})
  const run=runner.run
  runner.run=input=>{
    invoked.push([input.agent,input.phase,input.task?.id])
    return run(input)
  }
  server=await startServer({dir:join(root,'jobs'),port:0,runner})
  const port=server.address().port
  const read=gateway({port})
  leader=await startFixture(controller,{root,zcodePath:paths.zcode,inspect:data=>{
    tools=data.tools||[]
    history=data.input??data.messages
  }})
  configure(leader,port)
  // Simulate a globally installed CoYde MCP server in the Codex worker home.
  // The child invocation must disable it even when it is already configured.
  appendFileSync(join(worker.codex.env.CODEX_HOME,'config.toml'),'\n'+connector({port}).codex+'\n')
  for(const kind of ['codex','zcode']) {
    active=kind
    next=session?'delegate':'dispatch'
    problem=null
    jobId=null
    requested.clear()
    const n=seen.length
    const clientStart=leader.calls.length
    const start=Date.now()
    await invoke(kind,port)
    const result=await read('coyde_get',{id:jobId})
    assert.equal(result.status,'ready')
    assert.equal(result.lead,kind)
    assert.deepEqual([...requested.keys()],operations)
    assert.deepEqual(leader.calls.slice(clientStart).map(c=>c.kind),Array(operations.length+1).fill(kind))
    if(session){
      const expected=[[other(kind),'work','search']]
      assert.deepEqual(invoked.slice(n),expected)
      assert.deepEqual(seen.slice(n),expected)
      assert.deepEqual(worker.calls.slice(n).map(c=>c.kind),[other(kind)])
      assert.equal(result.meter.lead.calls,0)
      assert.equal(result.meter.deputy.calls,1)
      assert.deepEqual(result.tasks[0].output.files,sampleReply('work','search').files)
      assert.equal(result.review.summary,'Reviewed')
      console.log('PASS · '+kind+' session → delegate → '+other(kind)+' work × 1 → wait (decision) → decide (ready) · '+(Date.now()-start)+' ms')
      continue
    }
    assert.equal(seen.length-n,5)
    assert.equal(seen[n][1],'plan')
    assert.equal(seen.at(-1)[1],'review')
    assert.equal(seen.slice(n).find(call=>call[2]==='verify')[0],other(kind))
    console.log('PASS · '+kind+' supervisor → MCP dispatch → two CLI workers → review → MCP wait → '+kind+' · '+(Date.now()-start)+' ms')
  }
  assert.equal((await read('coyde_status')).jobs.length,2)
  assert.equal(worker.calls.length,session?2:10)
  assert.equal(leader.calls.length,session?8:6)
  console.log(session?
    'PASS · 2 isolated sessions, 6 MCP calls, 2 peer work requests, 0 internal lead requests, no live model inference':
    'PASS · 2 isolated controllers, 4 MCP calls, 10 native stage requests, no live model inference')
}finally{
  if(supervisor&&supervisor.exitCode===null&&supervisor.signalCode===null)supervisor.kill()
  await server?.shutdown()
  await leader?.stop()
  await worker?.stop()
  rmSync(root,{recursive:true,force:true,maxRetries:6,retryDelay:160})
}
