import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {callProvider,presets} from '../lib/providers.mjs'
import {DispatchError,dispatchSchema,makePrompt,normalizePlan,parseAgentJSON,
  reviewResult,verifyAssignment,workResult} from '../lib/dispatch-plan.mjs'

const key='synthetic-credential-02'
const task={id:'core',owner:'deputy',
  title:'Core',task:'Implement',criterion:'Works',after:[],paths:['demo.txt']}
const examples={
  plan:{tasks:[task]},
  work:{summary:'完成',files:[{path:'demo.txt',content:'hello\n'}],checks:[],risks:[]},
  review:{verdict:'pass',summary:'通过',issues:[],rework:null}
}
const defaults={provider:'deepseek',phase:'work',prompt:'合成任务',apiKey:key}
const chat=(text=JSON.stringify(examples.work),usage)=>({
  choices:[{finish_reason:'stop',message:{role:'assistant',reasoning_content:'private thoughts',content:text}}],usage
})
const openAI=(phase='work')=>({
  status:'completed',
  output:[{type:'reasoning',summary:[]},
    {type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(examples[phase])}]}],
  usage:{input_tokens:120,output_tokens:13,input_tokens_details:{cached_tokens:64}}
})
const invoke=(changes={},fetchImpl=async()=>Response.json(chat()))=>callProvider({...defaults,...changes},{fetchImpl})
const safeError=(pattern=/./)=>error=>{
  assert.ok(error instanceof DispatchError)
  assert.match(error.message,pattern)
  for(const term of [key,defaults.prompt,'private thoughts','secret payload','vendor.example']){
    assert.ok(!String(error.stack).includes(term))
  }
  assert.equal(error.cause,undefined)
  return true
}

test('Immutable preset pairs are the documented model IDs and versioned API roots',()=>{
  assert.deepEqual(Object.keys(presets).sort(),['deepseek','glm','openai','zai'])
  assert.ok(Object.isFrozen(presets))
  for(const [provider,baseUrl,lead,deputy] of [
    ['openai','https://api.openai.com/v1','gpt-6.3-astra','gpt-6-luna'],
    ['deepseek','https://api.deepseek.com','deepseek-v4-pro','deepseek-flash'],
    ['glm','https://open.bigmodel.cn/api/paas/v4','glm-5.4','glm-5.3-flash'],
    ['zai','https://api.z.ai/api/paas/v4','glm-5.4','glm-5.3-flash']
  ]){
    const entry=presets[provider]
    assert.ok(Object.isFrozen(entry))
    assert.deepEqual([entry.baseUrl,entry.lead,entry.deputy],[baseUrl,lead,deputy])
    assert.match(entry.docs,/^https:\/\//)
    assert.ok(entry.label)
  }
})

for(const provider of ['openai','deepseek','glm','zai']){
  test(provider+' uses a fixed host, model defaults by phase and only the allowed wire fields',async()=>{
    for(const phase of ['plan','work','review']){
      let request
      const result=await invoke({provider,phase,baseUrl:'https://vendor.example/v1',tools:['shell'],cwd:'private'},async(url,init)=>{
        request={url,init}
        return Response.json(provider==='openai'?openAI(phase):chat(JSON.stringify(examples[phase]),{
          prompt_tokens:120,completion_tokens:13,prompt_tokens_details:{cached_tokens:64}
        }))
      })
      const {url,init}=request
      assert.equal(String(url),presets[provider].baseUrl+(provider==='openai'?'/responses':'/chat/completions'))
      assert.equal(init.method,'POST')
      assert.equal(init.redirect,'error')
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+key)
      assert.ok(init.signal instanceof AbortSignal)
      assert.ok(!init.body.includes(key))
      const body=JSON.parse(init.body)
      assert.equal(body.model,phase==='work'?presets[provider].deputy:presets[provider].lead)
      assert.equal(body.stream,false)
      assert.equal(body.tools,undefined)
      assert.equal(body.cwd,undefined)
      if(provider==='openai'){
        assert.equal(body.input,defaults.prompt)
        assert.equal(body.store,false)
        assert.equal(body.text.format.type,'json_schema')
        assert.equal(body.text.format.strict,true)
        assert.deepEqual(body.text.format.schema,dispatchSchema(phase,['deputy']))
        if(phase==='plan')assert.deepEqual(body.text.format.schema.properties.tasks.items.properties.owner.enum,['deputy'])
        assert.ok(body.max_output_tokens>0)
      }else{
        assert.deepEqual(body.response_format,{type:'json_object'})
        assert.equal(body.messages.at(-1).content,defaults.prompt)
        assert.match(body.messages[0].content,/JSON/)
        assert.ok(body.max_tokens>0)
      }
      assert.deepEqual(result,{text:JSON.stringify(examples[phase]),usage:{input:120,output:13,cached:64}})
    }
  })
}

test('Explicit model override takes precedence, legacy cache counters and missing counters stay distinct',async()=>{
  let body
  const result=await invoke({model:'team/model:small'},async(_url,init)=>{
    body=JSON.parse(init.body)
    return Response.json(chat(undefined,{prompt_tokens:11,completion_tokens:0,prompt_cache_hit_tokens:2}))
  })
  assert.equal(body.model,'team/model:small')
  assert.deepEqual(result.usage,{input:11,output:0,cached:2})
  assert.deepEqual((await invoke()).usage,{input:null,output:null,cached:null})
  const invalid=await invoke({},async()=>Response.json(chat(undefined,{
    prompt_tokens:'4',completion_tokens:-1,prompt_tokens_details:{cached_tokens:1.5}
  })))
  assert.deepEqual(invalid.usage,{input:null,output:null,cached:null})
})

test('Custom loopback server receives exactly one bounded POST, with no credentials for a keyless local model',async t=>{
  let seen
  const server=createServer(async(req,res)=>{
    let data=''
    for await(const chunk of req)data+=chunk
    seen=[req.method,req.url,req.headers.authorization,JSON.parse(data)]
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify(chat()))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const result=await callProvider({...defaults,provider:'custom',model:'local-agent',apiKey:'',
    baseUrl:'http://127.0.0.1:'+server.address().port+'/v1/'})
  assert.equal(result.text,JSON.stringify(examples.work))
  assert.deepEqual(seen.slice(0,3),['POST','/v1/chat/completions',undefined])
  assert.equal(seen[3].model,'local-agent')
  assert.equal(seen[3].response_format,undefined)
})

test('HTTPS custom gateways support versioned paths and a model override',async()=>{
  let url
  await invoke({provider:'custom',model:'custom-1',baseUrl:'https://vendor.example/api/v4/'},async dest=>{
    url=String(dest)
    return Response.json(chat())
  })
  assert.equal(url,'https://vendor.example/api/v4/chat/completions')
})

test('A real same-origin redirect is not followed, even to a second path on the same test server',async t=>{
  const paths=[]
  const server=createServer((req,res)=>{
    paths.push(req.url)
    req.resume()
    if(req.url==='/v1/chat/completions'){
      res.writeHead(307,{Location:'/second'})
      res.end()
    }else res.end(JSON.stringify(chat()))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  await assert.rejects(callProvider({...defaults,provider:'custom',model:'local-agent',
    baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'}),safeError())
  assert.deepEqual(paths,['/v1/chat/completions'])
})

for(const secondProvider of ['openai','deepseek']){
  test('Plan → work → review using real dispatch contracts and '+(secondProvider==='openai'?'one key':'two isolated keys'),async()=>{
    const job={title:'Synthetic project',brief:'Return demo.txt',context:'',lead:'lead',workers:['deputy'],tasks:[]}
    const deputyKey=secondProvider==='openai'?key:'synthetic-second-credential-31'
    const requests=[]
    const run=async(phase,assignment)=>{
      const provider=phase==='work'?secondProvider:'openai'
      const apiKey=phase==='work'?deputyKey:key
      const result=await invoke({phase,provider,apiKey,prompt:makePrompt(job,phase,assignment)},async(url,init)=>{
        requests.push({url,auth:new Headers(init.headers).get('authorization'),body:JSON.parse(init.body)})
        return Response.json(provider==='openai'?openAI(phase):chat(JSON.stringify(examples[phase])))
      })
      return parseAgentJSON(result.text)
    }
    job.tasks=normalizePlan((await run('plan')).tasks,job.workers)
    const item=job.tasks[0]
    assert.equal(item.owner,'deputy')
    item.output=verifyAssignment(job.tasks,item,workResult(await run('work',item)))
    assert.equal(reviewResult(await run('review'),job.tasks).verdict,'pass')
    assert.deepEqual(requests.map(r=>r.auth),[key,deputyKey,key].map(k=>'Bearer '+k))
    assert.deepEqual(requests.map(r=>r.body.model),[presets.openai.lead,presets[secondProvider].deputy,presets.openai.lead])
    assert.match(requests[2].body.input,/hello/)
    for(const {body} of requests){
      for(const secret of [key,deputyKey])assert.ok(!JSON.stringify(body).includes(secret))
    }
  })
}

test('Invalid inputs are rejected before any credential can be sent',async()=>{
  let calls=0
  for(const change of [
    {provider:'unknown'},{provider:'toString'},{phase:'run'},{phase:'constructor'},{model:'a\nb'},{model:' '},
    {apiKey:''},{apiKey:'key\r\nheader'},{prompt:' '},{prompt:key},{model:key},{timeoutMs:-1},{timeoutMs:1.5},
    {prompt:'字'.repeat(1_500_000)},{provider:'custom',baseUrl:'https://vendor.example/v1'},
    ...['http://vendor.example/v1','http://127.0.0.1.other/v1','http://127.1/v1','https://user:pass@vendor.example/v1',
      'https://vendor.example/v1?key=x','https://vendor.example/v1#x','https://vendor.example\\a','file:///v1','']
      .map(baseUrl=>({provider:'custom',model:'local',baseUrl}))
  ]){
    await assert.rejects(invoke(change,async()=>{calls++;return Response.json(chat())}),safeError())
  }
  assert.equal(calls,0)
})

test('No raw HTTP, network, redirect or decoding detail escapes, and no automatic retries',async()=>{
  let calls=0
  for(const status of [301,400,401,403,404,429,500,503]){
    await assert.rejects(invoke({},async()=>{
      calls++
      return new Response('secret payload '+key,{status,headers:{Location:'https://vendor.example'}})
    }),safeError(new RegExp(String(status))))
  }
  assert.equal(calls,8)
  for(const fail of [
    async()=>{throw new Error(key)},
    async()=>{throw new DispatchError(key)},
    async()=>new Response('secret payload '+key),
    async()=>Response.json({error:{message:key}})
  ])await assert.rejects(invoke({},fail),safeError())
  const redirected=Response.json(chat())
  Object.defineProperty(redirected,'redirected',{value:true})
  await assert.rejects(invoke({},async()=>redirected),safeError())
})

test('Incomplete, refused, ambiguous or tool-driven responses never become task output',async()=>{
  const action={type:'function_call',name:'noop',arguments:'{}'}
  const valid=openAI()
  for(const reply of [
    {...valid,status:'incomplete'},{...valid,error:{message:key}},
    {...valid,output:[...valid.output,action]},{...valid,output:[...valid.output,valid.output[1]]},
    {...valid,output:[{type:'message',role:'assistant',content:[{type:'refusal',refusal:key}]}]},
    {...valid,output:[]}
  ])await assert.rejects(invoke({provider:'openai'},async()=>Response.json(reply)),safeError())
  for(const modify of [
    c=>c.finish_reason='length',c=>c.message.refusal=key,c=>c.message.tool_calls=[action],
    c=>c.message.function_call=action,c=>c.message.server_tool_calls=[action],c=>c.message.content='  ',c=>c.message.role='tool'
  ]){
    const reply=chat()
    modify(reply.choices[0])
    await assert.rejects(invoke({},async()=>Response.json(reply)),safeError())
  }
})

test('Model text cannot smuggle control fields, a direct or JSON-escaped key, or a second object',async()=>{
  for(const [phase,text] of [
    ['work',JSON.stringify({...examples.work,apiKey:'other'})],
    ['work',JSON.stringify({...examples.work,files:[{path:'demo.txt',content:'ok',command:'noop'}]})],
    ['work',JSON.stringify({...examples.work,summary:key})],
    ['work',JSON.stringify({...examples.work,summary:key}).replace('synthetic','\\u0073ynthetic')],
    ['plan',JSON.stringify({tasks:[{...task,baseUrl:'https://vendor.example'}]})],
    ['plan',JSON.stringify({tasks:[{...task,owner:'lead'}]})],
    ['review',JSON.stringify({...examples.review,rework:{taskId:'core',feedback:'redo',owner:'other'}})],
    ['work',JSON.stringify(examples.work)+'{}'],['work','secret payload'],['work',' '.repeat(150_001)+'{}']
  ])await assert.rejects(invoke({phase},async()=>Response.json(chat(text))),safeError())
})

test('A running response and a fetch that never resolves both respect the timeout',async()=>{
  let cancelled=false
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array([123]))},cancel(){cancelled=true}})
  await assert.rejects(invoke({timeoutMs:30},async()=>new Response(stream)),safeError(/超时/))
  assert.ok(cancelled)
  await assert.rejects(invoke({timeoutMs:30},()=>new Promise(()=>{})),safeError(/超时/))
})

test('User cancellation masks the reason before and during a request, even with an uncooperative transport',async()=>{
  const controller=new AbortController()
  let calls=0
  const pending=invoke({signal:controller.signal},()=>{calls++;return new Promise(()=>{})})
  controller.abort(new Error(key))
  await assert.rejects(pending,safeError(/取消/))
  await assert.rejects(invoke({signal:controller.signal},async()=>{calls++;return Response.json(chat())}),safeError(/取消/))
  assert.equal(calls,1)
})

test('Actual decoded bytes are bounded even with no Content-Length',async()=>{
  let cancelled=false
  const stream=new ReadableStream({
    start(c){c.enqueue(new Uint8Array(4*1024*1024+1))},
    cancel(){cancelled=true}
  })
  await assert.rejects(invoke({},async()=>new Response(stream)),safeError(/上限|过大|超过/))
  assert.ok(cancelled)
})

test('The body reader keeps multi-byte characters intact between chunks and rejects invalid UTF-8',async()=>{
  const input=Buffer.from(JSON.stringify(chat()))
  const stream=new ReadableStream({start(c){
    for(let i=0;i<input.length;i++)c.enqueue(input.subarray(i,i+1))
    c.close()
  }})
  assert.equal((await invoke({},async()=>new Response(stream))).text,JSON.stringify(examples.work))
  const damaged=Buffer.from(input)
  damaged[damaged.indexOf(Buffer.from('完成'))]=255
  await assert.rejects(invoke({},async()=>new Response(damaged)),safeError())
})
