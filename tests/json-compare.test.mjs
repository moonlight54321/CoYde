import test from 'node:test'
import assert from 'node:assert/strict'
import {jsonDigest} from '../lib/acceptance.mjs'
import {referenceDigest,compareJSON,feedbackFor,reorderRows} from '../lib/json-compare.mjs'

// This pair came from a single browser session against a loopback model.
// The model said "pass" even though it had inserted a row and moved -1.
const original='[[-1,"invalid"],[0,"fast"],[99,"fast"],[100,"steady"],[499,"steady"],[500,"slow"],[900,"slow"],[1.5,"invalid"],["50","invalid"]]'
const answer='[[0,"fast"],[1,"fast"],[99,"fast"],[100,"steady"],[499,"steady"],[500,"slow"],[900,"slow"],[-1,"invalid"],[1.5,"invalid"],["50","invalid"]]'
const compare=(expected,actual)=>compareJSON(expected,actual,jsonDigest(expected))

test('the real extra row flags the root count, original index and a type error',async()=>{
  const diff=await compare(original,answer)
  assert.equal(diff.rows[0].kind,'length')
  assert.equal(diff.rows[0].path,'$')
  assert.deepEqual([diff.rows[0].expected,diff.rows[0].actual],['9','10'])
  assert.equal(diff.rows[1].path,'$[0][0]')
  assert.deepEqual([diff.rows[1].expected,diff.rows[1].actual],['-1','0'])
  assert.ok(diff.rows.some(row=>row.kind==='type'&&row.path==='$[8][0]'))
  assert.ok(diff.rows.some(row=>row.kind==='extra'&&row.path==='$[9]'))
  assert.ok(diff.count>=6)
  assert.deepEqual(diff.order,[7,0,2,3,4,5,6,8,9])
  assert.equal(reorderRows(answer,diff.order),original)
  for(const locale of ['zh','en']){
    const text=feedbackFor(diff,locale)
    assert.ok(text.includes('9')&&text.includes('10')&&text.includes('$[0][0]'))
    assert.doesNotMatch(text,/invalid|fast|steady|slow|-1\b|1\.5/)
    assert.ok(text.length<=1000)
  }
})

test('a browser fingerprint is identical to the service and cannot silently switch baselines',async()=>{
  const a='{"后":[true,false,null,3e0],"n":"string"}',b='{ "n" : "string" , "后": [true,false,null,3.0] }'
  assert.equal(await referenceDigest(a),jsonDigest(b))
  assert.equal((await compare(a,b)).count,0)
  await assert.rejects(compareJSON('[0]','malformed',jsonDigest('[1]')),e=>e.code==='wrong-reference')
  await assert.rejects(compare(a,'malformed'),e=>e.code==='invalid-delivery')
  for(const bad of ['{"k":0,"\\u006b":1}','1e400','9007199254740992','"\\uD800"','['.repeat(67)+'0'+']'.repeat(67),' '.repeat(64001)+'1']){
    await assert.rejects(referenceDigest(bad))
    assert.throws(()=>jsonDigest(bad))
  }
})

test('a difference distinguishes null, missing keys and string values from numbers',async()=>{
  const diff=await compare('{"__proto__":null,"n":123,"p":null}','{"n":"123","q":false,"p":[]}')
  assert.deepEqual(diff.rows.map(r=>[r.path,r.kind]),[
    ['$["__proto__"]','missing'],['$["n"]','type'],['$["p"]','type'],['$["q"]','extra']
  ])
  assert.equal(diff.rows[0].expected,'null')
  assert.equal(diff.rows[1].actual,'"123"')
  assert.equal(diff.rows[2].beforeType,'null')
  assert.equal(diff.rows[2].afterType,'array')
  assert.equal(diff.rows[3].beforeType,'absent')
})

test('no literal, object name or markup from either side appears in a drafted request',async()=>{
  const diff=await compare('{"secret-label":{"key":"reference-needle"},"x":["abc"]}',
    '{"secret-label":{"key":"actual-needle"},"x":[true],"html":"<script>"}')
  assert.ok(diff.rows.some(r=>r.path.includes('secret-label')))
  for(const lang of ['zh','en']){
    const note=feedbackFor(diff,lang)
    assert.doesNotMatch(note,/secret-label|key|reference-needle|actual-needle|abc|script|html|\["x"\]/)
    assert.ok(note.length>15&&note.length<=1000)
  }
})

test('the preview is bounded for large files without discarding the total or splitting a surrogate',async()=>{
  const left=JSON.stringify(Array(5000).fill(0)),right=JSON.stringify(Array(5000).fill(1))
  const diff=await compare(left,right)
  assert.equal(diff.count,5000)
  assert.equal(diff.rows.length,12)
  const before=JSON.stringify({['😀'.repeat(1100)]:'🌕'.repeat(1300)})
  const after=JSON.stringify({['😀'.repeat(1100)]:'🌖'.repeat(1300)})
  const large=await compare(before,after)
  for(const field of ['path','expected','actual']){
    assert.ok(large.rows[0][field].length<=260)
    assert.ok(large.rows[0][field].isWellFormed())
  }
})

test('a proposed order consumes each row at most once and preserves original JSON spelling',async()=>{
  const delivery=String.raw`[ {"id":2,"x":"[\"]},"}, 1.0, 1, [null,3e+1], "junk" ]`
  const expected='[1,[null,30],1,{"x":"[\\\"]},","id":2}]'
  const {order}=await compare(expected,delivery)
  assert.deepEqual(order,[1,3,2,0])
  const fixed=reorderRows(delivery,order)
  assert.equal(jsonDigest(fixed),jsonDigest(expected))
  assert.equal(fixed,String.raw`[1.0,[null,3e+1],1,{"id":2,"x":"[\"]},"}]`)
  for(const [a,b] of [['[1,1]','[1,2]'],['[]','[2]'],['[1]','["1"]'],['{"a":1}','{"a":2}'],['[1]','[1]']]){
    assert.equal((await compare(a,b)).order,undefined)
  }
  for(const invalid of [[-1],[4],[1,1],[null],[],[true],['0'],[1.2],undefined]){
    assert.throws(()=>reorderRows('[0,1,2]',invalid))
  }
})

test('numbers that would silently collapse into a different decimal must not pass a check',async()=>{
  for(const value of ['1e-999','0.100000000000000001','499.999999999999999999']){
    await assert.rejects(referenceDigest('['+value+']'))
    assert.throws(()=>jsonDigest('['+value+']'))
  }
  for(const [a,b] of [['0.1','1e-1'],['3.0000','30e-1'],['-0','0'],['"1e-999"','"1e-999"']]){
    assert.equal(jsonDigest(a),jsonDigest(b))
  }
})
