// Nightly copies of Trend Radar's data on netcup-1: the database through SQLite's own online backup (safe while the
// backend writes), gzipped, the last 7 kept; and the uploaded files, which never change once written, copied once each.
// The files go after the database, so every file a copy names is there. `--once` runs now; `--check` is the health check.
import { DatabaseSync, backup } from 'node:sqlite'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import path from 'node:path'

const DB = '/data/db.sqlite3', FILES = '/data/storage', OUT = '/backups'
const SKIP = new Set(['exports', 'snapshot_imports']) // the backend's own downloads and uploads of whole copies
const KEEP = 7, HOUR_UTC = 1

const copies = async () => (await readdir(`${OUT}/db`).catch(() => [])).filter((f) => f.endsWith('.sqlite3.gz')).sort()

async function mirror(from, to) {
  await mkdir(to, { recursive: true })
  let n = 0
  for (const e of await readdir(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name)
    if (e.isDirectory()) n += await mirror(a, b)
    else if (e.isFile()) {
      const [s, d] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)])
      if (!s || d?.size === s.size) continue
      await copyFile(a, `${b}.part`)
      await rename(`${b}.part`, b)
      n++
    }
  }
  return n
}

async function run() {
  await mkdir(`${OUT}/db`, { recursive: true })
  const tmp = `${OUT}/db/now.sqlite3`
  await rm(tmp, { force: true })
  const db = new DatabaseSync(DB)
  // With a write-ahead log one long read holds up no writes. The setting stays in the file; this is for a new one.
  db.exec('PRAGMA busy_timeout = 30000')
  if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'wal') db.exec('PRAGMA journal_mode = WAL')
  // All of it in one step: in several, SQLite starts over each time the backend writes, and never ends on a busy day.
  await backup(db, tmp, { rate: 2 ** 31 - 1 })
  db.close()
  const copy = new DatabaseSync(tmp)
  const ok = copy.prepare('PRAGMA quick_check').get()
  copy.close()
  if (Object.values(ok)[0] !== 'ok') throw new Error(`the copy is damaged: ${Object.values(ok)[0]}`)
  const name = `${OUT}/db/${new Date().toISOString().slice(0, 16).replace(/:/g, '')}.sqlite3.gz`
  await pipeline(createReadStream(tmp), createGzip(), createWriteStream(`${name}.part`))
  await rename(`${name}.part`, name)
  await rm(tmp)
  let files = 0
  for (const kind of await readdir(FILES)) if (!SKIP.has(kind)) files += await mirror(`${FILES}/${kind}`, `${OUT}/storage/${kind}`)
  for (const old of (await copies()).slice(0, -KEEP)) await rm(`${OUT}/db/${old}`)
  console.log(`${new Date().toISOString()} ${path.basename(name)} ${Math.round((await stat(name)).size / 1e6)} MB, ${files} new files`)
}

if (process.argv.includes('--check')) {
  // Before its first night there is no copy yet: it counts from when it started.
  const last = (await copies()).at(-1)
  const at = Math.max(last ? (await stat(`${OUT}/db/${last}`)).mtimeMs : 0, (await stat('/tmp/started').catch(() => ({ mtimeMs: 0 }))).mtimeMs)
  process.exit(Date.now() - at < 26 * 3600e3 ? 0 : 1)
} else if (process.argv.includes('--once')) await run()
else {
  await writeFile('/tmp/started', '')
  for (;;) {
    const next = new Date()
    next.setUTCHours(HOUR_UTC, 40, 0, 0)
    if (next <= new Date()) next.setUTCDate(next.getUTCDate() + 1)
    await new Promise((r) => setTimeout(r, next - Date.now()))
    await run().catch((e) => console.error(`${new Date().toISOString()} backup failed: ${e.message}`))
  }
}
