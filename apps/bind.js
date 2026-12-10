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
import { getRoles, MysApiError } from '../lib/api.js'
import { getBind, setBind, clearBind } from '../lib/storage.js'
import { getConfig, getYunzaiCookie, resolveYunzaiCookie, getYunzaiPublicCookies } from '../lib/config.js'
import { renderHelp, renderNotice, replyRendered } from '../lib/render.js'
import { buildHelpView, buildStatusView, buildBindView, buildUnbindView, buildHintView } from '../lib/views.js'
import { getPluginMeta, getYunzaiMeta } from '../lib/version.js'

const P = '(?:星布谷地|星卡)'

export class PlanetBind extends plugin {
  constructor() {
    super({
      name: '[星布谷地]账号绑定与帮助',
      dsc: '绑定星布谷地 UID，解绑与查看帮助',
      event: 'message',
      priority: 80,
      rule: [
        { reg: `^#?${P}(?:绑定)?uid\\s*(\\d{5,12})$`, fnc: 'bindUid' },
        { reg: `^#?${P}(?:解绑|删除绑定)$`, fnc: 'unbind' },
        { reg: `^#?${P}(?:状态|我的绑定|绑定信息)$`, fnc: 'status' },
        { reg: `^#?${P}(?:帮助|菜单|说明)$`, fnc: 'help' },
      ],
    })
  }

  /** 统一的出图：渲染成功就发图，渲染器缺失时回退成一句话，不至于哑掉 */
  async sendView(render, data, fallback) {
    return replyRendered(this, render, data, fallback)
  }

  /** 提示卡：出错、缺信息一律出图 */
  async hint({ title, subtitle = '', badge = '', badgeTone = 'warn', reason = '', rows = [], steps = [] }) {
    const view = buildHintView({
      title, subtitle, badge, badgeTone, reason, rows, steps, cfg: getConfig(),
    })
    return replyRendered(this, renderNotice, view, `${title}${reason ? `\n${reason}` : ''}`)
  }

  async bindUid() {
    const m = /(\d{5,12})/.exec(this.e.msg || '')
    const uid = m?.[1] || ''
    const qq = String(this.e.user_id || '')
    const own = getBind(qq) || {}
    // 登录态统一由云崽提供（原神 / 椰羊插件的扫码登录，或公共 CK），
    // 这里只借来校验角色，不在本机保存 Cookie。
    const cookie = await getYunzaiCookie(qq)
    let nickname = ''
    let regionText = ''
    let regionPatch = ''
    let note = ''

    if (cookie) {
      try {
        const roles = await getRoles(cookie)
        const hit = roles.find(r => String(r.game_uid) === uid)
        if (hit) {
          nickname = String(hit.nickname || '')
          regionText = String(hit.region_name || hit.region || '')
          regionPatch = String(hit.region || '')
        } else {
          note = '该 UID 不在当前登录态的角色列表中，查询时可能提示无权限'
        }
      } catch (err) {
        if (err instanceof MysApiError) note = `角色校验跳过：${err.message}`
      }
    }

    setBind(qq, {
      uid,
      ...(nickname ? { nickname } : {}),
      ...(regionPatch ? { region: regionPatch } : {}),
    })

    const cfg = getConfig()
    const view = buildBindView({
      uid,
      nickname,
      region: regionText || regionPatch || own.region,
      note,
      cfg,
    })
    // 渲染器不可用时的一句话兜底，保证老核心也不哑
    await this.sendView(renderNotice, view,
      `星布谷地 UID 已绑定：${uid}${note ? `\n提示：${note}` : ''}\n现在可以发送「#星布谷地卡片」查询。`)
    return true
  }

  async unbind() {
    const qq = String(this.e.user_id || '')
    const old = getBind(qq)
    const ok = clearBind(qq)
    const cfg = getConfig()
    const view = buildUnbindView({ uid: ok ? (old?.uid || '') : '', cfg })
    await this.sendView(renderNotice, view,
      ok
        ? `已解绑星布谷地账号（原 UID ${old?.uid || '未设置'}）。再绑定一次即可恢复查询。`
        : '当前没有绑定记录。')
    return true
  }

  async help() {
    const cfg = getConfig()
    const p = cfg.prefix || '#'
    const plugin = getPluginMeta()
    const view = buildHelpView(cfg)
    // 没装渲染器时的一句话兜底：至少让人知道怎么查
    const fallback = [
      `【星布谷地查询插件 · ${plugin.label}】`,
      `运行环境：${getYunzaiMeta().label}`,
      '',
      `星球名片     ${p}星布谷地卡片`,
      `指定 UID     ${p}星卡 <UID>`,
      `绑定 UID     ${p}星布谷地绑定uid <UID>`,
      `绑定状态     ${p}星布谷地状态`,
      `解除绑定     ${p}星布谷地解绑`,
      `刷新数据     ${p}星布谷地刷新`,
    ].join('\n')
    await this.sendView(renderHelp, view, fallback)
    return true
  }

  /** 查看当前绑定状态；登录态只说「有没有」，不说是哪一份 */
  async status() {
    const qq = String(this.e.user_id || '')
    const bind = getBind(qq) || {}
    const detail = await resolveYunzaiCookie(qq)
    const publicCks = getYunzaiPublicCookies()
    const cfg = getConfig()

    const view = buildStatusView({
      uid: bind.uid,
      region: bind.region,
      nickname: bind.nickname,
      hasLogin: !!detail.cookie || publicCks.length > 0,
      cfg,
    })

    const fallback = [
      '【星布谷地绑定状态】',
      `UID：${bind.uid || '未绑定'}`,
      `区服：${bind.region || 'prod_gf_cn'}`,
      `登录态：${detail.cookie || publicCks.length ? '可用' : '未找到'}`,
    ].join('\n')
    await this.sendView(renderNotice, view, fallback)
    return true
  }
}
