import {fileURLToPath} from 'node:url'

// Produce independent snippets. Never read, rewrite or merge a client's own config.
export function connector({port=43173,allowRun=false,session=false}={}) {
  if(!Number.isInteger(port)||port<1||port>65535) throw new Error('端口须为 1 至 65535 的整数')
  if(session&&allowRun!==true)throw new Error('原会话主控模式需要 --allow-run')
  const command=process.execPath
  const args=[fileURLToPath(new URL('../bin/mcp.mjs',import.meta.url)),'--port',String(port)]
  if(allowRun===true)args.push('--allow-run')
  const argList=as=>session?[...args,'--as',as]:args
  return {
    codex:['[mcp_servers.coyde]','command = '+JSON.stringify(command),'args = '+JSON.stringify(argList('codex'))].join('\n'),
    zcode:JSON.stringify({mcpServers:{coyde:{command,args:argList('zcode')}}},null,2)
  }
}
