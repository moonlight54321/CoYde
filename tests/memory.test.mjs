import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createMemory, proposeMemory, reviewMemory, rollbackMemory, renderMemory
} from '../lib/memory.mjs'

const source = { sourceSessionId: 'session-a', sourceTurnId: 'turn-1' }
const suggest = (memory, text, extra = {}) => proposeMemory(memory, { ...source, text, ...extra })
const acceptLast = memory => reviewMemory(memory, memory.proposals.at(-1).id, 'accept')

test('only explicitly accepted text is included in the next session', () => {
  let state = createMemory()
  assert.deepEqual(state, { version: 0, entries: [], proposals: [], history: [] })
  assert.equal(renderMemory(state), '')
  state = suggest(state, '  竖屏视频\r\n字幕居中  ', { reason: '创作者要求', status: 'accepted', id: 'fake' })
  state = suggest(state, '丢弃的建议')
  assert.equal(state.proposals[0].status, 'pending')
  assert.notEqual(state.proposals[0].id, 'fake')
  assert.equal(renderMemory(state), '')
  state = reviewMemory(state, state.proposals[1].id, 'reject')
  assert.equal(state.version, 0)
  assert.equal(state.history.length, 0)
  assert.equal(state.proposals[1].status, 'rejected')
  state = reviewMemory(state, state.proposals[0].id, 'accept')
  assert.equal(state.version, 1)
  assert.equal(state.proposals[0].status, 'accepted')
  assert.equal(state.proposals[0].reason, '创作者要求')
  assert.equal(state.history[0].proposalId, state.proposals[0].id)
  assert.deepEqual(state.entries, [{ id: state.history[0].entryId, ...source, text: '竖屏视频\n字幕居中' }])
  assert.equal(renderMemory(state), '- 竖屏视频\n  字幕居中')
  for (const p of state.proposals) {
    assert.throws(() => reviewMemory(state, p.id, 'accept'), /已经审核/)
  }
  assert.throws(() => reviewMemory(state, 'unknown', 'reject'), /找不到/)
  assert.throws(() => reviewMemory(state, 'unknown', 'approve'), /接受或驳回/)
})

test('an edit tracks its source, retains its ID, and never overwrites a newer edit', () => {
  let state = acceptLast(suggest(createMemory(), '旧要求'))
  const targetId = state.entries[0].id
  state = suggest(state, '替换甲', { targetId, sourceTurnId: 'turn-2' })
  state = suggest(state, '替换乙', { targetId })
  const [first, second] = state.proposals.slice(-2)
  state = acceptLast(suggest(state, '独立要求'))
  assert.equal(renderMemory(state), '- 旧要求\n- 独立要求')
  state = reviewMemory(state, first.id, 'accept')
  assert.equal(state.version, 3)
  assert.equal(state.entries[0].id, targetId)
  assert.equal(state.entries[0].sourceTurnId, 'turn-2')
  assert.equal(renderMemory(state), '- 替换甲\n- 独立要求')
  assert.throws(() => reviewMemory(state, second.id, 'accept'), /过期/)
  assert.equal(reviewMemory(state, second.id, 'reject').version, 3)
  assert.throws(() => suggest(state, '不存在的旧要求', { targetId: 'unknown' }), /不存在/)
})

test('rollback restores all prior versions across branches, including provenance after JSON round trips', () => {
  const states = [createMemory()]
  const put = next => states.push(JSON.parse(JSON.stringify(next)))
  put(acceptLast(suggest(states[0], 'A')))
  put(acceptLast(suggest(states[1], 'B')))
  put(acceptLast(suggest(states[2], 'C', { targetId: states[2].entries[0].id, sourceSessionId: 'session-b' })))
  put(rollbackMemory(states[3], 1))
  put(acceptLast(suggest(states[4], 'D')))
  put(rollbackMemory(states[5], 3))
  put(rollbackMemory(states[6], 0))
  assert.deepEqual(states[6].entries, states[3].entries)
  assert.equal(renderMemory(states[5]), '- A\n- D')
  assert.equal(renderMemory(states[7]), '')
  assert.equal(states[7].history.length, 7)
  assert.equal(states[7].proposals.length, 4)
  const final = acceptLast(suggest(states[7], 'E'))
  for (const [version, snapshot] of states.entries()) {
    const restored = rollbackMemory(final, version)
    assert.equal(restored.version, final.version + 1)
    assert.deepEqual(restored.entries, snapshot.entries)
    assert.deepEqual(restored.history.slice(0, -1), final.history)
  }
  for (const v of [-1, 0.5, '0', null, 8, 9, NaN]) assert.throws(() => rollbackMemory(final, v), /版本/)
})

test('pending changes do not reappear automatically after rollback', () => {
  let state = acceptLast(suggest(createMemory(), '旧风格'))
  state = suggest(state, '新风格')
  const { id } = state.proposals.at(-1)
  state = rollbackMemory(state, 0)
  assert.throws(() => reviewMemory(state, id, 'accept'), /过期/)
  state = acceptLast(suggest(state, '新风格'))
  assert.equal(renderMemory(state), '- 新风格')
  assert.notEqual(state.proposals.at(-1).id, id)
})

test('damaged history cannot trigger a rollback loop or promote unconfirmed content', () => {
  const pending = suggest(createMemory(), 'A')
  const state = acceptLast(suggest(acceptLast(pending), 'B'))
  assert.throws(() => rollbackMemory({ ...state, history: [] }, 1), /版本不连续/)
  const loop = { action: 'rollback', version: 1, targetVersion: 1 }
  assert.throws(() => rollbackMemory({ ...state, history: [loop] }, 1), /变更无效/)
  assert.throws(() => rollbackMemory({ ...state, proposals: pending.proposals }, 1), /缺少已确认/)
})

test('blank, oversized, control and equivalent duplicate suggestions are rejected', () => {
  const initial = createMemory()
  for (const input of [undefined, null, 0, '  \n ', 'x'.repeat(2001), 'x\0y']) {
    assert.throws(() => suggest(initial, input), /记忆内容/)
  }
  for (const extra of [{ sourceSessionId: ' ' }, { sourceTurnId: 6 }, { sourceSessionId: 'x'.repeat(257) },
    { reason: 'x'.repeat(501) }, { sourceTurnId: 'x\ny' }, { targetId: '' }]) {
    assert.throws(() => suggest(initial, 'abc', extra), /来源|理由|目标/)
  }
  assert.doesNotThrow(() => suggest(initial, '🌱'.repeat(2000)))
  const state = suggest(initial, 'Ａ  B')
  assert.throws(() => suggest(state, 'A\nB'), /待审核.*重复/)
  assert.throws(() => suggest(acceptLast(state), 'A B'), /已确认.*重复/)
  assert.doesNotThrow(() => suggest(reviewMemory(state, state.proposals[0].id, 'reject'), 'A B'))
})

test('transitions are deterministic and work with deeply frozen input', () => {
  function freeze(value) {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze)
      Object.freeze(value)
    }
    return value
  }
  const empty = freeze(createMemory())
  const pending = freeze(suggest(empty, 'A'))
  const accepted = freeze(acceptLast(pending))
  const updated = freeze(acceptLast(freeze(suggest(accepted, 'B', { targetId: accepted.entries[0].id }))))
  assert.deepEqual(suggest(empty, 'A'), pending)
  assert.deepEqual(acceptLast(pending), accepted)
  assert.deepEqual(rollbackMemory(updated, 1).entries, accepted.entries)
  assert.equal(renderMemory(updated), '- B')
  assert.equal(renderMemory(accepted), '- A')
  assert.equal(renderMemory(pending), '')
})
