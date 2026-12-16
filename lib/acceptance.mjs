import {createHash} from 'node:crypto'
import {filePath,DispatchError} from './dispatch-plan.mjs'
import {redact} from './handoff.mjs'

// A held-out JSON answer is intentionally separate from the model prompts.
// Only its path and canonical SHA-256 digest are stored in the workspace.
export function jsonDigest(content){
  if(typeof content!=='string'||!content.isWellFormed()||content.length>64000)throw new DispatchError('JSON 对照文件须为 64,000 字符以内的文本')
  let root
  try{root=JSON.parse(content)}catch{throw new DispatchError('JSON 语法无效')}
  let keys=0
  function canonical(value,level=0){
    if(level>64)throw new DispatchError('JSON 层级超过上限')
    if(typeof value==='number'&&(!Number.isFinite(value)||Number.isInteger(value)&&!Number.isSafeInteger(value))){
      throw new DispatchError('JSON 包含越界数值，请用字符串表示大整数')
    }
    if(typeof value==='string'&&!value.isWellFormed())throw new DispatchError('JSON 包含无效字符')
    if(Array.isArray(value))return '['+value.map(child=>canonical(child,level+1)).join(',')+']'
    if(!value||typeof value!=='object')return JSON.stringify(value)
    const names=Object.keys(value).sort()
    keys+=names.length
    return '{'+names.map(name=>canonical(name,level+1)+':'+canonical(value[name],level+1)).join(',')+'}'
  }
  const text=canonical(root)
  // JSON.parse keeps only the last occurrence of each object member. Count
  // original member tokens to catch duplicate keys, including escaped names.
  let tokens=0
  for(const token of content.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/g))if(token[1])tokens++
  if(tokens!==keys)throw new DispatchError('JSON 存在重复的对象字段')
  return createHash('sha256').update(text).digest('hex')
}

export function baseline(input){
  if(input===undefined||input===null)return undefined
  const path=filePath(input.path)
  if(!/\.json$/i.test(path)||redact(path).count)throw new DispatchError('请指定有效的 JSON 交付路径')
  const digest=input.content!==undefined?jsonDigest(input.content):input.digest
  if(typeof digest!=='string'||!/^[0-9a-f]{64}$/.test(digest))throw new DispatchError('无效的 JSON 对照摘要')
  return {path,digest}
}

export function compareDelivery(job){
  if(!job.reference)return undefined
  const {path,digest}=job.reference
  const task=job.tasks.find(t=>t.output?.files.some(file=>file.path===path))
  const report={path,taskId:task?.id??job.tasks.find(t=>t.paths?.includes(path))?.id,outcome:'fail',digest}
  if(!task)return {...report,reason:'未交付对照文件 '+path}
  const file=task.output.files.find(file=>file.path===path)
  try{report.actual=jsonDigest(file.content)}
  catch(e){
    if(!(e instanceof DispatchError))throw e
    return {...report,reason:path+' · '+e.message}
  }
  if(report.actual!==digest)return {...report,reason:path+' 与本地对照不符，请按要求复查值、类型、字段和数组顺序'}
  return {...report,outcome:'pass',reason:path+' 与本地 JSON 对照一致'}
}

export function applyComparison(job){
  const report=job.comparison
  if(report?.outcome!=='fail')return
  const verdict=job.review.verdict
  job.review.verdict='revise'
  job.review.issues.unshift(report.reason)
  if(verdict==='pass')job.review.summary='主控给出通过意见，本地 JSON 对照未通过'
  if(report.taskId)job.review.rework={taskId:report.taskId,feedback:report.reason}
  else delete job.review.rework
}
