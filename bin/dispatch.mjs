#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {gateway,recordVerification} from '../lib/gateway.mjs'

async function main() {
  const {values,positionals:[command,id,revision]}=parseArgs({allowPositionals:true,options:{
    port:{type:'string'}, run:{type:'boolean'},wait:{type:'boolean'},file:{type:'string'},help:{type:'boolean',short:'h'}
  }})
  if(values.help||!command){
    console.log('CoYde · 本机调度台客户端\n  status | get <id> | wait <id>\n  submit [--file project.json] [--run] [--wait]\n  start|approve|retry|recheck <id> <revision> --run [--wait]\n  cancel <id> --run\n  rework <id> <revision> --file feedback.json --run\n  verify <id> <revision> --file tests.json\n默认端口 43173。submit 可从 stdin 读取 JSON。--run 会使用本机模型额度。')
    return
  }
  const call=gateway({port:Number(values.port??43173),allowRun:!!values.run})
  let data={}
  if (command==='submit'||command==='rework'||command==='verify'||values.file){
    try {data=JSON.parse(readFileSync(values.file||0,'utf8').replace(/^\uFEFF/,''))}
    catch {throw new Error('请输入有效的 UTF-8 JSON 工程或反馈文件')}
  }
  if(command==='submit')data.run=!!values.run
  if(id)data.id=id
  if(revision)data.revision=Number(revision)
  if(command==='verify'&&(!id||!revision||values.run))throw new Error('verify 需要工程 ID 和版本，不需要 --run')
  let job=command==='verify'?await recordVerification(data,{port:Number(values.port??43173)}):
    await call('coyde_'+(command==='submit'?'dispatch':command),data)
  while (values.wait && ['queued','planning','running','reviewing'].includes(job.status)) {
    job=await call('coyde_wait',{id:job.id,seconds:20})
  }
  console.log(JSON.stringify(job,null,2))
  if (['failed','cancelled','interrupted'].includes(job.status))process.exitCode=2
}
main().catch(e=>{console.error('CoYde · '+e.message);process.exitCode=1})
