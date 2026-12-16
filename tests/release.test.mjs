import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {startServer} from '../bin/serve.mjs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const path=name=>fileURLToPath(new URL('../'+name,import.meta.url))
const read=name=>readFileSync(path(name),'utf8')

test('a clean package starts a local bridge and offers offline demo and MCP entry points',()=>{
  const manifest=JSON.parse(read('package.json'))
  assert.equal(manifest.version,'0.1.1')
  assert.match(manifest.scripts.ui,/serve\.mjs --agents/)
  for(const cmd of ['coyde-dispatch','coyde-mcp','coyde-connect'])assert.ok(read(manifest.bin[cmd]).startsWith('#!/usr/bin/env node'))
  const launch=read('CoYde.cmd')
  assert.match(launch,/--agents/)
  assert.match(launch,/--open/)
  assert.doesNotMatch(launch,/--online|--allow-run/)
  const help=spawnSync(process.execPath,[path('bin/serve.mjs'),'--help'],{encoding:'utf8',windowsHide:true,timeout:3000})
  assert.equal(help.status,0)
  assert.match(help.stdout,/--agents/)
  assert.match(help.stdout,/--open/)
  const sample=JSON.parse(read('examples/project.json'))
  assert.deepEqual(sample.workers,['zcode'])
  assert.equal(sample.strategy,'pair')
  assert.match(launch,/runtime\\node\.exe/)
  assert.match(read('Demo.cmd'),/runtime\\node\.exe/)
  assert.equal(sample.lead,'codex')
  assert.ok(!sample.run)
})

test('the terminal demo reaches review without modifying the caller directory or invoking a model',t=>{
  const dir=mkdtempSync(join(tmpdir(),'coyde-release-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const result=spawnSync(process.execPath,[path('examples/demo.mjs')],{cwd:dir,encoding:'utf8',windowsHide:true,
    env:{...process.env,COYDE_HOME:dir,COYDE_CODEX_BIN:'unavailable',COYDE_ZCODE_BIN:'unavailable'},timeout:16000})
  assert.equal(result.status,0,result.stderr)
  assert.match(result.stdout,/Codex/)
  assert.match(result.stdout,/ZCode/)
  assert.match(result.stdout,/test\.mjs/)
  assert.match(result.stdout,/ready/)
  assert.deepEqual(readdirSync(dir),[])
})

test('a second launcher can recognize a local CoYde listener without exposing private paths',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'coyde-open-'))
  const server=await startServer({dir,port:0})
  t.after(async()=>{await server.shutdown();rmSync(dir,{recursive:true,force:true})})
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/')
  assert.equal(response.headers.get('x-coyde-local'),'1')
  assert.ok(!(await response.text()).includes(dir))
})

test('the public replay is backed by the reviewed examples, unchanged test data and the original failing input',async()=>{
  const sources={
    'before.mjs':'65942f0b1c1ee4950e136bbafb82048981aeb56eca152e6d350b3aa8a2903a37',
    'after.mjs':'a868207fc0e3fbe78b29113a0c158174a834d17bb8143ca3de83afe7b4066803',
    'cases.json':'6b95d248f2159dc1fcbf1e9462b29b74945269cd3dc60bc66fa2946dc8a23d29'
  }
  for(const [name,sha256] of Object.entries(sources)){
    assert.equal(createHash('sha256').update(read('examples/latency/'+name)).digest('hex'),sha256)
  }
  const {latency:before}=await import(pathToFileURL(path('examples/latency/before.mjs')))
  const {latency:after}=await import(pathToFileURL(path('examples/latency/after.mjs')))
  const rows=JSON.parse(read('examples/latency/cases.json'))
  assert.equal(rows.length,9)
  assert.deepEqual(rows.filter(([input,want])=>before(input)!==want),[[1.5,'invalid']])
  for(const [input,want] of rows)assert.equal(after(input),want)
  for(const input of [null,undefined,NaN,Infinity,{},[],false,0.1,900.00001])assert.equal(after(input),'invalid')
})
