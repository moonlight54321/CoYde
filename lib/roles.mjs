import {agents,taskLimit,DispatchError} from './dispatch-plan.mjs'

export function roles(data) {
  const api=data.mode==='api'
  const lead=data.lead===undefined?(api?'lead':'codex'):data.lead
  if(api?lead!=='lead':!agents.includes(lead))throw new DispatchError(api?'API 主控角色不正确':'主控须为 Codex 或 ZCode')
  const peer=api?'deputy':agents.find(agent=>agent!==lead)
  const workers=data.workers===undefined?[peer]:data.workers
  if(!Array.isArray(workers)||!workers.length||workers.length>2||new Set(workers).size!==workers.length||
    !workers.every(w=>api?w==='deputy':agents.includes(w)))throw new DispatchError('请选择可用的执行端')
  const single=workers.length===1&&workers[0]===peer
  const strategy=data.strategy===undefined?(single?'pair':'team'):data.strategy
  if(!['pair','team'].includes(strategy)||api&&strategy!=='pair')throw new DispatchError('请选择可用的协作方式')
  if(strategy==='pair'&&!single)throw new DispatchError('一主一副只能指定另一端作为唯一副手')
  const defaultCap=strategy==='pair'?Math.max(3,Array.isArray(data.tasks)?Math.min(taskLimit,data.tasks.length):0):taskLimit
  const maxTasks=data.maxTasks===undefined?defaultCap:data.maxTasks
  if(!Number.isInteger(maxTasks)||maxTasks<1||maxTasks>taskLimit)throw new DispatchError('任务上限应为 1 至 '+taskLimit+' 项')
  const shareContext=strategy==='pair'?data.shareContext===true:true
  return {lead,workers:[...workers],strategy,maxTasks,shareContext}
}

export function withinBudget(job) {
  if(job.tasks.length>(job.maxTasks??taskLimit))throw new DispatchError('超过任务上限 '+job.maxTasks+' 项，请精简分工后再派发')
}

export const newMeter=()=>Object.fromEntries(['lead','deputy'].map(role=>[role,{calls:0,chars:0,input:0,output:0,cached:0,reported:0}]))

export function accountRequest(job,phase,prompt) {
  job.meter??=newMeter()
  const row=job.meter[phase==='work'?'deputy':'lead']
  row.calls++
  row.chars+=prompt.length
  return usage=>{
    if(!usage||!['input','output'].every(key=>Number.isSafeInteger(usage[key])&&usage[key]>=0))return
    row.reported++
    row.input+=usage.input
    row.output+=usage.output
    if(Number.isSafeInteger(usage.cached)&&usage.cached>=0)row.cached+=usage.cached
  }
}
