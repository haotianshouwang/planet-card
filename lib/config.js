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
import { pathToFileURL } from 'node:url'
import { pluginPath } from './storage.js'

const defFile = path.join(pluginPath, 'defSet', 'config.yaml')
const cfgFile = path.join(pluginPath, 'config', 'config.yaml')
const yunzaiPath = path.resolve(pluginPath, '../..')

const defaults = {
  prefix: '#',
  queryOthers: true,
  maxNeighbors: 10,
  cacheSeconds: 180,
  useMysAvatar: true,
}

/** 不依赖 yaml 依赖的极简配置读取；部署后可手工改 config/config.yaml */
export function getConfig() {
  const out = { ...defaults }
  for (const file of [defFile, cfgFile]) {
    if (!fs.existsSync(file)) continue
    const text = fs.readFileSync(file, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*([a-zA-Z][\w-]*)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(line)
      if (!m) continue
      let value = m[2].replace(/^['"]|['"]$/g, '')
      if (value === 'true') value = true
      else if (value === 'false') value = false
      else if (/^-?\d+$/.test(value)) value = Number(value)
      out[m[1]] = value
    }
  }
  return out
}

/** 解析云崽 pubCk.yaml（仅依赖 Node 内置模块，不引入 yaml 包） */
export function parsePubCkYaml(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*-\s*/, '').trim())
    .map(line => line.replace(/^['"]|['"]$/g, '').trim())
    .filter(line => line && !line.startsWith('#'))
    .filter(line => /ltuid|account_id|stuid|cookie_token/i.test(line))
    .filter(line => !/xxx|your_|替换|示例/i.test(line))
}

/**
 * 读取云崽自带的公共 CK。
 * 云崽来源：plugins/genshin/model/mys/mysInfo.js -> GsCfg.getConfig('mys', 'pubCk')
 * 用户配置：plugins/genshin/config/mys.pubCk.yaml（优先）
 * 默认模板：plugins/genshin/defSet/mys/pubCk.yaml
 */
export function getYunzaiPublicCookies() {
  const files = [
    path.join(yunzaiPath, 'plugins/genshin/config/mys.pubCk.yaml'),
    path.join(yunzaiPath, 'plugins/genshin/config/mys/pubCk.yaml'),
    path.join(yunzaiPath, 'plugins/genshin/defSet/mys/pubCk.yaml'),
  ]
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    try {
      const list = parsePubCkYaml(fs.readFileSync(file, 'utf8'))
      if (list.length) return list
    } catch {
      // 读不到就继续找下一个候选文件
    }
  }
  return []
}

const CK_RE = /ltuid|account_id|stuid|cookie_token/i

function isCookie(value) {
  const s = String(value || '')
  if (s.length < 20) return false
  // 至少要有身份字段 + 一个凭证字段，避免把模板占位符当成 Cookie
  return CK_RE.test(s) && /cookie_token|ltoken|ltuid|account_id|stuid/i.test(s) && !/xxx|your_|替换|示例/i.test(s)
}

function uniqueCookies(list) {
  const seen = new Set()
  const out = []
  for (const item of list) {
    const ck = String(item || '').trim()
    if (!isCookie(ck)) continue
    const key = ck.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(ck)
  }
  return out
}

async function loadGenshinModule(relPath) {
  const file = path.join(yunzaiPath, 'plugins/genshin', relPath)
  if (!fs.existsSync(file)) return null
  return import(pathToFileURL(file).href)
}

/**
 * 从 genshin 插件的用户库取 CK。
 *
 * 扫码登录（椰羊 / 原神插件）最终都会走 genshin 的 user.bing() → addMysUser()，
 * CK 落在该插件自己的用户库里。跨版本只有 NoteUser 这一层比较稳定：
 *   NoteUser.create(qq) -> mysUsers[ltuid].ck
 * 旧版还额外提供 User#getCk()，一并兜底。
 */
async function ckFromNoteUser(id, tried) {
  let mod
  try {
    mod = await loadGenshinModule('model/mys/NoteUser.js')
  } catch (err) {
    tried.push({ by: 'NoteUser', id, ok: false, note: `加载失败：${err?.message || err}` })
    return []
  }
  if (!mod) {
    tried.push({ by: 'NoteUser', id, ok: false, note: '未安装 genshin 插件' })
    return []
  }
  const NoteUser = mod?.default || mod?.NoteUser
  if (!NoteUser?.create) {
    tried.push({ by: 'NoteUser', id, ok: false, note: '接口不兼容（无 create）' })
    return []
  }
  try {
    const user = await NoteUser.create(String(id))
    const out = []
    const map = user?.mysUsers || {}
    for (const ltuid of Object.keys(map)) out.push(map[ltuid]?.ck)
    // 老版本另有 cks 聚合属性
    try {
      const cks = user?.cks
      if (cks && typeof cks === 'object') {
        for (const v of Object.values(cks)) out.push(typeof v === 'string' ? v : v?.ck)
      }
    } catch {
      // 该版本没有 cks，忽略
    }
    const list = uniqueCookies(out)
    tried.push({ by: 'NoteUser', id, ok: list.length > 0, note: `找到 ${list.length} 个 CK` })
    return list
  } catch (err) {
    tried.push({ by: 'NoteUser', id, ok: false, note: `读取失败：${err?.message || err}` })
    return []
  }
}

async function ckFromLegacyUser(id, tried) {
  let mod
  try {
    mod = await loadGenshinModule('model/user.js')
  } catch (err) {
    tried.push({ by: 'User#getCk', id, ok: false, note: `加载失败：${err?.message || err}` })
    return []
  }
  if (!mod) return []
  const User = mod?.default || mod?.User
  if (!User) {
    tried.push({ by: 'User#getCk', id, ok: false, note: '接口不兼容（无 User）' })
    return []
  }
  try {
    const u = new User({
      user_id: String(id),
      userId: String(id),
      ...(globalThis.Bot ? { bot: globalThis.Bot } : {}),
    })
    if (typeof u.getCk !== 'function') {
      tried.push({ by: 'User#getCk', id, ok: false, note: '该版本无此方法' })
      return []
    }
    const cks = (await u.getCk()) || {}
    const list = uniqueCookies(
      (Array.isArray(cks) ? cks : Object.values(cks)).map(item => (typeof item === 'string' ? item : item?.ck))
    )
    tried.push({ by: 'User#getCk', id, ok: list.length > 0, note: `找到 ${list.length} 个 CK` })
    return list
  } catch (err) {
    tried.push({ by: 'User#getCk', id, ok: false, note: `读取失败：${err?.message || err}` })
    return []
  }
}

/**
 * 复用云崽已绑定的米游社 Cookie。
 *
 * 返回 { cookie, all, tried }：tried 记录每一步问了哪个库、命中几个 CK，
 * 供 #星布谷地状态 显示——排查“明明扫码了却说没登录”只能靠这个。
 */
export async function resolveYunzaiCookie(qq) {
  const tried = []
  const ids = []
  const addId = v => {
    const s = String(v || '').trim()
    if (s && !ids.includes(s)) ids.push(s)
  }
  addId(qq)
  // 合并账号（主子 QQ）时，CK 挂在主号名下
  try {
    const mainId = await globalThis.redis?.get?.(`Yz:NoteUser:mainId:${qq}`)
    addId(mainId)
  } catch {
    // 没有 redis 全局就算了，主号映射只是锦上添花
  }

  const collected = []
  for (const id of ids) {
    collected.push(...await ckFromNoteUser(id, tried))
    if (collected.length) break
  }
  if (!collected.length) {
    for (const id of ids) {
      collected.push(...await ckFromLegacyUser(id, tried))
      if (collected.length) break
    }
  }

  const all = uniqueCookies(collected)
  if (!all.length) return { cookie: '', all: [], tried, ids }
  // 优先带 cookie_token 的（星布谷地接口认这个），没有就用第一个
  const best = all.find(ck => /cookie_token/i.test(ck)) || all[0]
  return { cookie: best, all, tried, ids }
}

/** 兼容旧调用：只要一个可用的 Cookie */
export async function getYunzaiCookie(qq) {
  const { cookie } = await resolveYunzaiCookie(qq)
  return cookie || ''
}
