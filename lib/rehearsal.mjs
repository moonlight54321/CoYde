import {setTimeout as pause} from 'node:timers/promises'

// This deterministic walkthrough exercises the scheduler. No model or shell runs.
export const example = {
  mode:'demo',title:'命令面板 · 快捷搜索',brief:'为命令面板加上 Ctrl+K 或 ⌘K 快捷搜索，输入法选词期间不得触发命令。交付纯函数和回归测试。',
  context:'合成演练项目。使用原生 JavaScript 和 Node 自带测试工具。',lead:'codex',workers:['zcode'],strategy:'pair',maxTasks:3,checkPlan:false
}

const tasks=[
  {id:'search',owner:'zcode',title:'命令搜索',task:'实现按标题过滤命令列表的纯函数 search(items, query)，写入 search.mjs。',criterion:'忽略大小写并保留原始顺序。',after:[]},
  {id:'keys',owner:'zcode',title:'键盘与输入法',task:'在 keys.mjs 实现 shouldOpen(event)，处理 Ctrl、⌘ 和输入法状态。',criterion:'组合输入时不应触发，常规快捷键应触发。',after:[]},
  {id:'verify',owner:'zcode',title:'回归测试',task:'根据两个模块的导出编写 test.mjs。',criterion:'覆盖排序、快捷键和中文输入法。',after:['search','keys']}
]

const artifacts={
  search:{
    summary:'search.mjs 负责筛选命令，按原始顺序返回匹配项。',
    path:'search.mjs',content:"export function search(items, query) {\n  const needle = query.trim().toLowerCase()\n  return items.filter(item => item.title.toLowerCase().includes(needle))\n}\n"
  },
  keys:{
    summary:'keys.mjs 支持 Ctrl / ⌘ + K，组合输入和长按不触发。',
    path:'keys.mjs',content:"export function shouldOpen(e) {\n  return !e.isComposing && !e.repeat && !e.altKey && !e.shiftKey &&\n    Boolean(e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'\n}\n"
  },
  verify:{
    summary:'test.mjs 覆盖大小写、顺序、两种快捷键和输入法状态。',
    path:'test.mjs',content:[
      "import test from 'node:test'","import assert from 'node:assert/strict'",
      "import {search} from './search.mjs'","import {shouldOpen} from './keys.mjs'","",
      "test('preserves order', () => {",
      "  const rows = [{title:'Open'}, {title:'Close'}, {title:'Reopen'}]",
      "  assert.deepEqual(search(rows,' OPEN '), [rows[0],rows[2]])",
      "})",
      "test('keyboard shortcuts', () => {",
      "  assert.equal(shouldOpen({ctrlKey:true,key:'k'}), true)",
      "  assert.equal(shouldOpen({metaKey:true,key:'K'}), true)",
      "  assert.equal(shouldOpen({key:'K'}), false)",
      "})",
      "test('never interrupt composition', () => {",
      "  assert.equal(shouldOpen({ctrlKey:true,key:'k',isComposing:true}), false)",
      "})",""
    ].join('\n')
  }
}

export function sampleReply(phase,id) {
  if (phase==='plan') return {tasks}
  if (phase==='review') return {verdict:'pass',summary:'三个示例文件接口一致。合并到空目录后可用 node --test test.mjs 复验。',issues:['示例演练不执行交付代码。']}
  const {path,content,summary}=artifacts[id]
  return {summary,files:[{path,content}],checks:['待运行 node --test test.mjs'],risks:[]}
}

export async function rehearse({phase,task,signal}) {
  await pause(phase==='work'?680:460,undefined,{signal})
  return JSON.stringify(sampleReply(phase,task?.id))
}
