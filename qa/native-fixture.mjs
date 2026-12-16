// A throwaway loopback upstream for real CLI integration tests. No account required.
// Replace the child environment wholesale with fixture[kind].env. Do not merge it.
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,lstatSync,existsSync} from 'node:fs'
import {createServer} from 'node:http'
import {join,resolve,dirname,basename} from 'node:path'
import {tmpdir} from 'node:os'

function isolate(folder,origin) {
  const user=join(folder,'home')
  const cwd=join(folder,'workspace')
  const codex=join(user,'.codex'), zcode=join(user,'.zcode')
  const temp=join(folder,'tmp')
  const env={}
  for (const key of ['SystemRoot','windir','ComSpec','PATHEXT','PATH','ProgramFiles','ProgramFiles(x86)','SystemDrive','LANG','LC_ALL']) {
    if (process.env[key]) env[key]=process.env[key]
  }
  Object.assign(env, {
    HOME:user,USERPROFILE:user,CODEX_HOME:codex,APPDATA:join(user,'Roaming'),LOCALAPPDATA:join(user,'Local'),
    XDG_CONFIG_HOME:join(user,'config'),XDG_CACHE_HOME:join(user,'cache'),XDG_DATA_HOME:join(user,'data'),
    TEMP:temp,TMP:temp,TMPDIR:temp,NO_COLOR:'1',ZCODE_DATA_BASE_DIR:user,
    ZCODE_PERSONAL_PROVIDER_CONFIG_FILE:join(zcode,'v2','provider_config.json'),
    ZCODE_STORAGE_DIR:join(zcode,'cli'),ZCODE_LOG_DIR:join(zcode,'logs'),
    HTTP_PROXY:origin,HTTPS_PROXY:origin,ALL_PROXY:origin,NO_PROXY:'localhost,127.0.0.1,::1',
    ZCODE_HTTP_PROXY:origin,ZCODE_NO_PROXY:'localhost,127.0.0.1,::1'
  })
  for (const part of [cwd,codex,env.APPDATA,env.LOCALAPPDATA,temp,env.ZCODE_STORAGE_DIR,join(zcode,'v2'),env.ZCODE_LOG_DIR]){
    mkdirSync(part,{recursive:true,mode:0o700})
  }
  return {env,cwd,args:[]}
}

function setupCodex({env},origin,model='fixture-codex'){
  writeFileSync(join(env.CODEX_HOME,'config.toml'),[
    'model = '+JSON.stringify(model),
    'model_provider = "fixture"',
    'check_for_update_on_startup = false',
    'approval_policy = "never"',
    'sandbox_mode = "read-only"',
    '[analytics]',
    'enabled = false',
    '[model_providers.fixture]',
    'name = "Local test only"',
    'wire_api = "responses"',
    'base_url = "'+origin+'/v1"',
    'request_max_retries = 0',
    'stream_max_retries = 0',
    'requires_openai_auth = false',
    'supports_websockets = false',
  ].join('\n'),{flag:'wx',mode:0o600})
}

function setupZCode({env},origin,model='fixture-zcode'){
  const provider={providerId:'fixture',providerName:'Local test only',config:{
    group:'standard-personal',access:{type:'api-key',apiKey:'synthetic-loopback-only'},
    api:{type:'openai-chat-completions',baseUrl:origin+'/v1'},personalModelIds:[model]
  }}
  writeFileSync(env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE,JSON.stringify({schemaVersion:1,config:{
    providerConfigRules:{providerRules:[provider]},
    modelConfigRules:{providerModelRules:[],manualProviderModelRules:[]},
    defaultModelSelection:{providerId:'fixture',modelId:model}
  }}),{flag:'wx',mode:0o600})
  writeFileSync(join(env.ZCODE_STORAGE_DIR,'config.json'),JSON.stringify({
    features:{mcp:false,subagent:false,memory:false,skill:false},memory:{use:false},
    plugins:{enabled:false},skills:{enabled:false},hooks:{enabled:false},ui:{locale:'en-US'}
  }),{flag:'wx',mode:0o600})
}

function replyCodex(res,model,text){
  const response={id:'resp_'+randomUUID(),model,object:'response',created_at:Math.floor(Date.now()/1000),status:'in_progress',output:[]}
  const message={type:'message',id:'msg_'+randomUUID(),role:'assistant',status:'in_progress',content:[]}
  const part={type:'output_text',text:'',annotations:[]}
  let sequence_number=0
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'})
  function send(type,data){
    res.write('event: '+type+'\ndata: '+JSON.stringify({type,sequence_number:sequence_number++,...data})+'\n\n')
  }
  send('response.created',{response})
  if(typeof text==='object'){
    const item={id:'fc_'+randomUUID(),type:'function_call',status:'in_progress',call_id:'call_'+randomUUID(),
      namespace:text.namespace,name:text.name,arguments:''}
    const args=JSON.stringify(text.args)
    const pointer={item_id:item.id,output_index:0}
    send('response.output_item.added',{output_index:0,item})
    send('response.function_call_arguments.delta',{...pointer,delta:args})
    send('response.function_call_arguments.done',{...pointer,name:item.name,arguments:args})
    item.status='completed'
    item.arguments=args
    send('response.output_item.done',{output_index:0,item})
    response.output.push(item)
    response.status='completed'
    response.usage={input_tokens:1,output_tokens:1,total_tokens:2}
    send('response.completed',{response})
    res.end()
    return
  }
  send('response.output_item.added',{output_index:0,item:message})
  const pointer={item_id:message.id,output_index:0,content_index:0}
  send('response.content_part.added',{...pointer,part})
  send('response.output_text.delta',{...pointer,delta:text})
  part.text=text
  send('response.output_text.done',{...pointer,text})
  send('response.content_part.done',{...pointer,part})
  message.status='completed'
  message.content.push(part)
  send('response.output_item.done',{output_index:0,item:message})
  response.status='completed'
  response.output.push(message)
  response.usage={input_tokens:1,output_tokens:1,total_tokens:2}
  send('response.completed',{response})
  res.end()
}

function replyZCode(res,model,text,stream){
  const base={id:'chatcmpl-'+randomUUID(),created:Math.floor(Date.now()/1000),model}
  const fn=typeof text==='object'?{id:'call_'+randomUUID(),type:'function',
    function:{name:text.name,arguments:JSON.stringify(text.args)}}:null
  const finish=fn?'tool_calls':'stop'
  const message=fn?{role:'assistant',content:null,tool_calls:[fn]}:{role:'assistant',content:text}
  if(!stream){
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({...base,object:'chat.completion',choices:[{index:0,message,finish_reason:finish}]}))
    return
  }
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'})
  const first=fn?{role:'assistant',tool_calls:[{index:0,...fn}]}:message
  for(const [delta,finish_reason] of [[first,null],[{},finish]]){
    res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}]})+'\n\n')
  }
  res.end('data: [DONE]\n\n')
}

function latestUser(data) {
  const input=data.input ?? data.messages
  if (typeof input==='string') return input
  const content=input?.findLast(item=>item.role==='user')?.content
  if (typeof content==='string') return content
  return Array.isArray(content) ? content.map(block=>block.text??'').join('\n') : ''
}

export async function startFixture(reply,{root=tmpdir(),zcodePath,inspect,inferencePort}={}) {
  if(inferencePort!==undefined){
    if(reply!=null||!Number.isInteger(inferencePort)||inferencePort<1||inferencePort>65535)throw new Error('Provide a local port only')
  }else if(typeof reply!=='function')throw new Error('Expected a synthetic reply callback')
  const base=resolve(root)
  mkdirSync(base,{recursive:true,mode:0o700})
  const dir=mkdtempSync(join(base,'coyde-isolated-'))
  const calls=[]
  let origin
  const server=createServer(async(req,res)=>{
    try {
      const kind=req.url==='/v1/responses'?'codex':req.url==='/v1/chat/completions'?'zcode':null
      if (!kind || req.method!=='POST' || req.headers.host!=='127.0.0.1:'+server.address().port) {
        res.writeHead(403);res.end();return
      }
      const chunks=[]
      let total=0
      for await(const part of req){
        total+=part.length
        if(total>16*1024*1024) throw new Error('fixture input too large')
        chunks.push(part)
      }
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if(inspect)inspect(data)
      const prompt=latestUser(data)
      const call={kind,prompt}
      calls.push(call)
      if(inferencePort!==undefined){
        // llama.cpp rejects Responses requests combining strict schemas with
        // tools. Text-only workers do not use tools. Keep prompts, schemas
        // and response bytes unchanged and record this adaptation per request.
        let body=Buffer.concat(chunks)
        if(kind==='codex'&&data.text?.format?.type==='json_schema'&&data.tools?.length){
          call.omittedTools=data.tools.length
          delete data.tools
          delete data.tool_choice
          delete data.parallel_tool_calls
          body=JSON.stringify(data)
        }
        const controller=new AbortController()
        res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        const response=await fetch('http://127.0.0.1:'+inferencePort+req.url,{method:'POST',
          headers:{'content-type':'application/json'},body,redirect:'error',signal:controller.signal})
        call.status=response.status
        res.writeHead(response.status,{'content-type':response.headers.get('content-type')||'application/json'})
        for await(const chunk of response.body)res.write(chunk)
        res.end()
        return
      }
      const text=await reply(kind,prompt)
      if(!((typeof text==='string'&&text.trim())||(text?.name&&text.args)))throw new Error('invalid fixture answer')
      if(kind==='codex') replyCodex(res,data.model,text)
      else replyZCode(res,data.model,text,data.stream)
    }catch{
      if(!res.headersSent)res.writeHead(400)
      res.end('Synthetic fixture request failed')
    }
  })
  // Never proxy client traffic to another host.
  server.on('connect',(_req,socket)=>socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'))
  let stopped=false
  async function stop(){
    if(stopped)return
    stopped=true
    if(server.listening){
      await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
    }
    if(dirname(dir)===base && basename(dir).startsWith('coyde-isolated-') && lstatSync(dir).isDirectory()){
      rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:120})
    }
  }
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    origin='http://127.0.0.1:'+server.address().port
    const codex=isolate(join(dir,'codex'),origin)
    const zcode=isolate(join(dir,'zcode'),origin)
    const alias=inferencePort?'coyde-local':undefined
    setupCodex(codex,origin,alias)
    setupZCode(zcode,origin,alias)
    if(zcodePath){
      const bundled=resolve(dirname(zcodePath),'..','config','provider','zcode-builtin.json')
      if(existsSync(bundled)) zcode.env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE=bundled
    }
    return {dir,codex,zcode,calls,stop}
  }catch(err){await stop();throw err}
}
