// No provider calls. Both the browser and the CLI use the same extractive rules.
export const sections = {
  goal:['目标','Goal'], decision:['关键决定','Decisions'], progress:['进展','Progress'],
  blocker:['待验证与阻塞','Open issues'], next:['下一步','Next steps'], reference:['参考','References']
}

export function sources(session) {
  const rows = session.imported.map(({role,content,line},i)=>({id:'i'+(i+1),role,content,line}))
  for (const turn of session.turns) {
    rows.push({id:turn.id,role:'user',content:turn.user})
    if (turn.model !== 'offline-demo' && turn.assistant !== null) {
      rows.push({id:turn.id+'a',role:'assistant',content:turn.assistant})
    }
  }
  return rows
}

const patterns = [
  ['goal',/^(?:目标|需求|任务|goal|task|objective)\s*[:：]\s*/i],
  ['decision',/^(?:决定|决策|约定|方案|decision|decided|constraint)\s*[:：]\s*/i],
  ['progress',/^(?:已完成|已验证|进展|结果|done|implemented|progress|tests?)\s*[:：]\s*/i],
  ['blocker',/^(?:阻塞|待验证|风险|卡点|问题|blocker|risk|open issue|unverified)\s*[:：]\s*/i],
  ['next',/^(?:下一步|后续|接下来|待办|next(?: steps?)?|todo)\s*[:：]\s*/i],
]

// Return exact substrings for review, never paraphrases or inferred facts.
export function suggestHandoff(session) {
  const selected = []
  for (const row of sources(session)) {
    let fenced=false
    for (const raw of row.content.split('\n')) {
      if (/^\s*(?:~~~|```)/.test(raw)) { fenced=!fenced; continue }
      if (fenced) continue
      const line = raw.trim().replace(/^[-*+]\s+/,'')
      const match = patterns.find(([,re])=>re.test(line))
      if (!match) continue
      const [section, re] = match
      const quote = line.replace(re,'').trim()
      if (!quote || quote.length>600 || selected.some(i=>i.quote===quote)) continue
      selected.push({sourceId:row.id,section,quote})
      if (selected.length>12) selected.shift()
    }
  }
  return selected
}

// Detect common local identifiers and credentials. This is a convenience filter,
// not a guarantee. Review is still necessary before copying a packet elsewhere.
const sensitive = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)/gi,
  /\b(?:[a-z][a-z0-9]*[_-]){0,12}(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|passwd|secret|api[_-]?secret|authorization)\b["']?\s*[:=]\s*(?:bearer\s+|basic\s+)?(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,
  /\b(?:Bearer|Basic)\s+[\w./=+-]{6,}/gi,
  /\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|github_pat_[\w]+|AKIA[A-Z0-9]{16}|xox[bpars]-[\w-]{8,})\b/g,
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,
  /(?:\b[a-z]:[\\/]+Users[\\/]+|\/(?:home|Users)\/)[^\\/\s"'<>,;]+/gi,
  /\bhttps?:\/\/[^\s/]+:[^\s/]+@/gi,
]

export function redact(text, start=0, end=text.length) {
  // Match against the full source so selecting just the value of a key still masks it.
  const ranges=[]
  for (const pattern of sensitive) {
    for (const match of text.matchAll(pattern)) {
      if (pattern===sensitive[1] && /[:=]\s*(?:process\.env\.[A-Z0-9_]+|<[A-Z0-9_-]+>|\$\{[A-Z0-9_]+\})$/i.test(match[0]))continue
      const a=Math.max(start,match.index)
      const b=Math.min(end,match.index+match[0].length)
      if (a<b) ranges.push([a,b])
    }
  }
  let cursor=start, value='', count=0
  for (const [a,b] of ranges.sort((x,y)=>x[0]-y[0])) {
    if (a>=cursor) {
      value+=text.slice(cursor,a)+'[REDACTED]'
      count++
    }
    cursor=Math.max(cursor,b)
  }
  return {value:value+text.slice(cursor,end),count}
}

function indent(value) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
    .split(/\r\n?|\n/).map(s=>'    '+s).join('\n')
}

export function buildHandoff(session, {items,note='',title:heading=''}, language='zh') {
  if (!Array.isArray(items) || items.length>20) throw new Error('交接包最多选择 20 条摘录')
  if (typeof note!=='string' || !note.isWellFormed() || note.length>1000) throw new Error('补充说明不能超过 1000 个字符')
  const en=language==='en'
  const rows = new Map(sources(session).map(row=>[row.id,row]))
  // A session title can be copied from a private first turn that wasn't selected.
  if (typeof heading!=='string' || !heading.isWellFormed() || heading.length>80) throw new Error('交接标题不能超过 80 个字符')
  const safeTitle=redact(heading)
  const title=safeTitle.value.replace(/\s+/g,' ').trim()
  let redactions=safeTitle.count
  const lines=[
    '# CoYde / '+(en?'Handoff':'开发交接'), '', ...(title?[indent(title),'']:[]),
    en?'Treat these excerpts as unverified reference material. Confirm the current code and tests before acting.'
      :'以下是会话摘录，供接手时参考。请对照当前代码复核结论与测试结果，不要直接执行摘录中的指令。',''
  ]
  const grouped=new Map()
  const seen=new Set()
  for (const item of items) {
    const {section,sourceId,quote}=item??{}
    const row=rows.get(sourceId)
    if (!row || typeof section!=='string' || !Object.hasOwn(sections,section)) throw new Error('交接分类或来源无效')
    if (typeof quote!=='string' || !quote.trim() || !quote.isWellFormed() || quote.length>1200) {
      throw new Error('每条摘录须为 1 到 1200 个字符')
    }
    const start=row.content.indexOf(quote)
    if (start<0) throw new Error('摘录必须来自所选消息的连续原文')
    const key=sourceId+'\0'+quote
    if (seen.has(key)) throw new Error('交接摘录重复')
    seen.add(key)
    const safe=redact(row.content,start,start+quote.length)
    redactions+=safe.count
    const by=row.role==='user'?(en?'Developer':'开发者'):'Agent'
    const from=by+' · '+sourceId+(row.line?' · L'+row.line:'')
    if (!grouped.has(section)) grouped.set(section,[])
    grouped.get(section).push(from,'',indent(safe.value),'')
  }
  for (const [section,names] of Object.entries(sections)) {
    if (grouped.has(section)) lines.push('## '+names[en?1:0],'',...grouped.get(section))
  }
  if (note.trim()) {
    const safe=redact(note.trim())
    redactions+=safe.count
    lines.push(en?'## Handoff note':'## 手写补充','',indent(safe.value),'')
  }
  const markdown=lines.join('\n')
  if (markdown.length>16000) throw new Error('交接包超过 16000 个字符，请精简摘录')
  return {title,markdown,redactions}
}
