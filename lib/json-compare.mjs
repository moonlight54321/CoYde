// Shared by Node and the local browser. No request, storage or platform-specific imports.
// Keep the same canonical representation for the initial check and the local preview.
function decimal(text){
  const [mantissa,exponent]=text.toLowerCase().split('e')
  const [whole,fraction='']=mantissa.replace(/^-/,'').split('.')
  const digits=(whole+fraction).replace(/^0+/,'')
  if(!digits)return '0'
  const significant=digits.replace(/0+$/,'')
  return (text.startsWith('-')?'-':'')+significant+'e'+(Number(exponent||0)-fraction.length+digits.length-significant.length)
}
export function parseReference(content){
  if(typeof content!=='string'||!content.isWellFormed()||content.length>64000)throw new Error('JSON 对照文件须为 64,000 字符以内的文本')
  let root
  try{root=JSON.parse(content)}catch{throw new Error('JSON 语法无效')}
  let keys=0,items
  function canonical(value,level=0){
    if(level>64)throw new Error('JSON 层级超过上限')
    if(typeof value==='number'&&(!Number.isFinite(value)||Number.isInteger(value)&&!Number.isSafeInteger(value))){
      throw new Error('JSON 包含越界数值，请用字符串表示大整数')
    }
    if(typeof value==='string'&&!value.isWellFormed())throw new Error('JSON 包含无效字符')
    if(Array.isArray(value)){
      const rows=value.map(child=>canonical(child,level+1))
      if(level===0)items=rows
      return '['+rows.join(',')+']'
    }
    if(!value||typeof value!=='object')return JSON.stringify(value)
    const names=Object.keys(value).sort()
    keys+=names.length
    return '{'+names.map(name=>canonical(name,level+1)+':'+canonical(value[name],level+1)).join(',')+'}'
  }
  const text=canonical(root)
  // JSON.parse keeps only the last occurrence of each object member. Count
  // original member tokens to catch duplicate keys, including escaped names.
  let tokens=0
  for(const token of content.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)){
    if(token[1])tokens++
    // Reject silent rounding, including non-zero values that underflow to 0.
    if(token[0][0]!=='"'&&/[.eE]/.test(token[0])&&decimal(token[0])!==decimal(String(Number(token[0]))))
      throw new Error('JSON 数值精度会丢失，请将高精度数值写成字符串')
  }
  if(tokens!==keys)throw new Error('JSON 存在重复的对象字段')
  return {text,value:root,items}
}

async function fingerprint(text){
  const bytes=new TextEncoder().encode(text)
  const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}
export async function referenceDigest(content){
  return fingerprint(parseReference(content).text)
}

const absent=Symbol('missing')
const type=v=>v===absent?'absent':v===null?'null':Array.isArray(v)?'array':typeof v
const short=value=>value.length<=128?value:Array.from(value).slice(0,125).join('')+'…'
function preview(value){
  if(value===absent)return '—'
  if(Array.isArray(value))return '[…] × '+value.length
  if(value!==null&&typeof value==='object')return '{…} × '+Object.keys(value).length
  return short(JSON.stringify(value))
}

// Only compare to the exact fingerprint saved with this project. A user
// selecting the wrong local file must never see a misleading list of errors.
export async function compareJSON(reference,delivery,digest){
  const original=parseReference(reference)
  if(await fingerprint(original.text)!==digest){
    throw Object.assign(new Error('所选文件和工程对照摘要不一致，请选择最初的 JSON 文件'),{code:'wrong-reference'})
  }
  let actual
  try{actual=parseReference(delivery)}
  catch(e){throw Object.assign(new Error(e.message),{code:'invalid-delivery'})}
  const rows=[]
  let count=0
  function note(path,kind,a,b){
    count++
    if(rows.length<12)rows.push({
      path,kind,expected:preview(a),actual:preview(b),beforeType:type(a),afterType:type(b)
    })
  }
  function walk(a,b,path){
    if(a===b)return
    const kind=type(a)
    if(a===absent||b===absent){note(path,a===absent?'extra':'missing',a,b);return}
    if(kind!==type(b)){note(path,'type',a,b);return}
    if(kind==='array'){
      if(a.length!==b.length)note(path,'length',a.length,b.length)
      for(let i=0;i<Math.max(a.length,b.length);i++){
        walk(i<a.length?a[i]:absent,i<b.length?b[i]:absent,short(path+'['+i+']'))
      }
    }else if(kind==='object'){
      const names=new Set([...Object.keys(a),...Object.keys(b)])
      for(const key of [...names].sort()){
        walk(Object.hasOwn(a,key)?a[key]:absent,Object.hasOwn(b,key)?b[key]:absent,short(path+'['+JSON.stringify(key)+']'))
      }
    }else note(path,'value',a,b)
  }
  walk(original.value,actual.value,'$')
  const order=count?existingRows(original.items,actual.items):undefined
  return {count,rows,order,total:actual.items?.length}
}

// Each occurrence may only be used once. No target values are copied into
// the proposed edit. Duplicate objects with different key order compare equal.
function existingRows(target,source){
  if(!target?.length||!source||source.length<target.length)return
  const slots=new Map()
  for(let i=source.length-1;i>=0;i--){
    if(!slots.has(source[i]))slots.set(source[i],[])
    slots.get(source[i]).push(i)
  }
  const order=[]
  for(const item of target){
    const index=slots.get(item)?.pop()
    if(index===undefined)return
    order.push(index)
  }
  return order
}

export function canReorder(job){
  const report=job.comparison
  if(report?.outcome!=='fail'||!report.actual||job.status!=='changes'||job.authority!=='model'||
    job.mode==='demo'||job.autoRework&&!job.autoReworkUsed)return false
  const task=job.tasks.find(item=>item.id===report.taskId)
  return task?.output?.files.length===1&&task.output.files[0].path===report.path&&
    job.tasks.every(item=>item.status==='done'&&!item.after.includes(task.id))
}

// Extract whole original JSON tokens, preserving numeric spelling and strings.
// Parsing and checking the original first lets us split only at top-level commas.
export function reorderRows(content,order){
  const {items}=parseReference(content)
  if(!items||!Array.isArray(order)||!order.length||order.length>items.length||
    new Set(order).size!==order.length||order.some(i=>!Number.isInteger(i)||i<0||i>=items.length))
    throw new Error('请使用交付中未重复的有效下标')
  const body=content.trim().slice(1,-1)
  let quoted=false,level=0,start=0
  const rows=[]
  for(let i=0;i<body.length;i++){
    const c=body[i]
    if(quoted){
      if(c==='\\')i++
      else if(c==='"')quoted=false
    }else if(c==='"')quoted=true
    else if(c==='['||c==='{')level++
    else if(c===']'||c==='}')level--
    else if(c===','&&level===0){rows.push(body.slice(start,i).trim());start=i+1}
  }
  rows.push(body.slice(start).trim())
  if(rows.length!==items.length)throw new Error('无法分离交付中的数组项')
  return '['+order.map(i=>rows[i]).join(',')+']'
}

// The review draft is deliberately structural. Object names and both sets of
// literal values stay on the device. Only numeric array positions can be copied.
export function feedbackFor(diff,locale='zh'){
  const en=locale==='en'
  if(!diff.count)return ''
  const first=diff.rows[0]
  const length=first?.path==='$'&&first.kind==='length'&&
    /^\d+$/.test(first.expected)&&/^\d+$/.test(first.actual)
  const places=diff.rows.filter(row=>/^\$(?:\[\d+\])+$/.test(row.path))
    .map(row=>row.path).slice(0,5).join(', ')
  const zh=['本地 JSON 对照未通过。',length?'应有 '+first.expected+' 项，实收 '+first.actual+' 项。':'',
    places?'优先检查 '+places+'（下标从 0 开始）。':'',
    '请按原任务核对值、类型、字段和数组顺序，不要增删或重排输入。']
  const english=['The local JSON check failed. ',length?'Expected '+first.expected+' items, received '+first.actual+'. ':'',
    places?'Check '+places+' first (zero-based). ':'',
    'Check the original values, types, fields and array order. Preserve the input sequence exactly.']
  return (en?english:zh).join('')
}
