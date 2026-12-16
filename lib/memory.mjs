// Persist the entire value together. A suggestion alone never changes the active entries.
export function createMemory() {
  return { version: 0, entries: [], proposals: [], history: [] }
}

function field(value, label, limit, multiline = false) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空`)
  const text = value.replace(/\r\n?/g, '\n').trim()
  if ([...text].length > limit) throw new Error(`${label}不能超过 ${limit} 个字符`)
  if (/\p{Cc}/u.test(multiline ? text.replace(/[\n\t]/g, '') : text)) {
    throw new Error(`${label}包含无效控制字符`)
  }
  return text
}

// Preserve original spelling and formatting for display and case-sensitive identifiers.
const comparable = text => text.normalize('NFKC').replace(/\s+/gu, ' ')

function expired(memory, proposal) {
  // Other edits can still be reviewed together. A rollback starts a fresh baseline.
  return memory.history.slice(proposal.baseVersion).some(change =>
    change.action === 'rollback' || change.entryId === proposal.targetId
  )
}

function checkChange(memory, proposal) {
  if (proposal.targetId && !memory.entries.some(e => e.id === proposal.targetId)) {
    throw new Error('要修改的记忆不存在')
  }
  const key = comparable(proposal.text)
  if (memory.entries.some(e => comparable(e.text) === key)) {
    throw new Error('与已确认的记忆重复')
  }
}

export function proposeMemory(memory, input) {
  const proposal = {
    id: `p${memory.proposals.length + 1}`,
    text: field(input?.text, '记忆内容', 2000, true),
    sourceSessionId: field(input.sourceSessionId, '来源会话 ID', 256),
    sourceTurnId: field(input.sourceTurnId, '来源消息 ID', 256),
    baseVersion: memory.version,
    status: 'pending'
  }
  if (input.targetId != null) proposal.targetId = field(input.targetId, '目标记忆 ID', 256)
  if (input.reason != null) proposal.reason = field(input.reason, '建议理由', 500, true)
  checkChange(memory, proposal)
  const key = comparable(proposal.text)
  if (memory.proposals.some(p =>
    p.status === 'pending' && comparable(p.text) === key && !expired(memory, p)
  )) throw new Error('与待审核的记忆建议重复')
  return { ...memory, proposals: [...memory.proposals, proposal] }
}

function entryFrom(proposal, id) {
  const { text, sourceSessionId, sourceTurnId } = proposal
  return { id, text, sourceSessionId, sourceTurnId }
}

export function reviewMemory(memory, proposalId, decision) {
  if (decision !== 'accept' && decision !== 'reject') throw new Error('请选择接受或驳回')
  const proposal = memory.proposals.find(p => p.id === proposalId)
  if (!proposal) throw new Error('找不到记忆建议')
  if (proposal.status !== 'pending') throw new Error('该建议已经审核过了')
  const status = decision === 'accept' ? 'accepted' : 'rejected'
  const proposals = memory.proposals.map(p => p === proposal ? { ...p, status } : p)
  if (decision === 'reject') return { ...memory, proposals }

  if (expired(memory, proposal)) throw new Error('建议已过期，请根据当前记忆重新提交')
  checkChange(memory, proposal)
  const version = memory.version + 1
  const entryId = proposal.targetId ?? `m${version}`
  const entry = entryFrom(proposal, entryId)
  const entries = proposal.targetId
    ? memory.entries.map(e => e.id === entryId ? entry : e)
    : [...memory.entries, entry]
  const change = { version, action: 'accept', proposalId, entryId }
  return { ...memory, version, entries, proposals, history: [...memory.history, change] }
}

export function rollbackMemory(memory, version) {
  if (!Number.isSafeInteger(version) || version < 0 || version >= memory.version) {
    throw new Error('回滚目标必须是已存在的更早版本')
  }

  // Follow rollback links instead of duplicating every snapshot. Retained proposals
  // also let the creator restore the branch they just left, including provenance.
  const edits = []
  let cursor = version
  while (cursor > 0) {
    const change = memory.history[cursor - 1]
    if (change?.version !== cursor) throw new Error('记忆历史版本不连续')
    if (change.action === 'accept') {
      edits.push(change)
      cursor--
    } else if (change.action === 'rollback' && Number.isSafeInteger(change.targetVersion)
      && change.targetVersion >= 0 && change.targetVersion < cursor) {
      cursor = change.targetVersion
    } else {
      throw new Error('记忆历史中的变更无效')
    }
  }
  const byId = new Map(memory.proposals.map(p => [p.id, p]))
  const restored = new Map()
  for (const { entryId, proposalId } of edits.reverse()) {
    const proposal = byId.get(proposalId)
    if (proposal?.status !== 'accepted') throw new Error('记忆历史缺少已确认的建议')
    restored.set(entryId, entryFrom(proposal, entryId))
  }
  const change = { version: memory.version + 1, action: 'rollback', targetVersion: version }
  return {
    ...memory, version: change.version,
    entries: [...restored.values()], history: [...memory.history, change]
  }
}

export function renderMemory(memory) {
  return memory.entries.map(entry => '- ' + entry.text.replaceAll('\n', '\n  ')).join('\n')
}
