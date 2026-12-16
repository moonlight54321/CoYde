import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { storage } from './storage.mjs'
import { parseConversation } from './import.mjs'
import { proposeMemory, reviewMemory, rollbackMemory } from './memory.mjs'
import { readMailbox, buildRequest } from './context.mjs'
import { createDemoModel } from './models.mjs'
import { reflectionRequest, parseSuggestion } from './reflect.mjs'
import { buildHandoff } from './handoff.mjs'

export { buildHandoff, suggestHandoff } from './handoff.mjs'
export { createBridge } from './bridge.mjs'
export { gateway } from './gateway.mjs'
export { createNativeRunner, discoverAgents } from './native-agents.mjs'

export { initialize } from './storage.mjs'
export { parseConversation } from './import.mjs'
export { createDemoModel, createModel } from './models.mjs'
export { renderMemory } from './memory.mjs'

// A model can only return text. It cannot approve suggestions, write files, or send actions.
export function openWorkspace(directory, {model = createDemoModel(), budget = 48000} = {}) {
  const root = resolve(directory)
  const store = storage(root)
  const mailbox = () => readMailbox(root,store.memory())
  const create = (title,imported=[], firstTurn) => {
    if (typeof title !== 'string' || !title.trim() || title.length>80) throw new Error('标题须为 1 至 80 个字符')
    const {digest, memoryVersion} = (firstTurn || mailbox()).receipt
    const receipt = {digest, memoryVersion}
    const session = {id:randomUUID(), title:title.trim(), createdAt:new Date().toISOString(), imported, receipt}
    store.insert(session, firstTurn)
    return {...session,turns:firstTurn?[firstTurn]:[]}
  }

  // A first message on the home screen has no persistent session until the reply succeeds.
  const conversation = id => id === null ? {turns:[], imported:[]} : store.session(id)
  const preview = (id,prompt) => buildRequest(mailbox(),conversation(id),prompt,budget)
  function previewReflection(id, source) {
    const memory = store.memory()
    const request = reflectionRequest(store.session(id),memory,source)
    if (request.messages.reduce((n,m)=>n+m.content.length+16,0)>budget) throw new Error('提炼内容超出预算')
    return {...request, memoryVersion:memory.version}
  }

  function persist(id,session,prompt,receipt,modelId,answer) {
    const seq = session.turns.length+1
    const turn = {id:'t'+seq,createdAt:new Date().toISOString(),model:modelId,user:prompt,assistant:answer,receipt}
    if (id === null) {
      const title = Array.from(prompt.trim().split(/\r?\n/)[0]).slice(0,30).join('')
      return {sessionId:create(title,[],turn).id, turn}
    }
    store.append(id,seq,turn)
    return {sessionId:id,turn}
  }

  async function ask(id,prompt,{signal,model:engine=model,beforeSend}={}) {
    const session = conversation(id)
    const request = buildRequest(mailbox(),session,prompt,budget)
    signal?.throwIfAborted()
    beforeSend?.(request)
    const answer = await engine.complete(request.messages,{signal})
    signal?.throwIfAborted()
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 65536) throw new Error('模型没有返回有效的文本')
    const result=persist(id,session,prompt,request.receipt,engine.id,answer)
    return id===null?result:result.turn
  }

  function draft(id,text,{sourceTurnId,targetId,reason}={}) {
    const {turns,imported} = store.session(id)
    const source = sourceTurnId ?? turns.at(-1)?.id ?? (imported.length ? 'i'+imported.length : null)
    if (!turns.some(t=>t.id===source) && !imported.some((_,i)=>'i'+(i+1)===source)) {
      throw new Error('记忆须关联本会话中的一轮对话或导入消息')
    }
    const state = store.change(m=>proposeMemory(m,{
      sourceSessionId:id, sourceTurnId:source, text,targetId,reason
    }))
    return state.proposals.at(-1)
  }

  return {
    root, mailbox,
    newSession(title='新会话') { return create(title) },
    importSession(input, format='json') {
      const {title,messages} = parseConversation(input, format)
      return create(title,messages)
    },
    list:store.list, session:store.session,
    handoff(id) {
      store.session(id)
      return store.handoff(id)
    },
    saveHandoff(id,{revision,items,note='',title=''}) {
      buildHandoff(store.session(id),{items,note,title})
      const clean = items.map(({sourceId,section,quote})=>({sourceId,section,quote}))
      return store.saveHandoff(id,revision,{items:clean,note,title})
    },
    resumeHandoff(id,revision,language) {
      const session=store.session(id)
      const draft=store.handoff(id)
      if (draft.revision!==revision) throw new Error('交接包已更新，请重新预览')
      if (!draft.items.length && !draft.note.trim()) throw new Error('请先选择要交接的消息或填写补充说明')
      const {markdown,title}=buildHandoff(session,draft,language)
      const prefix=language==='en'?'Continue · ':'接续 · '
      return create(prefix+Array.from(title || 'CoYde').slice(0,34).join(''),[{role:'user',content:markdown}])
    },
    preview, ask,
    record(id,prompt) {
      const session=conversation(id)
      const {receipt}=buildRequest(mailbox(),session,prompt,budget)
      return persist(id,session,prompt,receipt,'local-note',null)
    },
    memory:store.memory, propose:draft,
    previewReflection,
    async reflect(id,source,{signal,model:engine=model,beforeSend}={}) {
      const request = previewReflection(id,source)
      const {messages,sourceTurnId,memoryVersion} = request
      signal?.throwIfAborted()
      beforeSend?.(request)
      const suggestion = parseSuggestion(await engine.complete(messages,{signal}))
      signal?.throwIfAborted()
      if (!suggestion) return null
      const state = store.change(m=>{
        if (m.version!==memoryVersion) throw new Error('提炼期间记忆已更新，请重新提炼')
        return proposeMemory(m,{...suggestion,sourceSessionId:id,sourceTurnId,reason:'由模型提炼，待你核对原话'})
      })
      return state.proposals.at(-1)
    },
    review(proposalId,decision) { return store.change(m=>reviewMemory(m,proposalId,decision)) },
    rollback(version) { return store.change(m=>rollbackMemory(m,version)) },
    close:store.close
  }
}
