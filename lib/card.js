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

import { cardAssets, npcPortrait, npcFallback } from './assets.js'
import { versionLine, getPluginMeta, getYunzaiMeta } from './version.js'

const CODEX_NAMES = { 1: '生物', 2: '植物', 3: '菜肴', 4: '家具', 5: '服饰', 6: '杂物' }
const CODEX_TONES = {
  1: '#c08a5a', 2: '#7fa26a', 3: '#cf9b45', 4: '#a98b6a', 5: '#b58fa8', 6: '#8d93a8',
}

/**
 * 模板里所有图片地址都用 {{@}} 原样输出（不转义），
 * 所以进模板前必须过这道关：只放行 data: 与 http(s)，
 * 并且挡掉引号、尖括号、反斜杠、空白与控制字符，
 * 防止接口返回的恶意 URL 突破 src="..." 的属性边界。
 */
export function safeAssetUrl(url) {
  const s = String(url || '').trim()
  if (!s) return ''
  if (/["'<>\s\\]/.test(s) || /[\x00-\x1f\x7f]/.test(s)) return ''
  if (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);/i.test(s)) return s
  if (/^https?:\/\//i.test(s)) return s
  return ''
}

export function toInt(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim())
  return fallback
}

export function fmt(value) {
  return toInt(value).toLocaleString('zh-CN')
}

function percentOf(cur, total, raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.min(100, Math.max(0, raw))
  if (typeof raw === 'string' && /^-?\d+(?:\.\d+)?$/.test(raw.trim())) {
    return Math.min(100, Math.max(0, Number(raw.trim())))
  }
  return total > 0 ? Math.min(100, cur / total * 100) : 0
}

/** 图鉴分类既可能是数组，也可能是 { 1: {...}, 2: {...} } 形态 */
function codexList(raw) {
  if (Array.isArray(raw)) return raw
  if (raw && typeof raw === 'object') {
    return Object.entries(raw).map(([key, value]) => (
      value && typeof value === 'object' ? { codex_type: value.codex_type ?? key, ...value } : null
    )).filter(Boolean)
  }
  return []
}

/** 把接口原始数据整理成模板直接可用的视图对象 */
export function buildView(uid, data = {}, images = {}, maxNeighbors = 10) {
  const { role = {}, index = {}, npcs = [], background = '' } = data
  const codex = index && typeof index.codex === 'object' && index.codex ? index.codex : {}
  const progress = codex.total_progress && typeof codex.total_progress === 'object' ? codex.total_progress : {}
  const cur = toInt(progress.cur ?? progress.current)
  const total = toInt(progress.total)
  const percent = percentOf(cur, total, progress.percent)
  const percentText = `${Number(percent.toFixed(1))}%`

  const galaxy = String(role.galaxy_name || role.galaxy || '').trim()
  const land = String(role.main_land_name || role.main_land || role.land_name || '').trim()
  const house = index?.achievement?.most_recent_score ?? index?.house_score ?? role.house_score
  const days = toInt(role.cumulative_login_days ?? role.login_days)
  const treeLevel = toInt(role.planet_tree_level ?? role.tree_level)

  const limit = Math.max(0, toInt(maxNeighbors, 10))
  const allNpcs = Array.isArray(npcs) ? npcs.filter(n => n && typeof n === 'object') : []

  const categories = codexList(codex.list)
    .map(item => {
      const type = toInt(item.codex_type ?? item.type ?? item.id)
      const c = toInt(item.cur ?? item.current)
      const t = toInt(item.total)
      return {
        type,
        name: CODEX_NAMES[type] || String(item.name || '其他'),
        tone: CODEX_TONES[type] || '#c0a06a',
        cur: fmt(c),
        total: fmt(t),
        ratio: t > 0 ? Math.min(100, Math.round(c / t * 1000) / 10) : 0,
      }
    })
    .sort((a, b) => a.type - b.type)

  const assets = cardAssets()
  const neighbors = allNpcs.slice(0, limit).map(n => {
    const name = String(n.name || '友邻')
    // 头像优先级：本地官方素材包 > 接口返回的立绘地址 > 名字首字兜底
    return {
      name,
      initial: name.charAt(0),
      favor: toInt(n.favor),
      icon: safeAssetUrl(npcPortrait(name)) || safeAssetUrl(n.icon) || npcFallback(name),
    }
  })

  const nickname = String(role.nickname || role.nick_name || '星布谷地旅人')

  return {
    uid: String(uid || ''),
    nickname,
    initial: nickname.charAt(0),
    avatar: safeAssetUrl(images.avatar) || safeAssetUrl(role.avatar) || '',
    cardArt: safeAssetUrl(images.cardArt) || safeAssetUrl(background) || '',
    img: assets,
    pluginLabel: getPluginMeta().label,
    yunzaiLabel: getYunzaiMeta().label,
    versionLine: versionLine(),
    galaxyText: galaxy ? (galaxy.endsWith('星系') ? galaxy : `${galaxy}星系`) : '星系待定',
    landText: land ? (land.endsWith('星') ? land : `${land}星`) : '主星待定',
    galaxyType: toInt(role.galaxy_type, 1),
    days,
    treeLevel,
    houseScore: house == null || house === '' ? '-' : fmt(house),
    percentText,
    percent,
    ringDeg: Number((percent * 3.6).toFixed(2)),
    daysText: days ? fmt(days) : '-',
    daysUnit: days ? '天' : '',
    treeText: treeLevel ? fmt(treeLevel) : '-',
    treeUnit: treeLevel ? '级' : '',
    collected: fmt(cur),
    collectedTotal: fmt(total),
    codexScore: fmt(codex.codex_score ?? codex.most_recent_score ?? 0),
    categories,
    neighborTotal: allNpcs.length,
    neighborCount: allNpcs.length,
    neighbors,
    tip: total > 0 && cur >= total
      ? '种星人太棒啦，期待星海新的奇遇~'
      : '继续探索星海，解锁更多万象收藏吧~',
    updatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
  }
}

/** 渲染失败或没装渲染器时的纯文本名片 */
export function buildFallback(view) {
  const lines = [
    '【星布谷地 · 星球名片】',
    `${view.nickname}（UID ${view.uid}）`,
    `${view.galaxyText} ${view.landText}`.trim(),
    `已入住 ${view.days || '-'} 天 ｜ 露卡树 ${view.treeLevel || '-'} 级 ｜ 房屋评分 ${view.houseScore}`,
    `入住友邻 ${view.neighborTotal} 位${view.neighbors.length ? `：${view.neighbors.map(n => n.name).join('、')}${view.neighborTotal > view.neighbors.length ? ' 等' : ''}` : ''}`,
    `万象收藏 ${view.collected}/${view.collectedTotal}（${view.percentText}）｜ 收藏值 ${view.codexScore}`,
  ]
  if (view.categories.length) {
    lines.push('分类：' + view.categories.map(c => `${c.name} ${c.cur}/${c.total}`).join(' · '))
  }
  lines.push(`数据同步自米游社 · ${view.updatedAt}`)
  return lines.join('\n')
}
