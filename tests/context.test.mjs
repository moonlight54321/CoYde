import test from 'node:test'
import assert from 'node:assert/strict'
import {buildRequest} from '../lib/context.mjs'

for (const entries of [[],[{id:'m1',text:'偏好'}]]) {
  for (const imported of [[],[{role:'user',content:'a "quote"\n一行'}]]) {
    test('reported budget reproduces full preview: entries='+entries.length+' imports='+imported.length,()=>{
      const mail={identity:'',requirements:'',entries,receipt:{memoryVersion:0}}
      const session={turns:[],imported}
      const full=buildRequest(mail,session,'ok')
      const exact=full.receipt.estimatedChars
      assert.deepEqual(buildRequest(mail,session,'ok',exact),full)
      if (imported.length) {
        assert.equal(buildRequest(mail,session,'ok',exact-1).receipt.omittedImports,1)
      } else {
        assert.throws(()=>buildRequest(mail,session,'ok',exact-1),/预算/)
      }
    })
  }
}
