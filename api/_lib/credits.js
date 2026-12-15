// Daily generation credits per visitor IP, plus a cap for the whole site so the shared free Gemini quota
// can't be emptied by one person. IPs are never stored: only a salted SHA-256 of them.
//
// Storage: Upstash Redis over its REST API when its env vars are set (add the free Upstash Redis plan
// from the Vercel Marketplace), otherwise an in-memory map. Memory is fine for local dev; on Vercel it
// resets whenever a new function instance starts, so it is only a soft limit there.
import { createHash, randomUUID } from 'node:crypto'

export const PER_IP_DAILY = Math.max(1, +(process.env.AI_CREDITS_PER_DAY ?? 10))
export const SITE_DAILY = Math.max(1, +(process.env.AI_SITE_DAILY_LIMIT ?? 300))
export const FREE_REPAIRS = 2
const DAY_TTL = 60 * 60 * 26
const JOB_TTL = 60 * 15

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN
export const durable = !!(REDIS_URL && REDIS_TOKEN)

const memory = new Map() // key -> { value, expires }

async function redis(commands) {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  })
  if (!res.ok) throw new Error(`Credit store error ${res.status}`)
  return (await res.json()).map((r) => r.result)
}

/** INCRBY with an expiry, returning the new value. */
async function incr(key, by, ttl) {
  if (durable) {
    const [value] = await redis([['INCRBY', key, by], ['EXPIRE', key, ttl, 'NX']])
    return +value
  }
  const now = Date.now()
  const cur = memory.get(key)
  const entry = cur && cur.expires > now ? cur : { value: 0, expires: now + ttl * 1000 }
  entry.value += by
  memory.set(key, entry)
  if (memory.size > 50000) for (const [k, v] of memory) if (v.expires <= now) memory.delete(k)
  return entry.value
}

async function get(key) {
  if (durable) return +((await redis([['GET', key]]))[0] ?? 0)
  const cur = memory.get(key)
  return cur && cur.expires > Date.now() ? cur.value : 0
}

const day = () => new Date().toISOString().slice(0, 10)
const salt = process.env.AI_CREDITS_SALT ?? process.env.GEMINI_API_KEY ?? 'forma'
const hashIp = (ip) => createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 32)
const userKey = (ip) => `forma:ai:${day()}:ip:${hashIp(ip)}`
const siteKey = () => `forma:ai:${day()}:site`

/** Seconds until the credits reset (midnight UTC). */
export function resetsIn() {
  const now = new Date()
  return Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now) / 1000)
}

export async function status(ip) {
  const used = await get(userKey(ip))
  return { limit: PER_IP_DAILY, remaining: Math.max(0, PER_IP_DAILY - used), resetsIn: resetsIn() }
}

/** Takes one credit. Returns { ok, remaining, reason } and a refund() for when generation fails. */
export async function charge(ip) {
  const used = await incr(userKey(ip), 1, DAY_TTL)
  if (used > PER_IP_DAILY) {
    await incr(userKey(ip), -1, DAY_TTL)
    return { ok: false, remaining: 0, reason: 'user' }
  }
  const site = await incr(siteKey(), 1, DAY_TTL)
  if (site > SITE_DAILY) {
    await Promise.all([incr(userKey(ip), -1, DAY_TTL), incr(siteKey(), -1, DAY_TTL)])
    return { ok: false, remaining: PER_IP_DAILY - used + 1, reason: 'site' }
  }
  const refund = () => Promise.all([incr(userKey(ip), -1, DAY_TTL), incr(siteKey(), -1, DAY_TTL)]).catch(() => {})
  return { ok: true, remaining: PER_IP_DAILY - used, refund }
}

/** A generation job: its first request is charged, and up to FREE_REPAIRS fix-ups are free. */
export async function openJob(ip) {
  const id = randomUUID()
  await incr(`forma:ai:job:${id}:${hashIp(ip)}`, 0, JOB_TTL)
  return id
}

/** True (and counts the repair) when `id` is this visitor's open job with repairs left. */
export async function useRepair(ip, id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return false
  const key = `forma:ai:job:${id}:${hashIp(ip)}`
  if (durable) {
    const [exists] = await redis([['EXISTS', key]])
    if (!+exists) return false
  } else if (!memory.has(key) || memory.get(key).expires <= Date.now()) return false
  return (await incr(key, 1, JOB_TTL)) <= FREE_REPAIRS
}
