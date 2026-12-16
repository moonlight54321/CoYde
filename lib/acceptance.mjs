import {createHash} from 'node:crypto'
import {filePath,DispatchError} from './dispatch-plan.mjs'
import {redact} from './handoff.mjs'
import {parseReference} from './json-compare.mjs'

// A held-out JSON answer is intentionally separate from the model prompts.
// Only its path and canonical SHA-256 digest are stored in the workspace.
export function jsonDigest(content){
  try{return createHash('sha256').update(parseReference(content).text).digest('hex')}
  catch(error){throw new DispatchError(error.message)}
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
