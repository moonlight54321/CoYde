import {createHash,randomUUID} from 'node:crypto'
import {lstatSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {agents,field,normalizePlan,makePrompt,parseAgentJSON,workResult,verifyAssignment,reviewResult,conflicts,DispatchError} from './dispatch-plan.mjs'
import {example,rehearse} from './rehearsal.mjs'
import {roles,withinBudget,newMeter,accountRequest} from './roles.mjs'
import {baseline,compareDelivery,applyComparison,jsonDigest} from './acceptance.mjs'
import {canReorder,reorderRows} from './json-compare.mjs'

const now=()=>new Date().toISOString()
const activeStates=['queued','planning','running','reviewing']
const errorOf=e=>e instanceof DispatchError?e.message:'执行端未完成任务，请检查配置或重试'
const clone=value=>structuredClone(value)
const sessionHash=key=>{
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw new DispatchError('只有派工的原会话可以提交复核')
  return createHash('sha256').update(key).digest('hex')
}
// Bind the operator's test report to the exact reviewed task outputs. A
// reviewer is never allowed to mark its own proposed checks as executed.
const fingerprint=job=>createHash('sha256').update(JSON.stringify(job.tasks.map(t=>[t.id,t.output]))).digest('hex')
const summary=({id,title,lead,workers,mode,strategy,routes,status,updatedAt,revision,tasks})=>({
  id,title,lead,workers,mode,strategy,routes,status,updatedAt,revision,total:tasks.length,done:tasks.filter(t=>t.status==='done').length
})

export function createBridge(root,{runner,parallel=2,connections}={}) {
  if (![1,2,3,4].includes(parallel)) throw new Error('并发数必须为 1 至 4')
  const path=join(root,'bridge.sqlite')
  const existing=lstatSync(path,{throwIfNoEntry:false})
  if (!lstatSync(root).isDirectory() || (existing&&!existing.isFile())) throw new Error('调度工作区路径无效')
  const db=new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, status TEXT NOT NULL, updated TEXT NOT NULL, data TEXT NOT NULL, short TEXT NOT NULL)')
  const write=db.prepare('UPDATE jobs SET revision=?, status=?, updated=?, data=?, short=? WHERE id=? AND revision=?')
  const getJob=db.prepare('SELECT data FROM jobs WHERE id=?')
  db.exec('CREATE TABLE IF NOT EXISTS controllers (job TEXT PRIMARY KEY, hash TEXT NOT NULL)')
  const controllerHash=db.prepare('SELECT hash FROM controllers WHERE job=?')
  function checkOwner(job,input) {
    if (job.authority!=='session'||controllerHash.get(job.id)?.hash!==sessionHash(input.sessionKey)){
      throw new DispatchError('仅派工的原会话可处理这个工程')
    }
  }
  const queue=[]
  let running=null, shutting=false, closed=false
  const waiting=new Set()

  function get(id) {
    const row=typeof id==='string'&&getJob.get(id)
    if (!row) throw new Error('找不到工程')
    return JSON.parse(row.data)
  }
  function list() {
    return db.prepare('SELECT short FROM jobs ORDER BY updated DESC,rowid DESC LIMIT 200').all().map(row=>JSON.parse(row.short))
  }
  function save(job,kind,detail={}) {
    const previous=job.revision
    job.revision++
    job.updatedAt=now()
    if (kind) job.events.push({at:job.updatedAt,kind,...detail})
    if (job.events.length>250) job.events.splice(0,job.events.length-250)
    const result=write.run(job.revision,job.status,job.updatedAt,JSON.stringify(job),JSON.stringify(summary(job)),job.id,previous)
    if (!result.changes) throw new DispatchError('工程已更新，请刷新后再操作')
    return job
  }

  // A restart must never enqueue new paid requests by itself.
  for (const row of db.prepare("SELECT data FROM jobs WHERE status IN ('queued','planning','running','reviewing')").all()) {
    const job=JSON.parse(row.data)
    if (job.pid) {
      try { process.kill(job.pid,0);continue } catch(err) {if(err.code!=='ESRCH')continue}
    }
    job.status='interrupted'
    job.error='上次调度未正常结束，请核对后手动重试'
    for (const t of job.tasks) if(t.status==='running')t.status='failed'
    save(job,'interrupted')
  }

  function info() {
    return {parallel,direct:connections?.status()??{enabled:false,routes:null,presets:{}},agents:Object.fromEntries(agents.map(agent=>[agent,{
      available:!!runner?.info[agent]?.available,version:runner?.info[agent]?.version||'',
      globalInstructions:runner?.info[agent]?.globalInstructions===true
    }]))}
  }

  function create(input,controller) {
    if (!['native','demo','api'].includes(input?.mode)) throw new Error('请选择演练、CLI 或 API 派工')
    connections?.guard(input)
    const data=input.mode==='demo'?example:input
    const {mode}=data
    if(mode==='api'&&!connections)throw new DispatchError('本机服务未开启 API 派工')
    const routes=mode==='api'?connections.match():undefined
    const assignment=roles(data)
    const createdAt=now()
    const job={
      id:randomUUID(),mode,...assignment,routes,meter:newMeter(),title:field(data.title,'工程名',80),
      authority:controller?'session':'model',originAgent:controller?.as,
      reference:baseline(data.reference),
      brief:field(data.brief,'开发目标',6000),context:field(data.context??'','项目上下文',18000,true),
      checkPlan:data.checkPlan!==false,manual:data.tasks!==undefined,
      autoRework:data.autoRework===true,autoReworkUsed:false,
      requireVerification:data.requireVerification===true,verification:null,
      tasks:data.tasks===undefined?[]:normalizePlan(data.tasks,assignment.workers),createdAt,updatedAt:createdAt,
      status:'draft',revision:1,events:[{at:createdAt,kind:'created'}],review:null,error:null
    }
    withinBudget(job)
    db.exec('BEGIN IMMEDIATE')
    try{
      db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?)').run(job.id,job.revision,job.status,job.updatedAt,JSON.stringify(job),JSON.stringify(summary(job)))
      if(controller)db.prepare('INSERT INTO controllers VALUES(?,?)').run(job.id,sessionHash(controller.sessionKey))
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
    return job
  }

  function editable(input,states) {
    connections?.guard(input)
    const job=get(input.id)
    if(input.client&&(input.sessionKey||job.authority==='session'))checkOwner(job,input)
    if (job.revision!==input.revision) throw new Error('工程版本已变化，请刷新')
    if (!states.includes(job.status)) throw new Error('当前状态不允许此操作')
    return job
  }

  function enqueue(job,input,kind) {
    if (shutting) throw new Error('服务正在关闭')
    if (job.mode!=='demo') {
      if (input.confirm!==true) throw new Error('派发任务前请确认所用端点及额度')
      if(job.mode==='api'){
        if(!connections)throw new DispatchError('本机服务未开启 API 派工')
        connections.match(job.routes)
      }else {
        const endpoints=job.authority==='session'?job.workers:[job.lead,...job.workers]
        if(!endpoints.every(agent=>runner?.info[agent]?.available))throw new Error('执行端尚未就绪，请检查本机 CLI')
      }
    }
    job.status='queued'
    if(kind!=='recheck'&&!(kind==='retry'&&job.verification&&job.tasks.every(t=>t.status==='done'))){
      job.verification=null
      delete job.previousReview
    }
    job.pid=process.pid
    job.comparison=undefined
    job.error=null
    job.review=null
    save(job,kind)
    const snapshot=clone(job)
    queue.push(job)
    pump()
    return snapshot
  }

  async function request(job,phase,task,signal) {
    const agent=task?.owner||job.lead
    const prompt=makePrompt(job,phase,task)
    connections?.guard(prompt)
    const record=accountRequest(job,phase,prompt)
    let reply
    if(job.mode==='api'){
      const response=await connections.run({phase,prompt,signal},job.routes)
      reply=response.text
      record(response.usage)
    }else{
      const invoke=job.mode==='demo'?rehearse:runner.run
      reply=await invoke({agent,phase,prompt,workers:[...job.workers],task:task?clone(task):undefined,signal})
    }
    signal.throwIfAborted()
    const result=parseAgentJSON(reply,()=>save(job,'format-recovered',{agent,phase,taskId:task?.id}))
    connections?.guard(result)
    return result
  }

  async function work(job,t,signal) {
    t.status='running'
    t.attempts++
    t.startedAt=now()
    delete t.error
    save(job,'task-start',{taskId:t.id,agent:t.owner})
    try {
      const result=await request(job,'work',t,signal)
      signal.throwIfAborted()
      t.output=verifyAssignment(job.tasks,t,workResult(result))
      t.status='done'
    } catch(e) {
      if (signal.aborted) return
      t.error=errorOf(e)
      t.status='failed'
    }
    t.finishedAt=now()
    save(job,t.status==='done'?'task-done':'task-failed',{taskId:t.id,agent:t.owner})
  }

  function rememberDelivery(job){
    job.previous=clone({tasks:job.tasks,status:job.status,error:job.error,review:job.review,revision:job.revision,
      verification:job.verification,previousReview:job.previousReview,comparison:job.comparison})
  }

  function prepareRework(job,{taskId,feedback}) {
    const target=job.tasks.find(t=>t.id===taskId)
    if(!target)throw new Error('请选择返工任务')
    rememberDelivery(job)
    target.feedback=field(feedback,'返工意见',1000)
    job.comparison=undefined
    const invalid=new Set([target.id])
    for(let i=0;i<job.tasks.length;i++){
      for(const t of job.tasks)if(t.after.some(id=>invalid.has(id)))invalid.add(t.id)
    }
    for(const t of job.tasks)if(invalid.has(t.id)||t.status!=='done'){
      t.status='pending'
      delete t.output
      delete t.localReorder
      delete t.error
      delete t.finishedAt
    }
  }

  async function execute(job,signal) {
    if (!job.tasks.length) {
      job.status='planning'
      save(job,'plan-start',{agent:job.lead})
      const plan=await request(job,'plan',null,signal)
      signal.throwIfAborted()
      job.tasks=normalizePlan(plan.tasks,job.workers)
      const missed=job.workers.some(w=>w!==job.lead) && job.tasks.every(t=>t.owner===job.lead)
      if (missed) job.error='主控没有安排跨端任务，请检查分工后继续'
      try{withinBudget(job)}catch(e){job.error=errorOf(e)}
      if (job.checkPlan || job.error) {
        job.status='awaiting'
        save(job,'awaiting',{agent:job.lead})
        return
      }
    }
    job.status='running'
    save(job,'dispatch')
    const live=new Set()
    const byId=new Map(job.tasks.map(t=>[t.id,t]))
    while (!signal.aborted) {
      for (const t of job.tasks) {
        if (live.size>=(job.strategy==='pair'?1:parallel)) break
        if (t.status!=='pending'||!t.after.every(id=>byId.get(id).status==='done')) continue
        const p=work(job,t,signal).finally(()=>live.delete(p))
        live.add(p)
      }
      if (!live.size) break
      await Promise.race(live)
    }
    await Promise.allSettled(live)
    signal.throwIfAborted()
    if (job.tasks.some(t=>t.status!=='done')) {
      for (const t of job.tasks) if (t.status==='pending') t.status='blocked'
      throw new DispatchError('部分子任务失败，依赖它们的工作已暂停')
    }
    job.comparison=compareDelivery(job)
    if(job.authority==='session'){
      job.status='decision'
      save(job,'decision',{agent:job.originAgent})
      return
    }
    job.status='reviewing'
    save(job,'review-start',{agent:job.lead})
    const review=await request(job,'review',null,signal)
    signal.throwIfAborted()
    return finishReview(job,review,signal)
  }

  function finishReview(job,review,signal) {
    job.review=reviewResult(review,job.tasks)
    applyComparison(job)
    const errors=conflicts(job.tasks)
    if (errors.length) {
      job.review.verdict='revise'
      job.review.issues.unshift(...errors)
      job.review.summary='存在文件冲突，必须调整分工后再验收。'+job.review.summary
    }
    job.status=job.review.verdict==='pass'?'ready':'changes'
    save(job,'review',{agent:job.authority==='session'?job.originAgent:job.lead,verdict:job.review.verdict})
    if(job.status==='changes'&&job.autoRework===true&&!job.autoReworkUsed&&!job.verification&&job.review.rework){
      const request=job.review.rework
      prepareRework(job,request)
      // Charge a single pass before starting it. Retries, a failed review and
      // restoring an earlier revision must never replenish the allowance.
      job.autoReworkUsed=true
      job.status='running'
      job.review=null
      save(job,'lead-rework',{agent:job.lead,taskId:request.taskId})
      return execute(job,signal)
    }
  }

  function pump() {
    if (running) return
    if (!queue.length || shutting) {
      for (const wake of waiting) wake()
      waiting.clear()
      return
    }
    const job=queue.shift()
    const controller=new AbortController()
    running={job,controller}
    execute(job,controller.signal).catch(e=>{
      if (!controller.signal.aborted) {
        job.status='failed'
        job.error=errorOf(e)
        save(job,'failed')
      }
    }).catch(()=>controller.abort()).finally(()=>{running=null;pump()})
  }
  function idle() {
    return running||queue.length?new Promise(resolve=>waiting.add(resolve)):Promise.resolve()
  }
  function cancel(input,interrupt=false) {
    const {id,revision}=input
    if(input.client&&(input.sessionKey||get(id).authority==='session'))checkOwner(get(id),input)
    if(revision!==undefined&&revision!==get(id).revision)throw new Error('工程版本已变化，请刷新')
    let job
    if (running?.job.id===id) {
      job=running.job
      if (!activeStates.includes(job.status)) throw new Error('工程已停止')
      running.controller.abort()
    } else {
      const index=queue.findIndex(j=>j.id===id)
      if (index>=0) job=queue.splice(index,1)[0]
      else {
        job=get(id)
        if (!['awaiting','draft','decision'].includes(job.status)) throw new Error('当前状态不可取消')
      }
    }
    job.status=interrupt?'interrupted':'cancelled'
    for (const t of job.tasks) if (['running','pending'].includes(t.status))t.status='cancelled'
    return clone(save(job,job.status))
  }
  async function close() {
    if (closed) return
    shutting=true
    for (const {id} of [...queue]) cancel({id},true)
    if (running && activeStates.includes(running.job.status)) cancel({id:running.job.id},true)
    await idle()
    if (!closed) db.close()
    connections?.clear()
    closed=true
  }

  return {
    info,create:input=>create(input),list,get,idle,cancel,close,
    delegate(input){
      const {as,sessionKey,title,task,criterion,materials='',mode='native'}=input
      if(!agents.includes(as)||!['api','native'].includes(mode))throw new DispatchError('请检查原会话的主控和副手')
      sessionHash(sessionKey)
      if(input.confirm!==true||shutting)throw new DispatchError('请先确认本次派发')
      const owner=mode==='native'?agents.find(x=>x!==as):'deputy'
      if(mode==='native'&&!runner?.info[owner]?.available)throw new DispatchError('尚未检测到副手 CLI')
      const job=create({mode,lead:mode==='native'?as:'lead',workers:[owner],strategy:'pair',maxTasks:1,
        title,brief:task,context:materials,shareContext:!!materials,checkPlan:false,
        requireVerification:input.requireVerification,
        tasks:[{id:input.id??'work',owner,title,task,criterion,paths:input.paths,after:[]}]},{as,sessionKey})
      return enqueue(job,input,'delegated')
    },
    decide(input){
      const job=editable(input,['decision'])
      checkOwner(job,input)
      const {verdict,summary,issues,feedback}=input
      finishReview(job,{verdict,summary,issues,rework:feedback?{taskId:job.tasks[0].id,feedback}:null})
      return job
    },
    localReview(input){
      const job=editable(input,['decision'])
      job.authority='model'
      return enqueue(job,input,'local-review')
    },
    providers(input){
      if(input.op==='status')return info().direct
      if(!connections)throw new DispatchError('本机服务未开启 API 派工')
      if([running?.job,...queue].some(job=>job?.mode==='api'))throw new DispatchError('有 API 任务正在执行或排队，请先停止任务')
      if(input.op==='save')return connections.save(input)
      if(input.op==='clear')return connections.clear()
      throw new DispatchError('未知的模型配置操作')
    },
    start(input){return enqueue(editable(input,['draft']),input,'queued')},
    approve(input){
      const job=editable(input,['awaiting'])
      job.tasks=normalizePlan(input.tasks??job.tasks,job.workers)
      withinBudget(job)
      return enqueue(job,input,'approved')
    },
    recheck(input){
      const job=editable(input,['changes'])
      if(job.comparison?.outcome==='fail')throw new Error('本地对照未通过，请先修正交付')
      if(job.verification?.outcome!=='pass'||job.verification.digest!==fingerprint(job))throw new Error('请先录入本版交付通过测试的记录')
      job.previousReview=job.review
      return enqueue(job,input,'recheck')
    },
    retry(input){
      const job=editable(input,['failed','interrupted'])
      for (const t of job.tasks) if (t.status!=='done')t.status='pending'
      return enqueue(job,input,'retry')
    },
    rework(input){
      const job=editable(input,['ready','changes','failed','interrupted'])
      if (job.mode==='demo') throw new Error('固定演练不支持返工')
      prepareRework(job,input)
      return enqueue(job,input,'rework')
    },
    reorder(input){
      const job=editable(input,['changes'])
      if(!canReorder(job)||conflicts(job.tasks).length)throw new DispatchError('此交付需要返工，不能只整理数组')
      const target=job.tasks.find(t=>t.id===job.comparison.taskId)
      const file=target.output.files[0]
      // Never accept arbitrary replacement text, duplicated rows or a new digest.
      // The service replays the proposed indices on its own saved delivery.
      let content
      try{content=reorderRows(file.content,input.order)}
      catch(err){throw new DispatchError(err.message)}
      if(job.reference.path!==file.path||jsonDigest(file.content)!==job.comparison.actual||
        jsonDigest(content)!==job.reference.digest)throw new DispatchError('整理结果与预先保存的对照不符')
      rememberDelivery(job)
      const from=JSON.parse(file.content).length,to=input.order.length
      target.localReorder={sourceDigest:job.comparison.actual,from,to}
      const output=workResult({...target.output,files:[{path:file.path,content}],checks:[],
        summary:'操作者在本机从原交付 '+from+' 项中按序选取 '+to+' 项，保留每项原文，请复核新文件。'})
      target.output=verifyAssignment(job.tasks,target,output)
      return enqueue(job,input,'reordered')
    },
    restore(input) {
      const job=editable(input,['changes','ready','failed','interrupted','cancelled'])
      if (!job.previous)throw new Error('没有可恢复的上一版')
      const {tasks,status,review,error=null,verification=null}=job.previous
      Object.assign(job,{tasks,status,review,error,verification,previousReview:job.previous.previousReview,comparison:job.previous.comparison})
      delete job.previous
      return save(job,'restored')
    },
    verify(input){
      const job=editable(input,['ready','changes'])
      if(job.mode==='demo')throw new Error('演练不记录外部测试')
      const {outcome}=input
      if(!['pass','fail'].includes(outcome))throw new Error('请选择测试结果')
      const taskId=outcome==='fail'?input.taskId:null
      if(outcome==='fail'&&!job.tasks.some(t=>t.id===taskId))throw new Error('请选择需要修正的任务')
      const digest=fingerprint(job)
      job.verification={outcome,taskId,digest,summary:field(input.summary,'测试记录',1000),
        at:now(),revision:job.revision}
      job.status=job.review.verdict==='pass'&&outcome==='pass'?'ready':'changes'
      return save(job,outcome==='pass'?'tests-pass':'tests-fail',{taskId,digest})
    },
    accept(input){
      const job=editable(input,['ready'])
      if(job.reference&&compareDelivery(job).outcome!=='pass')throw new Error('本地 JSON 对照未通过')
      if(job.requireVerification&&(job.verification?.outcome!=='pass'||job.verification.digest!==fingerprint(job))){
        throw new Error('本工程需先补充当前交付的通过测试记录')
      }
      if (conflicts(job.tasks).length)throw new Error('产物路径冲突，请先返工')
      job.status='accepted'
      return save(job,'accepted')
    },
  }
}
