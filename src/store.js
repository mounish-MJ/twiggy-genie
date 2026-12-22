import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { mkdirSync } from 'node:fs'
import { get, put } from '@vercel/blob'

export class Fault extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function check(value, message, status) {
  if (!value) throw new Fault(message, status)
}
export const random = () => randomBytes(32).toString('hex')
const digest = (text) => createHash('sha256').update(text).digest('hex')
const derive = (password, salt) =>
  promisify(scrypt)(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })

let db
function local() {
  if (!db) {
    check(!process.env.VERCEL, 'Storage unavailable', 503)
    mkdirSync('.local', { recursive: true })
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    db = new DatabaseSync(process.env.DB_FILE || '.local/twiggy.sqlite')
    db.exec(
      'CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, version INTEGER, body TEXT NOT NULL)',
    )
  }
  return db
}
const remote = !!process.env.BLOB_READ_WRITE_TOKEN
const path = (id) => 'accounts/' + id + '.json'
export async function read(id) {
  if (!remote) {
    const row = local().prepare('SELECT * FROM accounts WHERE id=?').get(id)
    return row && { id, version: row.version, user: JSON.parse(row.body) }
  }
  // Request the original representation so compression can't change the validator used by ifMatch.
  const result = await get(path(id), {
    access: 'private',
    useCache: false,
    headers: { 'Accept-Encoding': 'identity' },
  })
  return result && { id, version: result.blob.etag, user: await new Response(result.stream).json() }
}
// One compare-and-swap covers the entire cart, pending approval and order history.
export async function save({ id, user, version }) {
  const body = JSON.stringify(user)
  const conflict = 'Account already exists or changed. Refresh and try again.'
  if (remote) {
    try {
      await put(path(id), body, {
        access: 'private',
        addRandomSuffix: false,
        contentType: 'application/json',
        ...(version ? { ifMatch: version } : { allowOverwrite: false }),
      })
    } catch (error) {
      if (version)
        console.warn(
          'Storage write rejected',
          error.constructor.name,
          'validator length',
          version.length,
          'weak',
          version.startsWith('W/'),
          'bytes',
          body.length,
        )
      if (/exist|precondition|condition|match/i.test(error.message)) throw new Fault(conflict, 409)
      throw error
    }
  } else {
    const result = version
      ? local()
          .prepare('UPDATE accounts SET version=version+1,body=? WHERE id=? AND version=?')
          .run(body, id, version)
      : local().prepare('INSERT OR IGNORE INTO accounts VALUES (?,1,?)').run(id, body)
    check(result.changes === 1, conflict, 409)
  }
}
function session(user, id) {
  const key = random()
  user.sessions = [
    ...user.sessions.filter((s) => s.until > Date.now()).slice(-4),
    { hash: digest(key), until: Date.now() + 7 * 86400000 },
  ]
  return id + '.' + key
}
export async function create(profile, email, password) {
  const id = email ? digest(email) : random()
  const user = { profile, cart: [], orders: [], sessions: [], chat: {}, email }
  if (email) {
    user.salt = random()
    user.password = (await derive(password, user.salt)).toString('hex')
  }
  const token = session(user, id)
  await save({ id, user })
  return token
}
export async function login(email, password) {
  const account = await read(digest(email))
  const hash = await derive(password, account?.user.salt || random())
  check(
    account?.user.password && timingSafeEqual(hash, Buffer.from(account.user.password, 'hex')),
    'Invalid email or password',
    401,
  )
  const token = session(account.user, account.id)
  await save(account)
  return token
}
export async function authenticate(header = '') {
  const m = /^Bearer ([a-f0-9]{64})\.([a-f0-9]{64})$/i.exec(header)
  const account = m && (await read(m[1]))
  const hash = m && digest(m[2])
  check(
    account?.user.sessions.some((s) => s.hash === hash && s.until > Date.now()),
    'Sign in again',
    401,
  )
  return { ...account, hash }
}
