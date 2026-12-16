import {latency as before} from '/before.mjs'
import {latency as after} from '/after.mjs'

// Only these two inspected, source-controlled examples can execute. Data in
// user jobs, downloaded archives, and URL parameters never reach this module.
const load=async path=>{
  const response=await fetch(path)
  if(!response.ok)throw new Error('Cannot load example')
  return response.text()
}
const [oldText,newText,data]=await Promise.all(['/before.mjs','/after.mjs','/cases.json'].map(load))
const $=s=>document.querySelector(s)
const rows=JSON.parse(data)
const count=fn=>rows.filter(([input,want])=>fn(input)===want).length+' / '+rows.length+' 通过'
$('#initialCount').textContent=count(before)
$('#finalCount').textContent=count(after)

function showCode(parent,source,other){
  for(const [index,line] of source.trimEnd().split('\n').entries()){
    const node=document.createElement('span')
    node.textContent=line
    node.dataset.number=String(index+1)
    if(!other.split('\n').includes(line))node.className='change'
    $(parent).append(node)
  }
}

function display(index){
  const [input,expected]=rows[index]
  $('#expected').textContent=expected
  for(const [id,fn] of [['before',before],['after',after]]){
    const el=$('#'+id)
    const value=fn(input)
    el.querySelector('.fn').textContent='latency('+JSON.stringify(input)+')'
    el.querySelector('#'+id+'Result').textContent=value
    el.classList.toggle('incorrect',value!==expected)
    el.querySelector('i').textContent=value===expected?'符合预期':'失败'
  }
  for(const [i,button] of [...$('#probe').children].entries())button.setAttribute('aria-pressed',String(i===index))
  $('#explain').textContent=input===1.5?'首版只排除了负数，漏掉小数。修正版增加整数判断，让 1.5 在进入分级逻辑前返回 invalid':
    typeof input!=='number'?'带双引号的 "50" 是字符串。两版都拒绝非数字输入，不做隐式转换':
    input<0?'负数需要返回 invalid，两版都能正确拒绝':
    input<100?'非负整数小于 100 毫秒，两版都返回 fast':
    input<500?'从 100 到 499 毫秒属于中间档，两版都返回 steady':'从 500 毫秒开始，两版都返回 slow'
}
for(const [i,[input]] of rows.entries()){
  const button=document.createElement('button')
  button.type='button'
  button.textContent=JSON.stringify(input)
  button.addEventListener('click',()=>display(i))
  if(input===1.5)button.className='exception'
  $('#probe').append(button)
}
showCode('#firstCode',oldText,newText)
showCode('#finalCode',newText,oldText)
display(rows.findIndex(([input])=>input===1.5))
for(const [name,source] of [['before.mjs',oldText],['after.mjs',newText],['cases.json',data]]){
  const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))
  const hex=Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,'0')).join('')
  const code=document.createElement('code')
  code.textContent=name+'   '+hex
  $('#hashes').append(code)
}
