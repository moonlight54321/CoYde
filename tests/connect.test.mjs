import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {startServer} from '../bin/serve.mjs'

const script=fileURLToPath(new URL('../bin/connect.mjs',import.meta.url))
const service=fileURLToPath(new URL('../bin/mcp.mjs',import.meta.url))
const run=(dir,...args)=>spawnSync(process.execPath,[script,...args],{cwd:dir,encoding:'utf8',windowsHide:true})

test('connection snippets are absolute, port-specific, drafts only by default, and never install or edit local config',t=>{
  const dir=mkdtempSync(join(tmpdir(),'coyde-config-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const from=(...args)=>{
    const r=run(dir,...args)
    assert.equal(r.status,0,r.stderr)
    return r.stdout.trim()
  }
  const expected={command:process.execPath,args:[service,'--port','43876']}
  const codex=from('--port','43876','--client','codex')
  const zcode=JSON.parse(from('--port','43876','--client','zcode'))
  assert.deepEqual(zcode,{mcpServers:{coyde:expected}})
  assert.match(codex,/^\[mcp_servers\.coyde\]/)
  assert.ok(codex.includes('command = '+JSON.stringify(expected.command)))
  assert.deepEqual(JSON.parse(codex.match(/^args = (.+)$/m)[1]),expected.args)
  assert.equal(from().includes('--allow-run'),false)
  const full=JSON.parse(from('--client','zcode','--allow-run'))
  assert.deepEqual(full.mcpServers.coyde.args,[service,'--port','43173','--allow-run'])
  assert.match(from('--client','codex','--allow-run'),/"--allow-run"/)
  for (const args of [['--port','0'],['--port','65536'],['--port','9000/xxx'],['--client','custom'],['--port','0xA']]){
    const result=run(dir,...args)
    assert.notEqual(result.status,0)
    assert.equal(result.stdout,'')
  }
  assert.deepEqual(readdirSync(dir),[])
})

test('the UI can copy a setup snippet only for its own running port and installed bridge',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'coyde-config-test-'))
  const server=await startServer({dir,port:0})
  t.after(async()=>{await server.shutdown();rmSync(dir,{recursive:true,force:true})})
  const port=server.address().port
  const origin='http://127.0.0.1:'+port
  const ask=async props=>{
    const r=await fetch(origin+'/api',{method:'POST',headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({action:'connect',port:1234,command:'other',...props})})
    assert.equal(r.status,200)
    return r.json()
  }
  const data=await ask({allowRun:'true'})
  const pair=JSON.parse(data.zcode).mcpServers.coyde
  assert.equal(pair.command,process.execPath)
  assert.deepEqual(pair.args,[service,'--port',String(port)])
  const allowed=await ask({allowRun:true})
  assert.ok(allowed.codex.includes('--allow-run'))
  assert.ok(allowed.zcode.includes('--allow-run'))
})
