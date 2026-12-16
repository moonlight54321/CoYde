import {spawn,execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {statSync,lstatSync,mkdtempSync,rmSync,mkdirSync,writeFileSync,realpathSync} from 'node:fs'
import {join,dirname,basename,resolve,delimiter,isAbsolute} from 'node:path'
import {DispatchError,agents,parseAgentJSON,responseSchemas,dispatchSchema} from './dispatch-plan.mjs'

const windows=process.platform==='win32'
function file(p) {
  try{return !!(p&&statSync(p,{throwIfNoEntry:false})?.isFile())}catch{return false}
}
const labels={codex:'Codex',zcode:'ZCode'}
function onPath(command) {
  const dirs=(process.env.PATH||'').split(delimiter).filter(isAbsolute)
  return dirs.map(dir=>join(dir,windows?command+'.exe':command)).find(file)
}

// A Windows desktop launched from Explorer may not have the app-only PATH.
// Ask the OS for the installed package without scanning other users' folders.
function desktopCodex() {
  if(!windows||!process.env.SystemRoot)return
  const powershell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  try{
    const dir=execFileSync(powershell,['-NoProfile','-NonInteractive','-Command',
      '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],
      {encoding:'utf8',timeout:5000,windowsHide:true,stdio:['ignore','pipe','ignore']}).trim()
    if(dir&&isAbsolute(dir))return join(dir,'app','resources','codex.exe')
  }catch{}
}

// No browser or model value is allowed to choose an executable or a cwd.
export function discoverAgents() {
  const e=process.env
  const desktop=windows?
    [e.LOCALAPPDATA&&join(e.LOCALAPPDATA,'Programs'),e.ProgramFiles,'C:\\','D:\\','E:\\'].filter(Boolean).map(dir=>join(dir,'ZCode','resources','glm','zcode.cjs')):
    ['/Applications/ZCode.app/Contents/Resources/glm/zcode.cjs','/opt/ZCode/resources/glm/zcode.cjs']
  const paths={
    codex:e.COYDE_CODEX_BIN || (file(e.CODEX_APP_RUNTIME_CLI_PATH)?e.CODEX_APP_RUNTIME_CLI_PATH:onPath('codex')||desktopCodex()),
    zcode:e.COYDE_ZCODE_BIN || onPath('zcode') || desktop.find(file),
  }
  return Object.fromEntries(agents.map(k=>[k,paths[k]&&isAbsolute(paths[k])&&file(paths[k])?paths[k]:null]))
}

function childEnv(agent,path,cwd,codexHome) {
  const env={}
  for (const key of ['SystemRoot','SystemDrive','windir','ComSpec','PATHEXT','PATH','ProgramFiles','ProgramFiles(x86)',
    'LANG','LC_ALL','USER','USERNAME','USERPROFILE','HOME','APPDATA','LOCALAPPDATA','TEMP','TMP','TMPDIR',
    'XDG_CONFIG_HOME','XDG_DATA_HOME','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY','SSL_CERT_FILE','NODE_EXTRA_CA_CERTS']) {
    if (process.env[key]) env[key]=process.env[key]
  }
  env.NO_COLOR='1'
  if (agent==='codex') {
    if(codexHome)env.CODEX_HOME=codexHome
  } else {
    for(const key of ['ZCODE_DATA_BASE_DIR','ZCODE_PERSONAL_PROVIDER_CONFIG_FILE','ZCODE_HTTP_PROXY','ZCODE_NO_PROXY']){
      if(process.env[key])env[key]=process.env[key]
    }
    const builtin=resolve(dirname(path),'..','config','provider','zcode-builtin.json')
    if (file(builtin)) env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE=builtin
    env.ZCODE_STORAGE_DIR=join(cwd,'.runtime')
    env.ZCODE_LOG_DIR=join(cwd,'.logs')
    mkdirSync(env.ZCODE_STORAGE_DIR,{mode:0o700})
    writeFileSync(join(env.ZCODE_STORAGE_DIR,'config.json'),JSON.stringify({
      features:{mcp:false,subagent:false,memory:false,skill:false},memory:{use:false},
      plugins:{enabled:false},skills:{enabled:false},hooks:{enabled:false}
    }),{flag:'wx',mode:0o600})
  }
  return env
}

function decode(agent,text) {
  let answer
  try {
    if (agent==='codex') {
      let finished=false
      for(const line of text.trim().split('\n')) {
        if(!line.trim())continue
        const event=JSON.parse(line)
        if(event.type==='turn.failed'||event.type==='error')throw new Error()
        if(event.type==='item.completed'&&event.item?.type==='agent_message')answer=event.item.text
        if(event.type==='turn.completed')finished=true
      }
      if(!finished)throw new Error()
    } else {
      const data=JSON.parse(text)
      if (data.error || (data.projection?.status && !['idle','completed'].includes(data.projection.status)))throw new Error()
      answer=data.response
    }
  } catch {throw new DispatchError(labels[agent]+' 未正常结束或输出格式不匹配')}
  if (typeof answer!=='string' || !answer.trim())throw new DispatchError(labels[agent]+' 没有返回最终答复')
  return answer
}

function stopChild(child) {
  if (!child.pid || child.exitCode!==null || child.signalCode!==null) return
  if (windows) {
    const kill=spawn(join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],
      {windowsHide:true,shell:false,stdio:'ignore'})
    kill.once('error',()=>child.kill())
    kill.once('exit',code=>{if(code)child.kill()})
  } else {
    try {process.kill(-child.pid,'SIGKILL')} catch {child.kill('SIGKILL')}
  }
}

function attachments(args,prompt,cwd) {
  // Count encoded JSON bytes and iterate Unicode scalars, never UTF-16 halves.
  const parts=[]
  let text='',size=0
  for(const ch of prompt) {
    const bytes=Buffer.byteLength(JSON.stringify(ch))-2
    if(size+bytes>35*1024) {parts.push(text);text='';size=0}
    text+=ch
    size+=bytes
  }
  parts.push(text)
  if(parts.length>16)throw new DispatchError('ZCode 材料超过 16 个分块，请先缩小子任务范围')
  args.push('--prompt','CoYde 任务分为 '+parts.length+' 个附件。按 slot 顺序拼接各附件的 text，依照拼接后的任务协议交付。'+
    '在最终返回的 JSON 对象中额外加入 ack 字段，按顺序列出每个附件末尾的 ack 字符串数组。若材料缺失请返回空数组，不要猜测。')
  return parts.map((text,i)=>{
    const path=join(cwd,'part-'+String(i+1).padStart(2,'0')+'.txt')
    const ack=randomBytes(4).toString('hex')
    writeFileSync(path,JSON.stringify({slot:i+1,of:parts.length,text,ack}),{flag:'wx',mode:0o600})
    args.push('--attach',path)
    return ack
  })
}

function invoke(agent,path,prompt,cwd,env,timeoutMs,signal,phase,workers) {
  const name=labels[agent]
  let receipt
  const script=/\.(?:cjs|mjs|js)$/i.test(path)
  const args=script?[path]:[]
  if (agent==='codex') {
    // CoYde invokes workers for text proposals only. Keep the user's selected
    // provider but do not expose our own supervisory MCP or invite recursion.
    args.push('exec','--ephemeral','-s','read-only','--color','never','--skip-git-repo-check',
      '-c','mcp_servers.coyde={command="node",enabled=false}',
      '-c','features.multi_agent=false','-c','features.shell_tool=false',
      '-c','features.plugins=false','-c','features.hooks=false',
      '-c','skills.include_instructions=false','-c','web_search="disabled"',
      '-c','memories.use_memories=false','-c','memories.generate_memories=false',
      '-c','project_doc_max_bytes=0','--json')
    if(Object.hasOwn(responseSchemas,phase)){
      const schema=join(cwd,'response.schema.json')
      writeFileSync(schema,JSON.stringify(dispatchSchema(phase,workers)),{flag:'wx',mode:0o600})
      args.push('--output-schema',schema)
    }
    args.push('-')
  } else {
    args.push('--cwd',cwd,'--mode','plan','--no-color','--json','--workflow-mode','disabled',
      '--disallowed-tools',['Bash Edit Write Agent Task TaskStop AskUserQuestion EnterPlanMode ExitPlanMode',
        'Read Glob Grep WebSearch WebFetch TodoRead TodoWrite ListModels ListSessions ReadSession',
        'CreateSession ForkSession SendToSession WaitSessions InterruptSession RenameSession'].join(' '))
    if (JSON.stringify(prompt).length>22000) receipt=attachments(args,prompt,cwd)
    else args.push('--prompt',prompt)
  }
  return new Promise((resolve,reject)=>{
    const child=spawn(script?process.execPath:path,args,{cwd,env,shell:false,detached:!windows,windowsHide:true,stdio:['pipe','pipe','pipe']})
    let stdout=[], bytes=0,diagnostic='',reason
    const stop=why=>{
      if (reason)return
      reason=why
      stopChild(child)
    }
    const cancel=()=>stop('已取消')
    const timer=setTimeout(()=>stop('执行超时'),timeoutMs)
    signal?.addEventListener('abort',cancel,{once:true})
    if (signal?.aborted)cancel()
    child.stdout.on('data',buf=>{
      bytes+=buf.length
      if(bytes>4*1024*1024)stop('输出过大')
      else stdout.push(buf)
    })
    child.stderr.on('data',buf=>{diagnostic=(diagnostic+buf.toString('utf8')).slice(-4096)})
    child.once('error',()=>{reason='进程无法启动，请检查程序路径'})
    child.stdin.on('error',()=>{})
    child.stdin.end(agent==='codex'?prompt:'')
    child.once('close',code=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
      if (reason) return reject(new DispatchError(name+' '+reason))
      if (code!==0) {
        const why=/401|login|unauthorized|authenticat|登录/i.test(diagnostic)?'请在客户端检查登录状态':
          /quota|余额|额度|429/i.test(diagnostic)?'请检查额度与限流':
          /provider|model|配置/i.test(diagnostic)?'请检查模型配置':'请检查客户端与模型连接'
        return reject(new DispatchError(name+' 退出码 '+code+'，'+why))
      }
      try {
        const answer=decode(agent,Buffer.concat(stdout).toString('utf8'))
        if (receipt && JSON.stringify(parseAgentJSON(answer).ack)!==JSON.stringify(receipt)) {
          throw new DispatchError('ZCode 任务分块回执不完整，请缩小范围后重试')
        }
        resolve(answer)
      }
      catch(e){reject(e)}
    })
  })
}

export function createNativeRunner(root,{paths=discoverAgents(),environments={},timeoutMs=240_000}={}) {
  const base=realpathSync(root)
  const customHome=process.env.COYDE_CODEX_HOME
  if(!environments.codex&&customHome&&(!isAbsolute(customHome)||!statSync(customHome,{throwIfNoEntry:false})?.isDirectory())){
    throw new Error('COYDE_CODEX_HOME 应指向已配置的独立目录，请使用绝对路径')
  }
  const codexHome=environments.codex?.CODEX_HOME||customHome||process.env.CODEX_HOME
  const info=Object.fromEntries(agents.map(k=>[k,{available:!!(paths[k]&&isAbsolute(paths[k])&&file(paths[k]))}]))
  info.codex.globalInstructions=['AGENTS.md','AGENTS.override.md'].some(name=>file(join(codexHome||join(homedir(),'.codex'),name)))
  return {
    info,
    async run({agent,phase,prompt,signal,workers}){
      if(!agents.includes(agent))throw new DispatchError('未知执行端')
      if(!info[agent].available)throw new DispatchError('未找到 '+labels[agent]+' 命令行')
      if(signal?.aborted)throw new DispatchError('任务已取消')
      const cwd=mkdtempSync(join(base,'agent-'))
      try {
        const path=paths[agent]
        const env=environments[agent] || childEnv(agent,path,cwd,codexHome)
        return await invoke(agent,path,prompt,cwd,env,timeoutMs,signal,phase,workers)
      } finally {
        // Only remove a directory created for this invocation, never a source checkout.
        if (dirname(cwd)===base && basename(cwd).startsWith('agent-') && lstatSync(cwd,{throwIfNoEntry:false})?.isDirectory()
            && realpathSync(cwd)===cwd) {
          rmSync(cwd,{recursive:true,force:true,maxRetries:3,retryDelay:100})
        }
      }
    },
  }
}
