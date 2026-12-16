import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBridge} from '../lib/index.mjs'

const root=mkdtempSync(join(tmpdir(),'coyde-demo-'))
const bridge=createBridge(root)
try {
  const job=bridge.create({mode:'demo'})
  console.log('CoYde · Codex × ZCode 本地脚本演练，不调用模型')
  console.log(job.title+'\n'+job.brief+'\n')
  bridge.start({id:job.id,revision:job.revision})
  await bridge.idle()
  const result=bridge.get(job.id)
  const names={codex:'Codex',zcode:'ZCode'}
  for (const item of result.tasks) {
    console.log(names[item.owner]+' · '+item.title+' → '+item.output.files.map(f=>f.path).join(', '))
  }
  console.log('\n'+names[result.lead]+' · '+result.status+' · '+result.review.summary)
  console.log('双击 CoYde.cmd 或运行 npm run ui 可在调度台查看完整演练')
} finally {
  await bridge.close()
  rmSync(root,{recursive:true,force:true})
}
