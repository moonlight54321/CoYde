const encoder = new TextEncoder()

const textParts = new Set(['text', 'input_text', 'output_text'])
const setup = /^(?:# AGENTS\.md instructions\b|<(?:environment_context|environment_details|app[-_]context|user_instructions|turn_aborted|subagent_notification|INSTRUCTIONS|permissions|system-reminder|collaboration_mode|send_user_message_question_reply|local_command_stdout|developer_message)\b)/i

function json(source, line) {
  try {
    return JSON.parse(source)
  } catch {
    // Native parser errors can contain excerpts of the source file.
    throw new Error(line ? 'JSONL 第 ' + line + ' 行格式有误' : '会话 JSON 格式有误')
  }
}

function visibleText(message) {
  const { content, role } = message
  const blocks = Array.isArray(content) ? content : [content]
  const lines = []
  for (const block of blocks) {
    if (typeof block !== 'string' && !textParts.has(block?.type)) continue
    let text = typeof block === 'string' ? block : block.text
    if (typeof text !== 'string') continue
    if (role === 'user') {
      const start = text.trimStart()
      if (setup.test(start)) continue
      if (/^# (?:Files mentioned by the user|Context from my IDE setup):/i.test(start)) {
        const marker = /^## My request(?: for Codex)?:[ \t]*\r?\n?/im.exec(start)
        if (!marker) continue
        text = start.slice(marker.index + marker[0].length)
          .replace(/<image\b[^>]*?(?:\/>|>\s*<\/image>)/gi, '').trim()
      }
    }
    lines.push(text)
  }
  return lines.join('\n')
}

function extract(row, seen) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('会话消息结构有误')
  // Use response_item as the sole source for Codex, never its event_msg mirrors.
  let message = row
  if (row.type === 'response_item') {
    message = row.payload
    if (message?.type !== 'message') return
  } else if (row.type && row.type !== 'message') return
  if (message.role !== 'user' && message.role !== 'assistant') return
  if (message.recipient && message.recipient !== 'all') return
  const id = typeof message.id === 'string' && message.id.length <= 256 ? message.id : ''
  if (id && seen.has(id)) return
  const content = visibleText(message)
  if (!content.trim() || content.includes('\0')) return
  if (id) seen.add(id)
  const line=message.line
  return Number.isSafeInteger(line) && line>0 ? {role:message.role,content,line} : {role:message.role,content}
}

// All returned messages are imported history, never system instructions.
export function parseConversation(input, format = 'json') {
  if (typeof input !== 'string') throw new Error('需要文本形式的会话文件')
  if (encoder.encode(input).byteLength > 2 * 1024 * 1024) throw new Error('会话文件不能超过 2 MiB')
  const source = input.replace(/^\uFEFF/, '')
  const messages = []
  const seen = new Set()
  let title = '导入的会话'

  function append(role, content, line) {
    if (content.length > 16_000) throw new Error('每条消息不能超过 16000 个字符')
    if (!content.trim()) return
    if (messages.length >= 500) throw new Error('每次最多导入 500 条消息')
    messages.push(line ? {role,content,line} : {role,content})
  }

  function read(row) {
    const message = extract(row,seen)
    if (message) append(message.role,message.content,message.line)
  }

  if (format === 'json') {
    const data = json(source)
    const rows = Array.isArray(data) ? data : data?.messages
    if (!Array.isArray(rows)) throw new Error('会话 JSON 需要消息数组或 messages 字段')
    if (typeof data.title === 'string') title = data.title.trim().replace(/\s+/g, ' ') || title
    if (title.length > 80) throw new Error('会话标题不能超过 80 个字符')
    for (const row of rows) read(row)
  } else if (format === 'jsonl') {
    for (const [i, line] of source.split('\n').entries()) {
      if (line.trim()) read(json(line, i + 1))
    }
  } else if (format === 'md' || format === 'txt') {
    append('user', source)
  } else {
    throw new Error('仅支持 json、jsonl、md 和 txt 格式')
  }
  if (!messages.length) throw new Error('没有可导入的对话文本')
  return { title, messages }
}

// This scanner runs inside the browser worker as well as in the offline tests.
// Keep only a bounded window of visible text. Never send the raw file to HTTP.
export async function scanLog(file, {query='',limit=5000,onProgress=()=>{}}={}) {
  const block = 256 * 1024
  const maxLine = 2 * 1024 * 1024
  const maxText = 4 * 1024 * 1024
  const needle = query.trim().toLowerCase()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  const seen = new Set()
  const out = {messages:[],lines:0,invalid:0,oversized:0,visible:0,omitted:0}
  const messages = out.messages
  if (!Number.isSafeInteger(limit) || limit < 1 || limit>5000) throw new Error('预览条数须在 1 到 5000 之间')
  const scratch = new Uint8Array(maxLine)
  let size = 0, units = 0
  function line() {
    out.lines++
    const length = size
    size = 0
    if (length>maxLine) { out.oversized++; return }
    let item
    try {
      const text = decoder.decode(scratch.subarray(0,length))
      if (!text.trim()) return
      // Bound the duplicate index even on a log composed entirely of tiny rows.
      if (seen.size >= 50_000) seen.delete(seen.values().next().value)
      item = extract(JSON.parse(text),seen)
    } catch { out.invalid++; return }
    if (!item) return
    if (item.content.length>16000) { out.oversized++; return }
    out.visible++
    if (needle && !item.content.toLowerCase().includes(needle)) return
    // Avoid holding an entire decoded JSON line through a sliced string.
    const content = decoder.decode(encoder.encode(item.content))
    messages.push({role:item.role,content,line:out.lines})
    units += content.length
    while (messages.length>limit || units>maxText) {
      units -= messages.shift().content.length
      out.omitted++
    }
  }
  for (let offset=0;offset<file.size;offset+=block) {
    const bytes = new Uint8Array(await file.slice(offset,offset+block).arrayBuffer())
    let begin=0
    while (begin<bytes.length) {
      const next=bytes.indexOf(10,begin)
      const end=next===-1?bytes.length:next
      if (size+end-begin<=maxLine) scratch.set(bytes.subarray(begin,end),size)
      size+=end-begin
      if (next!==-1) line()
      begin=end+1
    }
    onProgress(offset+bytes.length)
  }
  if (size) line()
  return out
}
