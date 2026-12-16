import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import * as core from '../lib/index.mjs'

function setup(t,body,options={}) {
  assert.equal(typeof core.createNativeRunner,'function')
  const root=mkdtempSync(join(tmpdir(),'coyde-agent-'))
  const cli=join(root,'cli with spaces.cjs')
  writeFileSync(cli,body)
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:75}))
  return {root,runner:core.createNativeRunner(root,{paths:{codex:cli,zcode:cli},...options})}
}

const codexReply=String.raw`
process.stdin.setEncoding('utf8')
let stdin=''
process.stdin.on('data',chunk=>{stdin+=chunk})
process.stdin.on('end',()=>{
  const payload={args:process.argv.slice(2),input:stdin,cwd:process.cwd(),secret:process.env.COYDE_API_KEY}
  console.log(JSON.stringify({type:'item.completed',item:{type:'error',severity:'warning',message:'ignore'}}))
  console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Progress only'}}))
  console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(payload)}}))
  console.log(JSON.stringify({type:'turn.completed'}))
})
`

test('Codex gets a literal stdin prompt and a read-only isolated workspace',async t=>{
  const save=process.env.COYDE_API_KEY
  process.env.COYDE_API_KEY='never-forward-me'
  t.after(()=>{if(save==null)delete process.env.COYDE_API_KEY;else process.env.COYDE_API_KEY=save})
  const {root,runner}=setup(t,codexReply)
  const prompt='CoYde / work\n"你好 🌍" | $env:DO_NOT_EXPAND & 100%\n'
  const result=JSON.parse(await runner.run({agent:'codex',prompt}))
  assert.ok(result.args.includes('--ephemeral'))
  assert.ok(result.args.includes('read-only'))
  assert.ok(result.args.includes('--json'))
  assert.ok(result.args.includes('features.shell_tool=false'))
  assert.ok(result.args.includes('features.multi_agent=false'))
  assert.ok(result.args.includes('skills.include_instructions=false'))
  assert.ok(result.args.some(v=>v.includes('mcp_servers.coyde')&&v.includes('enabled=false')))
  assert.ok(!result.args.join('').includes('你好'))
  assert.equal(result.secret,undefined)
  assert.equal(result.input,prompt)
  assert.ok(result.cwd.startsWith(root))
  assert.ok(!JSON.stringify(runner.info).includes(root))
  assert.deepEqual(readdirSync(root).filter(x=>x!=='cli with spaces.cjs'),[])
})

test('ZCode receives literal prompt arguments, plan mode, no shell and a parsed JSON response',async t=>{
  const {runner}=setup(t,"console.log(JSON.stringify({projection:{status:'idle'},response:JSON.stringify(process.argv.slice(2))},null,2))")
  const prompt='CoYde / work\n"ZCode" 日本語 $(not-a-command) | &'
  const args=JSON.parse(await runner.run({agent:'zcode',prompt}))
  assert.equal(args[args.indexOf('--mode')+1],'plan')
  assert.ok(args.includes('--json'))
  assert.ok(args.includes('--disallowed-tools'))
  const denied=args[args.indexOf('--disallowed-tools')+1].split(' ')
  for(const tool of ['SendToSession','ReadSession','ForkSession','ListSessions','Write','Bash','Agent'])assert.ok(denied.includes(tool),tool)
  assert.equal(args[args.indexOf('--prompt')+1],prompt)
})

test('Codex receives a private schema for each stage, with a nullable rework request and no user-selected output path',async t=>{
  const {root,runner}=setup(t,[
    "const fs=require('node:fs')",
    "const path=process.argv[process.argv.indexOf('--output-schema')+1]",
    "const obj=JSON.parse(fs.readFileSync(path,'utf8'))",
    "console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify({obj,path})}}))",
    "console.log(JSON.stringify({type:'turn.completed'}))"
  ].join('\n'))
  for(const [phase,fields] of [['plan',['tasks']],['work',['summary','files','checks','risks']],['review',['verdict','summary','issues','rework']]]){
    const {obj,path}=JSON.parse(await runner.run({agent:'codex',phase,prompt:'text',path:'outside'}))
    assert.equal(obj.type,'object')
    assert.equal(obj.additionalProperties,false)
    assert.deepEqual(obj.required,fields)
    assert.ok(path.startsWith(root))
    if(phase==='review')assert.ok(obj.properties.rework.anyOf.some(v=>v.type==='null'))
    assert.equal(readdirSync(root).length,1)
  }
})

test('missing completion, bad output, provider errors and process errors never report success or leak raw text',async t=>{
  for (const [agent,src] of [
    ['codex',"console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'private-text'}}))"],
    ['codex',"console.log(JSON.stringify({type:'turn.failed',error:{message:'private-text'}}))"],
    ['zcode',"console.log('private-text')"],
    ['zcode',"console.log(JSON.stringify({response:'private-text',projection:{status:'error'}}))"],
    ['zcode',"console.error('private-text'); process.exitCode=1"]
  ]) {
    const {runner}=setup(t,src)
    await assert.rejects(runner.run({agent,prompt:'x'}), e=>!e.message.includes('private-text')&&/Codex|ZCode/.test(e.message))
  }
})

test('timeout and cancellation terminate a running child and reclaim its working folder',async t=>{
  const {root,runner}=setup(t,'setInterval(()=>{},10000)',{timeoutMs:450})
  await assert.rejects(runner.run({agent:'zcode',prompt:'x'}),/超时/)
  const controller=new AbortController()
  const run=runner.run({agent:'codex',prompt:'x',signal:controller.signal})
  setTimeout(()=>controller.abort(),100)
  await assert.rejects(run,/取消/)
  assert.deepEqual(readdirSync(root),['cli with spaces.cjs'])
})

test('a missing executable is reported and cannot be supplied by a job',async t=>{
  const {runner}=setup(t,'process.exit(88)',{paths:{codex:null,zcode:null}})
  assert.equal(runner.info.zcode.available,false)
  await assert.rejects(runner.run({agent:'zcode',command:process.execPath,prompt:'x'}),/未找到/)
  await assert.rejects(runner.run({agent:'other',prompt:'x'}),/执行端/)
})

test('a separate child profile overrides global Codex instructions without reading or exposing them',async t=>{
  const temp=mkdtempSync(join(tmpdir(),'coyde-input-'))
  const child=join(temp,'neutral')
  mkdirSync(child)
  writeFileSync(join(temp,'AGENTS.md'),'global-personal-sentinel')
  const old={...process.env}
  t.after(()=>{
    for(const key of ['CODEX_HOME','COYDE_CODEX_HOME']){
      if(old[key]===undefined)delete process.env[key]
      else process.env[key]=old[key]
    }
    rmSync(temp,{recursive:true,force:true})
  })
  process.env.CODEX_HOME=temp
  delete process.env.COYDE_CODEX_HOME
  const script="console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:process.env.CODEX_HOME}}));console.log(JSON.stringify({type:'turn.completed'}))"
  const original=setup(t,script).runner
  assert.equal(original.info.codex.globalInstructions,true)
  assert.ok(!JSON.stringify(original.info).includes('sentinel'))
  const service=core.createBridge(temp,{runner:original})
  try{assert.equal(service.info().agents.codex.globalInstructions,true)}finally{await service.close()}
  process.env.COYDE_CODEX_HOME=child
  const neutral=setup(t,script).runner
  assert.equal(neutral.info.codex.globalInstructions,false)
  assert.equal(await neutral.run({agent:'codex',prompt:'text'}),child)
  assert.equal(process.env.CODEX_HOME,temp)
  assert.equal(readdirSync(child).length,0)
  process.env.COYDE_CODEX_HOME='relative/path'
  assert.throws(()=>setup(t,script),/COYDE_CODEX_HOME/)
})

test('long ZCode inputs use bounded numbered attachments; an incomplete receipt fails closed',async t=>{
  const {runner}=setup(t,[
    "const fs=require('node:fs'),crypto=require('node:crypto')",
    "const args=process.argv.slice(2)",
    "const parts=args.flatMap((x,i)=>x==='--attach'?[fs.readFileSync(args[i+1],'utf8')]:[])",
    "const rows=parts.map(text=>JSON.parse(text))",
    "const ack=rows.map(r=>r.ack)",
    "const body=rows.map(r=>r.text).join('')",
    "const digest=crypto.createHash('sha256').update(body).digest('hex')",
    "if(body.includes('FAIL_RECEIPT'))ack.pop()",
    "console.log(JSON.stringify({response:JSON.stringify({ack,digest,slots:rows.map(r=>r.slot),lengths:parts.map(s=>Buffer.byteLength(s)),arg:args[args.indexOf('--prompt')+1]})}))"
  ].join('\n'))
  const prompt='CoYde / review\n'+'中文a🌏 " \\foo\n'.repeat(7600)
  const result=JSON.parse(await runner.run({agent:'zcode',prompt}))
  const {createHash}=await import('node:crypto')
  assert.equal(result.digest,createHash('sha256').update(prompt).digest('hex'))
  assert.ok(result.lengths.length>3)
  assert.ok(result.lengths.every(n=>n<=36*1024))
  assert.ok(result.slots.every((v,i)=>v===i+1))
  assert.doesNotMatch(result.arg,/foo/)
  await assert.rejects(runner.run({agent:'zcode',prompt:prompt+'FAIL_RECEIPT'}),/分块|回执/)
})
