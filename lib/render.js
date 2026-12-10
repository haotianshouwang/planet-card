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

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const pluginName = path.basename(pluginPath)

/** 三张图共用一个渲染入口，模板名按用途区分 */
export const TEMPLATES = {
  card: 'card/index.html',
  help: 'card/help.html',
  notice: 'card/notice.html',
}

const OPTS = { retType: 'base64' }

/** 云崽各版本渲染器入口，按新旧顺序尝试 */
const CANDIDATES = [
  '../../../component/public/renderer.js',
  '../../../lib/components/renderer.js',
  '../../../lib/renderer/renderer.js',
]

function isRenderable(value) {
  return !!value && typeof value.render === 'function'
}

/**
 * 把导出的模块「变成」可用的渲染函数。
 * 云崽历史上出现过三种形态，这里逐个兼容：
 *   1. 类实例方法：new Renderer(e).render(tpl, data, cfg)   ← Miao-Yunzai 旧核心
 *   2. 静态方法：Renderer.render(plugin, tpl, data, cfg)
 *   3. 默认导出的对象本身带 render
 */
async function invoke(mod, e, template, data) {
  const exported = mod?.default ?? mod?.Renderer ?? mod
  const attempts = []

  if (isRenderable(exported) && !exported.prototype?.render) {
    attempts.push(() => exported.render(template, data, OPTS))
    attempts.push(() => exported.render(pluginName, template, data, OPTS))
  }

  if (typeof exported === 'function') {
    if (typeof exported.render === 'function') {
      attempts.push(() => exported.render(template, data, OPTS))
      attempts.push(() => exported.render(pluginName, template, data, OPTS))
    }
    if (exported.prototype && typeof exported.prototype.render === 'function') {
      attempts.push(() => new exported(e).render(template, data, OPTS))
      attempts.push(() => new exported(e).render(pluginName, template, data, OPTS))
    }
  }

  const errors = []
  for (const run of attempts) {
    try {
      const out = await run()
      if (out) return out
    } catch (err) {
      errors.push(err)
    }
  }
  if (errors.length) throw errors[errors.length - 1]
  return null
}

/**
 * 通用渲染：优先云崽新核心的 e.runtime.render，其次兼容旧核心的渲染器模块。
 * 全部不可用时返回 null，由调用方回退纯文本。
 */
export async function renderTemplate(e, template, data) {
  const errors = []

  if (typeof e?.runtime?.render === 'function') {
    try {
      const out = await e.runtime.render(pluginName, template, data, OPTS)
      if (out) return out
    } catch (err) {
      errors.push(err)
    }
  }

  for (const candidate of CANDIDATES) {
    try {
      const mod = await import(candidate)
      const out = await invoke(mod, e, template, data)
      if (out) return out
    } catch (err) {
      errors.push(err)
    }
  }

  if (errors.length && typeof logger !== 'undefined') {
    logger.debug?.(`[星布谷地] 渲染器不可用：${errors[errors.length - 1]?.message || errors[errors.length - 1]}`)
  }
  return null
}

/** 渲染名片图片 */
export async function renderCard(e, data) {
  return renderTemplate(e, TEMPLATES.card, data)
}

/** 渲染帮助图 */
export async function renderHelp(e, data) {
  return renderTemplate(e, TEMPLATES.help, data)
}

/** 渲染通用结果卡（状态 / 绑定结果 / 解绑结果） */
export async function renderNotice(e, data) {
  return renderTemplate(e, TEMPLATES.notice, data)
}

/**
 * 出图并发送。渲染器不可用时回退成一句话，
 * 保证在没装渲染器的旧核心上也不会整条指令哑掉。
 */
export async function replyRendered(ctx, render, data, fallback) {
  let img = null
  try {
    img = await render(ctx.e, data)
  } catch (err) {
    if (typeof logger !== 'undefined') {
      logger.warn(`[星布谷地] 出图失败，回退文字：${err?.message || err}`)
    }
  }
  await ctx.reply(img || fallback)
  return true
}
