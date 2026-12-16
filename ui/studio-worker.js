import {parseConversation,scanLog} from '/import.mjs'

// Keep entire files in the worker. The page receives only eligible text and counters.
self.onmessage=async ({data:{file,query}})=>{
  let previous=-1
  try {
    const format=file.name.split('.').pop().toLowerCase()
    if (format==='jsonl') {
      const result=await scanLog(file,{query,onProgress:bytes=>{
        const percent=Math.floor(100*bytes/file.size)
        if(percent!==previous) {
          previous=percent
          self.postMessage({percent})
        }
      }})
      self.postMessage({result})
      return
    }
    if(file.size>2*1024*1024)throw new Error('JSON / MD / TXT ≤ 2 MiB')
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    const {messages}=parseConversation(text,format)
    self.postMessage({result:{messages,invalid:0,oversized:0,visible:messages.length,omitted:0}})
  }catch(err){
    self.postMessage({error:err.message})
  }
}
