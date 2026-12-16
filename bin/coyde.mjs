#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { homedir } from 'node:os'
import { join, extname } from 'node:path'
import { statSync, readFileSync } from 'node:fs'
import { initialize, openWorkspace, createModel } from '../lib/index.mjs'

const help = `CoYde · 会话与交接
用法  coyde [--dir 工作区] 命令 [参数]
  init [default|developer]   初始化信箱，保留已有文件
  new [标题]                  新建会话，读取当前信箱
  import <文件>               导入 JSON / JSONL / MD / TXT
  list | show <会话>          查看会话
  mailbox                    查看有效人设、需求、记忆
  preview <会话> <问题>       预览本轮将发送的消息，不联网
  ask <会话> <问题>           默认离线演示，加 --online 才请求模型
  preview-reflect <会话> [来源]   预览提炼请求，不联网
  reflect <会话> [来源]       --online 发送一条用户发言和已确认记忆，生成待审建议
  propose <会话> <内容>       手写建议，可加 --source i1 或 t1、--target m1
  memory                     查看记忆、待审建议与版本历史
  accept <建议> | reject <建议>
  rollback <版本>             追加恢复版本
联网 ask 会发送有效信箱和本会话历史（含导入及此前离线轮次），请先预览
联网配置  COYDE_BASE_URL (含 /v1), COYDE_MODEL, COYDE_API_KEY (可选)
默认工作区为 ~/.coyde/default，可用 COYDE_HOME 或 --dir 指定`

async function main() {
  const {values,positionals} = parseArgs({allowPositionals:true,options:{
    dir:{type:'string'}, online:{type:'boolean'}, help:{type:'boolean',short:'h'},
    source:{type:'string'}, target:{type:'string'}
  }})
  const [action,a,b,...extra] = positionals
  if (!action || values.help || action === 'help') return console.log(help)
  const root = values.dir || process.env.COYDE_HOME || join(homedir(),'.coyde','default')
  const counts = {init:[0,1],new:[0,1],import:[1],list:[0],show:[1],mailbox:[0],preview:[2],
    ask:[2],reflect:[1,2],'preview-reflect':[1,2],propose:[2],memory:[0],accept:[1],reject:[1],rollback:[1]}
  if (!Object.hasOwn(counts,action) || extra.length || !counts[action].includes(positionals.length-1)) {
    throw new Error('命令或参数数量有误，运行 --help 查看示例')
  }
  if (action!=='propose' && (values.target!==undefined || values.source!==undefined)) {
    throw new Error('只有 propose 支持 --target 和 --source')
  }
  if (values.online && !['ask','reflect'].includes(action)) throw new Error('只有 ask 和 reflect 支持 --online')
  if (action==='init') return {root:initialize(root,a)}
  if (action==='reflect' && !values.online) throw new Error('自动提炼需要 --online，也可以用 propose 手写建议')
  const model = values.online ? createModel({
    baseUrl:process.env.COYDE_BASE_URL,model:process.env.COYDE_MODEL,apiKey:process.env.COYDE_API_KEY
  }) : undefined
  const ws = openWorkspace(root,{model})
  try {
    switch(action) {
      case 'new': return ws.newSession(a)
      case 'import': {
        const file = statSync(a)
        if (!file.isFile() || file.size>2097152) throw new Error('请提供不超过 2 MiB 的普通文件')
        const text = new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(a))
        const s = ws.importSession(text,extname(a).slice(1).toLowerCase())
        return {id:s.id,title:s.title,imported:s.imported.length,receipt:s.receipt}
      }
      case 'list': return ws.list()
      case 'show': return ws.session(a)
      case 'mailbox': return ws.mailbox()
      case 'preview': return ws.preview(a,b)
      case 'ask': return await ws.ask(a,b)
      case 'preview-reflect': return ws.previewReflection(a,b)
      case 'reflect': return await ws.reflect(a,b)
      case 'propose': return ws.propose(a,b,{sourceTurnId:values.source,targetId:values.target})
      case 'memory': return ws.memory()
      case 'accept': case 'reject': return ws.review(a,action).version
      case 'rollback': {
        if (!/^\d+$/.test(a)) throw new Error('版本须为非负整数')
        return ws.rollback(Number(a)).version
      }
    }
  } finally { ws.close() }
}

main().then(result=>{
  if (result!==undefined) console.log(JSON.stringify(result,null,2))
}).catch(err=>{
  console.error('CoYde · ' + JSON.stringify(err.message))
  process.exitCode = 1
})
