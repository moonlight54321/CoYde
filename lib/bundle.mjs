import {createHash} from 'node:crypto'
import {crc32} from 'node:zlib'
import {workResult,conflicts} from './dispatch-plan.mjs'

// Files are already small UTF-8 text. Store entries without compression, using
// the Unicode bit and a fixed DOS date so the same revision exports identically.
function zip(entries) {
  const local=[],directory=[]
  let offset=0
  for(const [path,text] of entries) {
    const name=Buffer.from(path)
    const bytes=Buffer.from(text)
    const header=Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50,0)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(0x800,6)
    header.writeUInt16LE(33,12)
    header.writeUInt32LE(crc32(bytes),14)
    header.writeUInt32LE(bytes.length,18)
    header.writeUInt32LE(bytes.length,22)
    header.writeUInt16LE(name.length,26)
    const index=Buffer.alloc(46)
    index.writeUInt32LE(0x02014b50)
    index.writeUInt16LE(20,4)
    header.copy(index,6,4,30)
    index.writeUInt32LE(offset,42)
    directory.push(index,name)
    local.push(header,name,bytes)
    offset+=header.length+name.length+bytes.length
  }
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length,8)
  end.writeUInt16LE(entries.length,10)
  const table=Buffer.concat(directory)
  end.writeUInt32LE(table.length,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...local,table,end])
}

export function bundle(job,taskId) {
  const single=taskId!==undefined
  const selected=single?job.tasks.filter(t=>t.id===taskId):job.tasks
  const reviewed=['ready','changes','accepted'].includes(job.status)&&!!job.review
  if(!single&&!reviewed&&!['cancelled','failed','interrupted','decision'].includes(job.status))throw new Error('请等待主控完成复核')
  if (!selected.length||selected.some(t=>t.status!=='done'||!t.output)) {
    throw new Error(single?'该任务尚未交付':'仍有子任务未完成，请从已交付任务中单独下载')
  }
  if (conflicts(selected).length)throw new Error('不同任务生成了冲突路径，请先返工并明确文件分工')
  const files=[]
  const tasks=selected.map(t=>{
    const {id,owner,title,after}=t
    const result=workResult(t.output)
    const artifacts=result.files.map(({path,content})=>{
      files.push(['project/'+path,content])
      return {path,sha256:createHash('sha256').update(content).digest('hex'),bytes:Buffer.byteLength(content)}
    })
    return {id,owner,title,after,paths:t.paths??[],localReorder:t.localReorder,summary:result.summary,checks:result.checks,risks:result.risks,files:artifacts}
  })
  const manifest={format:'coyde/1',mode:job.mode,title:job.title,status:job.status,lead:job.lead,revision:job.revision,
    strategy:job.strategy,authority:job.authority,originAgent:job.originAgent,routes:job.routes,meter:job.meter,
    comparison:job.comparison,
    scope:single?'task':'project',tasks,review:reviewed?job.review:null,verification:job.verification??null}
  const lines=[
    'CoYde / '+job.title,
    single?'单项快照 · '+taskId+' · 仅包含该任务的交付，可能依赖其他文件':'工程交付',
    job.mode==='demo'?'本地脚本演练，未调用模型':(job.mode==='api'?'API 直连':'原生 CLI')+(reviewed?' 交付，主控进行了静态复核':' 交付，主控未完成复核'),
    job.status==='accepted'?'工程已在工作台中验收':job.status==='ready'?'等待人工验收':'未验收，请先检查文件和依赖',
    '请先审阅 project 文件和 manifest.json 的验证建议，CoYde 未运行这些文件。',
    ...(reviewed?['','工程复核意见',job.review.summary,...job.review.issues.map(s=>'· '+s)]:[])
  ]
  if(job.comparison)lines.push('','本地 JSON 对照',job.comparison.reason,'SHA-256 · '+job.comparison.digest)
  if(job.verification)lines.push('','工程测试记录 · 由操作者提供 · '+(job.verification.outcome==='pass'?'通过':'未通过'),
    job.verification.summary,'SHA-256 · '+job.verification.digest)
  else if(job.requireVerification)lines.push('','此工程需要独立测试记录，当前尚未提供。')
  for(const t of tasks)lines.push('','['+t.id+'] '+t.owner+' · '+t.title,t.summary,...t.checks,...t.risks)
  const archive=zip([...files,['manifest.json',JSON.stringify(manifest,null,2)+'\n'],['REVIEW.txt',lines.join('\n')+'\n']])
  const suffix=(single?'-'+taskId:'')+(reviewed?'':'-unreviewed')
  return {name:'CoYde-'+job.id.slice(0,8)+'-r'+job.revision+suffix+'.zip',base64:archive.toString('base64')}
}
