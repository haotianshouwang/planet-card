/**
 * planet-card · 星布谷地星球名片插件
 * Copyright (c) 2026 haotianshouwang (昊天兽王)
 *
 * 许可：非商业开源许可证（Non-Commercial Open Source License）
 * 允许自由使用、修改、学习与再分发；禁止任何商业用途。
 * 完整条款见仓库根目录的 LICENSE 文件。
 *
 * 本项目仅供学习与交流使用，与米哈游无任何隶属关系。
 *
 * 星布谷地（Petit Planet / hyg）米游社战绩接口封装
 * 所有请求都需要米游社登录态，并带上对应的 Referer / Origin。
 */

import crypto from 'node:crypto'

const BASE = 'https://api-takumi.mihoyo.com'
const BBS = 'https://bbs-api.miyoushe.com'
const RECORD = `${BASE}/event/game_record_hyg`
const ROLE_URL = `${BASE}/binding/api/getUserGameRolesByCookieToken`
const GAME_BIZ = 'hyg_cn'
export const DEFAULT_REGION = 'prod_gf_cn'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

let fallbackFetch = globalThis.fetch
if (!fallbackFetch) {
  try {
    fallbackFetch = (await import('node-fetch')).default
  } catch {
    throw new Error('当前 Node 环境缺少 fetch，请升级到 Node 18+')
  }
}

export class MysApiError extends Error {
  constructor(message, retcode = 0) {
    super(message)
    this.name = 'MysApiError'
    this.retcode = retcode
  }
}

function baseHeaders(cookie) {
  return {
    'User-Agent': UA,
    'Referer': 'https://act.mihoyo.com/',
    'Origin': 'https://act.mihoyo.com',
    'Accept': 'application/json, text/plain, */*',
    'Cookie': cookie || '',
  }
}

/** 运行时再取一次 fetch：有些环境在插件加载后才补上 polyfill */
function getFetch() {
  return globalThis.fetch || fallbackFetch
}

/** 统一处理米游社 JSON 返回，retcode 非 0 直接抛可读错误 */
function explain(retcode, message) {
  if (retcode === -100 || retcode === -101) return '米游社登录态已失效，请在云崽重新「#扫码登录」后再试'
  if (retcode === -403) return '账号风控校验失败，请稍后重试或换一个米游社账号'
  if (retcode === -20001 || retcode === 10001) {
    // 签名已通过，只是这个账号/uid 查不到人：多为 UID 抄错或登录态对不上
    return '这个 UID 在当前登录态的账号下查不到，请确认星布谷地 UID 是否正确'
  }
  return message || `米游社接口错误（retcode ${retcode}）`
}

async function requestJson(url, { cookie = '', timeout = 15000 } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await getFetch()(url, { headers: baseHeaders(cookie), signal: ctrl.signal })
    if (!res.ok) throw new MysApiError(`接口请求失败：HTTP ${res.status}`, res.status)
    const json = await res.json()
    if (!json || json.retcode !== 0) {
      throw new MysApiError(explain(json?.retcode, json?.message), json?.retcode || 0)
    }
    return json.data
  } catch (err) {
    if (err instanceof MysApiError) throw err
    if (err?.name === 'AbortError') throw new MysApiError('请求米游社接口超时，请稍后重试')
    throw new MysApiError(`请求米游社接口失败：${err?.message || err}`)
  } finally {
    clearTimeout(timer)
  }
}

function recordUrl(path, uid, region) {
  const q = new URLSearchParams({
    uid: String(uid),
    region: region || DEFAULT_REGION,
    t: '0',
  })
  return `${RECORD}${path}?${q}`
}

/** 获取登录态对应的星布谷地角色列表 */
export async function getRoles(cookie, { timeout = 15000 } = {}) {
  if (!cookie) throw new MysApiError('获取角色列表需要先有可用的米游社登录态')
  const data = await requestJson(`${ROLE_URL}?game_biz=${GAME_BIZ}`, { cookie, timeout })
  const list = Array.isArray(data?.list) ? data.list : []
  return list.filter(r => r && r.game_uid)
}

/** 角色基础信息：昵称、头像、星系、入住天数、露卡树等级 */
export async function getRoleInfo(uid, cookie, region = DEFAULT_REGION, opt = {}) {
  return requestJson(recordUrl('/api/hyg/role/basicInfo', uid, region), { cookie, ...opt })
}

/** 战绩总览：万象收藏、房屋评分、名片背景，部分版本含 npc_list */
export async function getIndex(uid, cookie, region = DEFAULT_REGION, opt = {}) {
  return requestJson(recordUrl('/api/hyg/index', uid, region), { cookie, ...opt })
}

/** 入住友邻（独立接口，返回 nap_list） */
export async function getNpcList(uid, cookie, region = DEFAULT_REGION, opt = {}) {
  const data = await requestJson(recordUrl('/api/hyg/npc/basic', uid, region), { cookie, ...opt })
  return Array.isArray(data?.nap_list) ? data.nap_list : (Array.isArray(data?.npc_list) ? data.npc_list : [])
}

/** 角色接口有的版本直接返回角色字段，有的会包一层 role/basic_info，这里统一摊平 */
function normalizeRole(data) {
  if (!data || typeof data !== 'object') return {}
  for (const key of ['role', 'role_info', 'basic_info', 'base_info']) {
    const inner = data[key]
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      return { ...data, ...inner }
    }
  }
  return data
}

/**
 * 头像等资源偶尔给相对路径，统一补成绝对地址。
 *
 * 这些 URL 最终会进模板的 src="..." 属性（模板用 {{@}} 原样输出，不转义），
 * 所以这里必须挡掉引号、尖括号、反斜杠、空白与控制字符，
 * 否则接口返回的恶意 URL 能突破属性边界，注入额外的 HTML 属性。
 * 只允许 http/https 之外的相对路径与协议相对地址。
 */
function normalizeUrl(url, base = 'https://act.mihoyo.com') {
  const s = String(url || '').trim()
  if (!s) return ''
  // 含引号/尖括号/反斜杠/控制字符/空白的一律丢弃
  if (/["'<>\s\\]/.test(s) || /[\x00-\x1f\x7f]/.test(s)) return ''
  if (/^https?:\/\//i.test(s)) return s
  if (s.startsWith('//')) return `https:${s}`
  return `${base}${s.startsWith('/') ? '' : '/'}${s}`
}

function normalizeNpc(npc) {
  if (!npc || typeof npc !== 'object') return null
  const id = npc.id ?? npc.npc_id ?? npc.role_id ?? ''
  const name = String(npc.name_mi18n || npc.name || npc.nickname || npc.nick_name || '').trim()
  const favor = npc.favor_level ?? npc.favor ?? npc.level ?? npc.intimacy ?? 0
  const icon = normalizeUrl(npc.icon || npc.avatar || npc.head_icon || '')
  return { id: String(id), name: name || '友邻', favor, icon }
}

/**
 * 拉取一张名片所需的全部数据。友邻接口失败时回退到 index.npc_list，
 * 不因为单个可选接口失败而让整张名片出不来。
 */
export async function fetchCard(uid, cookie, region = DEFAULT_REGION) {
  const [role, index, npcResult] = await Promise.allSettled([
    getRoleInfo(uid, cookie, region),
    getIndex(uid, cookie, region),
    getNpcList(uid, cookie, region),
  ])

  if (role.status === 'rejected') throw role.reason
  if (index.status === 'rejected') throw index.reason

  const indexData = index.value || {}
  const rawNpcs = npcResult.status === 'fulfilled' && npcResult.value.length
    ? npcResult.value
    : (Array.isArray(indexData.npc_list) ? indexData.npc_list : [])

  const roleData = normalizeRole(role.value)
  if (roleData.avatar) roleData.avatar = normalizeUrl(roleData.avatar)

  const bg = indexData?.background || {}
  const artUrl = bg?.current?.url || bg?.url || indexData?.card_bg || ''

  return {
    role: roleData,
    index: indexData,
    npcs: rawNpcs.map(normalizeNpc).filter(Boolean),
    background: normalizeUrl(artUrl),
  }
}

// ---- 米游社账号头像 ----
// 星布谷地战绩接口不返回玩家立绘，官方战绩页显示的是「米游社账号头像」，
// 所以这里按官方口径补一次：Cookie 里的 ltuid -> 米游社用户信息 -> avatar_url。

const WEB_SALT = 'xV8v4Qu54lUKrEYFZkJhB8cuOh9Asafs'
const WEB_VERSION = '2.71.1'
const APP_SALT = '7a047e46eadd8693f09513e55bdf6bd8'
const APP_VERSION = '2.118.1'
const APP_UA = 'Mozilla/5.0 (Linux; Android 13; XQ-BC52 Build/61.2.A.0.472A; wv) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/111.0.5563.116 ' +
  'Mobile Safari/537.36 miHoYoBBS/' + APP_VERSION

function md5Hex(text) {
  return crypto.createHash('md5').update(text, 'utf8').digest('hex')
}

function randChars(len) {
  const pool = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let out = ''
  for (let i = 0; i < len; i++) out += pool[Math.floor(Math.random() * pool.length)]
  return out
}

/**
 * 米游社网页端 DS：GET 请求把 query 原样参与签名，
 * r 必须是 6 位数字（100001~200000），否则服务端判定签名非法。
 */
function webDs(query = '') {
  const t = Math.floor(Date.now() / 1000)
  const r = 100001 + Math.floor(Math.random() * 100000)
  const check = md5Hex(`salt=${WEB_SALT}&t=${t}&r=${r}&b=&q=${query}`)
  return `${t},${r},${check}`
}

/** App 端 DS2：只签 t 与 6 位随机串，不参与 query */
function appDs2() {
  const t = Math.floor(Date.now() / 1000)
  const r = randChars(6)
  return `${t},${r},${md5Hex(`salt=${APP_SALT}&t=${t}&r=${r}`)}`
}

/** 按客户端类型拼头像接口请求头 */
function avatarHeaders(cookie, query, mode) {
  const common = {
    'Referer': 'https://www.miyoushe.com/',
    'Accept': 'application/json, text/plain, */*',
    'Cookie': cookie,
    'x-rpc-language': 'zh-cn',
  }
  if (mode === 'app') {
    return {
      ...common,
      'User-Agent': APP_UA,
      'DS': appDs2(),
      'x-rpc-client_type': '2',
      'x-rpc-app_version': APP_VERSION,
      'x-rpc-device_id': crypto.randomUUID().replace(/-/g, ''),
      'x-rpc-device_name': 'XQ-BC52',
      'x-rpc-device_model': 'XQ-BC52',
      'x-rpc-device_fp': randChars(13),
      'x-rpc-sys_version': '13',
      'x-rpc-channel': 'miyousheluodi',
      'x-rpc-app_id': 'bll8iq97cem8',
    }
  }
  return {
    ...common,
    'User-Agent': UA,
    'DS': webDs(query),
    'x-rpc-client_type': '5',
    'x-rpc-app_version': WEB_VERSION,
  }
}

/** 单次请求；失败不抛异常，把 retcode 带回给上层决定要不要换签名重试 */
async function fetchAvatarOnce(uid, cookie, mode, timeout) {
  const query = `gids=2&uid=${uid}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await getFetch()(`${BBS}/user/api/getUserFullInfo?${query}`, {
      headers: avatarHeaders(cookie, query, mode),
      signal: ctrl.signal,
    })
    if (!res.ok) return { url: '', retcode: res.status, note: `HTTP ${res.status}` }
    const json = await res.json()
    if (!json || json.retcode !== 0) {
      return { url: '', retcode: json?.retcode ?? -1, note: json?.message || '' }
    }
    return { url: normalizeUrl(json?.data?.user_info?.avatar_url || ''), retcode: 0, note: '' }
  } catch (err) {
    return { url: '', retcode: -1, note: err?.name === 'AbortError' ? '请求超时' : (err?.message || '请求异常') }
  } finally {
    clearTimeout(timer)
  }
}

function normalizeUids(uids) {
  return [...new Set((Array.isArray(uids) ? uids : [uids])
    .map(v => String(v || '').trim())
    .filter(v => /^\d+$/.test(v)))]
}

/**
 * 取米游社账号头像地址。
 *
 * 先按网页端签名试「_v2 uid → 旧 ltuid」，都拿不到再换 App 端 DS2 试一次：
 * 米游社对两种客户端的签名校验并不一致，只押一种很容易整块头像直接缺失。
 * 任何一步失败都返回空串——头像只是装饰，不能让整张名片因此查不出来。
 */
export async function getMysAvatar(uids, cookie, { timeout = 8000 } = {}) {
  if (!cookie) return ''
  const uniq = normalizeUids(uids)
  if (!uniq.length) return ''

  for (const mode of ['web', 'app']) {
    for (const uid of uniq) {
      const res = await fetchAvatarOnce(uid, cookie, mode, timeout)
      if (res.url) return res.url
    }
  }
  return ''
}

/**
 * 头像链路探测：把每一次尝试的客户端类型、uid、retcode 都带回来。
 *
 * 插件不挂任何排查指令，这里只供本地排查脚本（planet-card-verify/dev/probe-avatar.mjs）使用。
 */
export async function probeMysAvatar(uids, cookie, { timeout = 8000 } = {}) {
  const uniq = normalizeUids(uids)
  const attempts = []
  if (!cookie) return { url: '', attempts, error: '没有可用登录态' }
  if (!uniq.length) return { url: '', attempts, error: '登录态里没有 ltuid / ltuid_v2' }

  for (const mode of ['web', 'app']) {
    for (const uid of uniq) {
      const res = await fetchAvatarOnce(uid, cookie, mode, timeout)
      attempts.push({ mode, uid, ...res })
      if (res.url) return { url: res.url, attempts }
    }
  }
  return { url: '', attempts }
}

/** 把远程图片转成 data URI，避免渲染器无法访问外链 */
export async function fetchImageDataUri(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await getFetch()(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal })
    if (!res.ok) return ''
    const type = (res.headers?.get?.('content-type') || 'image/png').split(';')[0]
    if (!/^image\//.test(type) || /svg/.test(type)) return ''
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 3 * 1024 * 1024) return ''
    return `data:${type};base64,${buf.toString('base64')}`
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
  }
}

export { GAME_BIZ }
