import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createMemory } from './memory.mjs'

const schema = 1
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = fn()
    db.exec('COMMIT')
    return value
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

function connect(root, init = false) {
  const path = join(root, 'coyde.sqlite')
  const existing = lstatSync(path, {throwIfNoEntry:false})
  if (!existing && !init) throw new Error('找不到工作区，请先运行 init')
  if (existing && !existing.isFile()) throw new Error('无效的数据库路径')
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF')
    const version = db.prepare('PRAGMA user_version').get().user_version
    if (version === 0 && init) {
      transaction(db, () => {
        db.exec(`
          CREATE TABLE memory (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL);
          CREATE TABLE sessions (
            id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL,
            imported TEXT NOT NULL, receipt TEXT NOT NULL
          );
          CREATE TABLE turns (
            session_id TEXT REFERENCES sessions(id), seq INTEGER NOT NULL, data TEXT NOT NULL,
            PRIMARY KEY (session_id,seq)
          );
          PRAGMA user_version=1;
        `)
        db.prepare('INSERT INTO memory VALUES(1,?)').run(JSON.stringify(createMemory()))
      })
    } else if (version !== schema) throw new Error('不兼容的工作区版本，请先备份并检查版本')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function initialize(directory, template = 'default') {
  if (!['default','developer'].includes(template)) throw new Error('模板可选 default 或 developer')
  const root = resolve(directory)
  const mail = join(root, 'mailbox')
  mkdirSync(mail, {recursive:true,mode:0o700})
  if (!lstatSync(mail).isDirectory()) throw new Error('不能通过链接初始化信箱')
  for (const doc of ['identity.md','requirements.md']) {
    const content = readFileSync(new URL('../templates/' + template + '/' + doc, import.meta.url))
    try { writeFileSync(join(mail,doc), content, {flag:'wx', mode:0o600}) }
    catch (e) { if (e.code !== 'EEXIST' || !lstatSync(join(mail,doc)).isFile()) throw e }
  }
  connect(root,true).close()
  return root
}

export function storage(root) {
  const db = connect(root)
  const memory = () => JSON.parse(db.prepare('SELECT state FROM memory WHERE id=1').get().state)
  // Create this extension only when saving a draft. Merely opening an existing v1
  // workspace leaves its schema and user files untouched.
  function handoff(id) {
    const found = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='handoffs'").get()
    const row = found && db.prepare('SELECT revision,data FROM handoffs WHERE session_id=?').get(id)
    return row ? {revision:row.revision, ...JSON.parse(row.data)} : {revision:0,items:[],note:'',title:''}
  }
  return {
    memory, handoff,
    saveHandoff(id,revision,data) {
      return transaction(db, () => {
        if (handoff(id).revision !== revision) throw new Error('交接包已更新，请重新打开会话查看')
        db.exec(`CREATE TABLE IF NOT EXISTS handoffs (
          session_id TEXT PRIMARY KEY REFERENCES sessions(id), revision INTEGER NOT NULL, data TEXT NOT NULL
        )`)
        db.prepare(`INSERT INTO handoffs VALUES(?,?,?) ON CONFLICT(session_id) DO UPDATE
          SET data=excluded.data,revision=excluded.revision`).run(id,revision+1,JSON.stringify(data))
        return {revision:revision+1,...data}
      })
    },
    change(fn) {
      return transaction(db, () => {
        const next = fn(memory())
        db.prepare('UPDATE memory SET state=? WHERE id=1').run(JSON.stringify(next))
        return next
      })
    },
    insert({id,title,createdAt,imported,receipt}, firstTurn) {
      transaction(db, () => {
        db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(id,title,createdAt,JSON.stringify(imported),JSON.stringify(receipt))
        if (firstTurn) db.prepare('INSERT INTO turns VALUES(?,1,?)').run(id,JSON.stringify(firstTurn))
      })
    },
    list() {
      return db.prepare(`SELECT id,title,created_at AS createdAt,
        (SELECT count(*) FROM turns WHERE session_id=sessions.id) AS turnCount
        FROM sessions ORDER BY rowid DESC`).all().map(row=>({...row}))
    },
    session(id) {
      const row = db.prepare('SELECT * FROM sessions WHERE id=?').get(id)
      if (!row) throw new Error('找不到指定会话')
      const turns = db.prepare('SELECT data FROM turns WHERE session_id=? ORDER BY seq').all(id)
      return {
        id, title:row.title, createdAt:row.created_at, imported:JSON.parse(row.imported),
        receipt:JSON.parse(row.receipt), turns:turns.map(t=>JSON.parse(t.data))
      }
    },
    append(id, seq, turn) {
      // Never hold the write lock while a model is thinking.
      const result = db.prepare('INSERT OR IGNORE INTO turns VALUES(?,?,?)').run(id,seq,JSON.stringify(turn))
      if (!result.changes) throw new Error('该会话已有新回复，本次未写入，请重新查看')
    },
    close() { db.close() }
  }
}
