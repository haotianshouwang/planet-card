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

import { cardAssets } from './assets.js'
import { getPluginMeta, versionLine } from './version.js'

const P = cfg => cfg?.prefix || '#'

function base(view) {
  return {
    img: cardAssets(),
    pluginLabel: getPluginMeta().label,
    versionLine: versionLine(),
    ...view,
  }
}

/**
 * 帮助图。
 * 指令清单是数据、不是文案：以后加指令只改这里，模板不用动。
 */
export function buildHelpView(cfg = {}) {
  const p = P(cfg)
  const groups = [
    {
      title: '名片查询',
      note: '查自己 / 查别人 / 指定 UID',
      items: [
        { head: p, body: '星布谷地卡片', tag: '最常用', desc: '查看自己的星球名片：入住天数、露卡树、友邻、万象收藏' },
        { head: p, body: '星卡 <UID>', desc: '临时查指定 UID，不用绑定' },
        { head: p, body: '星布谷地卡片 @某人', desc: '查群友的名片，对方需要先绑定 UID' },
        { head: p, body: '星布谷地刷新', desc: '跳过缓存，重新拉取一次最新数据' },
      ],
    },
    {
      title: '账号绑定',
      note: '只绑游戏 UID，登录态由云崽统一提供',
      items: [
        { head: p, body: '星布谷地绑定uid <UID>', desc: '绑定星布谷地 UID；有登录态时会顺带校验角色' },
        { head: p, body: '星布谷地状态', desc: '查看当前 UID、区服与登录态是否就绪' },
        { head: p, body: '星布谷地解绑', desc: '删除本机的绑定记录' },
      ],
    },
  ]

  const cmdCount = groups.reduce((n, g) => n + g.items.length, 0)
  const cacheSeconds = cfg.cacheSeconds ?? 180

  return base({
    groups,
    cmdCount,
    groupCount: groups.length,
    cacheSeconds,
  })
}

/**
 * 绑定状态卡。
 * 只回答「UID 绑了没、登录态有没有」，不展示用的是哪一份登录态。
 */
export function buildStatusView({ uid = '', region = '', nickname = '', hasLogin = false, cfg = {} } = {}) {
  const p = P(cfg)
  const rows = [
    { k: '星布谷地 UID', v: uid || '未绑定', tone: uid ? 'ok' : 'warn' },
    { k: '区服', v: region || 'prod_gf_cn', tone: 'mono' },
    { k: '登录态', v: hasLogin ? '已就绪' : '未找到', tone: hasLogin ? 'ok' : 'warn' },
  ]
  if (nickname) rows.splice(1, 0, { k: '角色名', v: nickname })

  const ready = !!uid && hasLogin
  const badge = !uid ? '还没绑定' : ready ? '可以查询' : '缺登录态'
  const lines = []
  if (!uid) {
    lines.push({ text: `先发「${p}星布谷地绑定uid <UID>」绑定游戏 UID`, tone: '' })
  }
  if (uid && !hasLogin) {
    lines.push({ text: '在云崽里「#扫码登录」登录米游社账号，本插件会自动复用', tone: 'warn' })
    lines.push({ text: '或让主人在 plugins/genshin/config/mys.pubCk.yaml 配置公共 CK', tone: '' })
  }
  if (ready) {
    lines.push({ text: `现在可以发「${p}星布谷地卡片」直接查了`, tone: 'ok' })
  }

  return base({
    title: '绑定状态',
    subtitle: nickname ? `${nickname} · ${uid}` : '这台机器上属于你的星布谷地账号',
    badge,
    badgeTone: ready ? '' : (uid ? 'warn' : 'plain'),
    blocks: [{ title: '账号', note: '本机记录', rows }],
    linesTitle: '下一步',
    lines,
    footNote: '登录态由云崽统一提供 · 本插件不保存也不展示',
  })
}

/** 绑定结果卡 */
export function buildBindView({ uid, nickname, region, note, cfg = {} } = {}) {
  const p = P(cfg)
  const rows = []
  if (uid) rows.push({ k: '星布谷地 UID', v: uid, tone: 'ok' })
  if (nickname) rows.push({ k: '角色名', v: nickname })
  if (region) rows.push({ k: '区服', v: region, tone: 'mono' })

  const lines = []
  if (note) lines.push({ text: note, tone: 'warn' })
  lines.push({ text: `发「${p}星布谷地卡片」查看名片`, tone: 'ok' })
  lines.push({ text: `想看当前绑定情况发「${p}星布谷地状态」`, tone: '' })

  return base({
    title: 'UID 绑定成功',
    subtitle: '之后查名片不用再带参数了',
    badge: '已保存到本机',
    badgeTone: '',
    blocks: [{ title: '绑定信息', note: '仅保存在本机', rows }],
    linesTitle: '接下来',
    lines,
    footNote: '只记录游戏 UID · 登录态由云崽统一提供',
  })
}

/**
 * 通用提示卡：查不出来、没登录态、没绑定……一律出图，不回裸文字。
 * reason 是错误原因，steps 是「照着做就能解决」的动作清单。
 */
export function buildHintView({
  title = '需要处理一下',
  subtitle = '',
  badge = '',
  badgeTone = 'warn',
  reason = '',
  rows = [],
  steps = [],
  footNote = '数据同步自米游社 · 仅供参考',
  cfg = {},
} = {}) {
  const p = P(cfg)
  const blocks = []
  const keyRows = [...rows]
  if (reason) keyRows.unshift({ k: '原因', v: reason, tone: 'warn' })
  if (keyRows.length) blocks.push({ title: '当前情况', note: '', rows: keyRows })

  const lines = steps.map(text => ({ text, tone: '' }))
  if (!steps.length) {
    lines.push({ text: `发「${p}星布谷地状态」查看当前绑定情况`, tone: '' })
  }

  return base({
    title,
    subtitle,
    badge,
    badgeTone,
    blocks,
    linesTitle: '怎么处理',
    lines,
    footNote,
  })
}

/** 解绑结果卡 */
export function buildUnbindView({ uid, cfg = {} } = {}) {
  const p = P(cfg)
  return base({
    title: uid ? '已解除绑定' : '没有绑定记录',
    subtitle: uid ? `原来绑的 UID 是 ${uid}` : '这台机器上还没有你的星布谷地记录',
    badge: uid ? '已删除' : '无需操作',
    badgeTone: uid ? '' : 'plain',
    blocks: uid ? [{ title: '已删除', rows: [{ k: '星布谷地 UID', v: uid, tone: 'mono' }] }] : [],
    linesTitle: '想继续用时',
    lines: [{ text: `发「${p}星布谷地绑定uid <UID>」重新绑定即可`, tone: '' }],
    footNote: '解绑只删除本机记录，不影响米游社账号',
  })
}

/** 刷新结果卡 */
export function buildRefreshView({ uid, nickname, cfg = {} } = {}) {
  const p = P(cfg)
  const rows = [{ k: '星布谷地 UID', v: String(uid || ''), tone: 'ok' }]
  if (nickname) rows.push({ k: '角色名', v: nickname })
  rows.push({ k: '拉取时间', v: new Date().toLocaleString('zh-CN', { hour12: false }), tone: 'mono' })

  return base({
    title: '数据已刷新',
    subtitle: '缓存已跳过，下面是刚拉到的这份',
    badge: '最新',
    badgeTone: '',
    blocks: [{ title: '本次拉取', note: '已写入缓存', rows }],
    linesTitle: '下一步',
    lines: [{ text: `发「${p}星布谷地卡片」查看刷新后的名片`, tone: 'ok' }],
    footNote: '数据同步自米游社 · 仅供参考',
  })
}
