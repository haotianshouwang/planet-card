/**
 * planet-card · 星布谷地星球名片插件
 * Copyright (c) 2026 haotianshouwang (昊天兽王)
 *
 * 许可：非商业开源许可证（Non-Commercial Open Source License）
 * 允许自由使用、修改、学习与再分发；禁止任何商业用途。
 * 完整条款见仓库根目录的 LICENSE 文件。
 *
 * 本项目仅供学习与交流使用，与米哈游无任何隶属关系。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 云崽根目录：plugins/planet-card/lib -> ../../../ ；用插件相对路径，避免不同 cwd 下数据分家
const botRoot = path.resolve(pluginPath, '../..')
export const dataPath = path.join(botRoot, 'data', 'planet-card')
const storeFile = path.join(dataPath, 'users.json')

function ensureDir() {
  if (!fs.existsSync(dataPath)) fs.mkdirSync(dataPath, { recursive: true })
}

function readStore() {
  ensureDir()
  if (!fs.existsSync(storeFile)) return { users: {} }
  try {
    const json = JSON.parse(fs.readFileSync(storeFile, 'utf8'))
    return json && typeof json === 'object' && json.users && typeof json.users === 'object'
      ? json
      : { users: {} }
  } catch {
    return { users: {} }
  }
}

function writeStore(store) {
  ensureDir()
  const tmp = `${storeFile}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8')
  fs.renameSync(tmp, storeFile)
}

export function getBind(qq) {
  const key = String(qq || '')
  if (!key) return null
  return readStore().users[key] || null
}

/**
 * 只保留 UID 相关字段。
 * 插件不再保存 Cookie——登录态统一由云崽（原神 / 椰羊插件）或公共 CK 提供。
 */
export function setBind(qq, patch = {}) {
  const key = String(qq || '')
  if (!key) return null
  const store = readStore()
  const old = store.users[key] || {}
  const next = { ...old, ...patch, qq: key, updatedAt: new Date().toISOString() }
  delete next.cookie
  delete next.mysUid
  store.users[key] = next
  writeStore(store)
  return store.users[key]
}

export function clearBind(qq) {
  const key = String(qq || '')
  const store = readStore()
  if (!store.users[key]) return false
  delete store.users[key]
  writeStore(store)
  return true
}

/**
 * 一次性清理历史遗留的 Cookie 字段。
 * 老版本把 Cookie 存在本机 users.json 里，新版本不再需要，读取时顺手抹掉。
 */
export function stripStoredCookies() {
  const store = readStore()
  let changed = false
  for (const key of Object.keys(store.users)) {
    const rec = store.users[key]
    if (!rec || typeof rec !== 'object') continue
    if ('cookie' in rec) { delete rec.cookie; changed = true }
    if ('mysUid' in rec) { delete rec.mysUid; changed = true }
  }
  if (changed) writeStore(store)
  return changed
}

/** 从 Cookie 里取单个字段值 */
function pick(cookie, keys) {
  const s = String(cookie || '')
  for (const key of keys) {
    const m = new RegExp(`(?:^|;\\s*)${key}=([^;]+)`, 'i').exec(s)
    if (m?.[1]) return m[1].trim()
  }
  return ''
}

/** 米游社账号 uid（旧版 ltuid），仅本模块内部使用 */
function getLtuid(cookie) {
  return pick(cookie, ['ltuid', 'account_id', 'stuid'])
}

/**
 * 米游社个人主页 uid 候选列表。
 *
 * 新版 Cookie 里 ltuid 与 ltuid_v2 是两个不同的数字：个人主页（以及
 * getUserFullInfo）用的是 _v2 那串长号，旧号可能查不到人。
 * 所以这里按「_v2 优先、旧号兜底」返回候选，由调用方逐个尝试。
 */
export function getMysUids(cookie) {
  const v2 = pick(cookie, ['ltuid_v2', 'account_id_v2'])
  const v1 = getLtuid(cookie)
  const out = []
  if (/^\d+$/.test(v2)) out.push(v2)
  if (/^\d+$/.test(v1) && v1 !== v2) out.push(v1)
  return out
}

export { pluginPath }
