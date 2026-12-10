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

import plugin from '../../../lib/plugins/plugin.js'
import { fetchCard, fetchImageDataUri, getMysAvatar } from '../lib/api.js'
import { getBind, getMysUids } from '../lib/storage.js'
import { getConfig, resolveYunzaiCookie, getYunzaiPublicCookies } from '../lib/config.js'
import { buildView, buildFallback } from '../lib/card.js'
import { renderCard, renderNotice, replyRendered } from '../lib/render.js'
import { buildRefreshView, buildHintView } from '../lib/views.js'

const UID_RE = '\\d{5,12}'
const CMD = '(?:星布谷地卡片|星布谷地名片|星球名片|星布谷地|星卡)'

/** 短期缓存 + 并发合并：同一 UID 反复查询不重复打米游社，降低风控概率 */
const cache = new Map()
const inflight = new Map()

function cacheKey(uid, region) {
  return `${region || 'prod_gf_cn'}:${uid}`
}

/** 米游社头像基本不变，按 ltuid 缓存 6 小时，避免每次查询多打一次接口 */
const avatarCache = new Map()
const AVATAR_TTL = 6 * 3600 * 1000

async function mysAvatarDataUri(uids, cookie) {
  const key = (Array.isArray(uids) ? uids : [uids]).filter(Boolean).join(',')
  if (!key) return ''
  const hit = avatarCache.get(key)
  if (hit && Date.now() - hit.at < AVATAR_TTL) return hit.uri
  const url = await getMysAvatar(uids, cookie)
  if (!url) return ''
  const uri = await fetchImageDataUri(url)
  if (!uri) return ''
  avatarCache.set(key, { uri, at: Date.now() })
  return uri
}

/** 同上，但返回「照着做」的步骤列表（图卡里用） */
function errorSteps(err) {
  const code = Number(err?.retcode)
  if (code === -100 || code === -101) {
    return ['米游社登录态已失效，请在云崽重新「#扫码登录」后再试']
  }
  if (code === -403) {
    return ['米游社风控拦截，等几分钟再试，或换一个账号']
  }
  if (code === -20001 || code === 10001) {
    return [
      '这个 UID 在当前登录态的账号下查不到',
      '确认 UID 是否属于登录态对应的那个米游社账号',
    ]
  }
  return ['稍后重试；持续失败请把回复贴给机器人主人']
}

export class PlanetCard extends plugin {
  constructor() {
    super({
      name: '[星布谷地]星球名片查询',
      dsc: '查询星布谷地米游社星球名片：入住天数、露卡树、友邻、万象收藏',
      event: 'message',
      priority: 70,
      rule: [
        {
          reg: `^#?${CMD}(?:\\s+(${UID_RE}))?$`,
          fnc: 'card',
        },
        {
          reg: '^#?星布谷地(?:刷新|更新)$',
          fnc: 'refresh',
        },
      ],
    })
  }

  /** 统一的提示卡：出错、缺绑定、缺登录态一律出图，不回裸文字 */
  async hint({ title, subtitle = '', badge = '', badgeTone = 'warn', reason = '', rows = [], steps = [] }) {
    const view = buildHintView({
      title, subtitle, badge, badgeTone, reason, rows, steps, cfg: getConfig(),
    })
    return replyRendered(this, renderNotice, view, `${title}${reason ? `\n${reason}` : ''}`)
  }

  /** 解析查询目标：优先显式 UID，其次 @ 的用户，最后是自己 */
  async resolveTarget(arg) {
    const cfg = getConfig()
    const self = String(this.e.user_id || '')
    const at = String(this.e.at || '').trim()
    const isOther = !!at && at !== self

    if (isOther && !cfg.queryOthers && !this.e.isMaster) {
      await this.hint({
        title: '未开放查询他人',
        subtitle: '当前配置不允许查别人的名片',
        badge: '已拦截',
        steps: ['联系机器人主人，在配置里打开 queryOthers 后即可使用'],
      })
      return null
    }

    const qq = isOther ? at : self
    const selfBind = getBind(self) || {}
    const bind = isOther ? (getBind(at) || {}) : selfBind
    const uid = String(arg || bind.uid || '').trim()
    if (!uid) {
      await this.hint({
        title: isOther ? 'TA 还没绑定' : '你还没绑定',
        subtitle: isOther
          ? '对方没有在这台机器上绑定星布谷地 UID'
          : '绑定一次之后，发一条指令就能查到自己的名片',
        badge: '缺 UID',
        steps: isOther
          ? [`让 TA 发送「#星布谷地绑定uid <UID>」`, '也可以直接发送「#星布谷地 <UID>」临时查询']
          : ['发送「#星布谷地绑定uid <UID>」绑定游戏 UID'],
      })
      return null
    }

    // 登录态统一由云崽提供：原神 / 椰羊插件扫码登录后自动复用，其次是公共 CK。
    // 插件不保存、也不展示具体用的是哪一份登录态。
    const publicCookies = getYunzaiPublicCookies()
    const detail = await resolveYunzaiCookie(self)
    let cookie = detail.cookie
    let isPublic = false
    if (!cookie && publicCookies.length) {
      cookie = publicCookies[0]
      isPublic = true
    }
    if (!cookie) {
      await this.hint({
        title: '缺米游社登录态',
        subtitle: '这个接口要登录态才能查，当前没找到可用的登录态',
        badge: '缺登录态',
        reason: '云崽的用户库里没读到可用的米游社账号',
        steps: [
          '先在云崽里「#扫码登录」登录米游社账号，本插件会自动复用',
          '或让主人在 plugins/genshin/config/mys.pubCk.yaml 配置公共 CK',
          '也可以直接发送「#星布谷地 <UID>」临时查询',
        ],
      })
      return null
    }

    return { qq, uid, cookie, publicCookies, isPublic, region: bind.region || 'prod_gf_cn', isOther }
  }

  /** 依次尝试登录态与云崽公共 CK，命中风控/失效时自动换下一个 */
  async fetchWithCookies(target) {
    const attempts = [{ cookie: target.cookie }]
    const seen = new Set([String(target.cookie)])
    for (const ck of target.publicCookies || []) {
      if (!ck || seen.has(String(ck))) continue
      seen.add(String(ck))
      attempts.push({ cookie: ck })
    }

    let lastError = null
    for (const attempt of attempts) {
      try {
        const data = await fetchCard(target.uid, attempt.cookie, target.region)
        return { data }
      } catch (err) {
        lastError = err
      }
    }
    throw lastError || new Error('没有可用的登录态')
  }

  /** 带缓存与并发合并的取数 */
  async fetchCached(target, { force = false } = {}) {
    const ttl = Math.max(0, Number(getConfig().cacheSeconds) || 0)
    const key = cacheKey(target.uid, target.region)

    if (!force && ttl > 0) {
      const hit = cache.get(key)
      if (hit && Date.now() - hit.at < ttl * 1000) {
        return { ...hit, cached: true }
      }
    }

    if (!force && inflight.has(key)) return inflight.get(key)

    const job = this.fetchWithCookies(target)
      .then(res => {
        const entry = { data: res.data, at: Date.now() }
        if (ttl > 0) {
          cache.set(key, entry)
          // 顺手清理过期条目，避免长时间运行后堆积
          for (const [k, v] of cache) {
            if (Date.now() - v.at > ttl * 1000 * 4) cache.delete(k)
          }
        }
        return { ...entry, cached: false }
      })
      .finally(() => inflight.delete(key))

    inflight.set(key, job)
    return job
  }

  async card() {
    const m = new RegExp(`^#?${CMD}(?:\\s+(${UID_RE}))?$`).exec(this.e.msg || '')
    const target = await this.resolveTarget(m?.[1] || '')
    if (!target) return true

    let result
    try {
      result = await this.fetchCached(target)
    } catch (err) {
      await this.hint({
        title: '查询失败',
        subtitle: `UID ${target.uid} 没能拉取到数据`,
        badge: '失败',
        reason: err?.message || String(err),
        steps: errorSteps(err),
      })
      return true
    }

    const fetched = result.data
    const cfg = getConfig()
    const images = {}
    const jobs = []
    if (fetched.role?.avatar) {
      jobs.push(fetchImageDataUri(fetched.role.avatar).then(u => { images.avatar = u }))
    }
    if (fetched.background) {
      jobs.push(fetchImageDataUri(fetched.background).then(u => { images.cardArt = u }))
    }
    for (const npc of (fetched.npcs || []).slice(0, Number(cfg.maxNeighbors) || 10)) {
      if (npc?.icon) {
        const key = `npc_${npc.id}`
        jobs.push(fetchImageDataUri(npc.icon).then(u => { images[key] = u }))
      }
    }
    await Promise.allSettled(jobs.slice(0, 16))

    // 战绩接口不带玩家立绘，官方口径用的是米游社账号头像。
    // 只在「查自己 + 用本人登录态」时补：公共 CK 是共享账号，
    // 拿它的头像顶到别人头上会认错人。
    if (!images.avatar && cfg.useMysAvatar !== false && !target.isOther && !target.isPublic) {
      const uids = getMysUids(target.cookie)
      if (uids.length) {
        const uri = await mysAvatarDataUri(uids, target.cookie)
        if (uri) images.avatar = uri
      }
    }

    const view = buildView(target.uid, fetched, images, cfg.maxNeighbors)
    if (result.cached) {
      view.updatedAt = new Date(result.at).toLocaleString('zh-CN', { hour12: false })
    }

    let img = null
    try {
      img = await renderCard(this.e, view)
    } catch (err) {
      if (typeof logger !== 'undefined') logger.warn(`[星布谷地] 名片渲染失败，回退文本：${err?.message || err}`)
    }

    await this.reply(img || buildFallback(view))
    return true
  }

  /** 强制刷新：跳过缓存重新拉取 */
  async refresh() {
    const target = await this.resolveTarget('')
    if (!target) return true
    try {
      const result = await this.fetchCached(target, { force: true })
      const view = buildRefreshView({
        uid: target.uid,
        nickname: result.data.role?.nickname || '',
        cfg: getConfig(),
      })
      await replyRendered(this, renderNotice, view,
        `已刷新 UID ${target.uid} 的缓存（${result.data.role?.nickname || '未知角色'}），再发「#星布谷地卡片」查看最新名片。`)
    } catch (err) {
      await this.hint({
        title: '刷新失败',
        subtitle: `UID ${target.uid} 没能重新拉取`,
        badge: '失败',
        reason: err?.message || String(err),
        steps: errorSteps(err),
      })
    }
    return true
  }
}
