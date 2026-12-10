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
const botRoot = path.resolve(pluginPath, '../..')

function readPkg(file) {
  try {
    if (!fs.existsSync(file)) return null
    const json = JSON.parse(fs.readFileSync(file, 'utf8'))
    return json && typeof json === 'object' ? json : null
  } catch {
    return null
  }
}

function cap(str) {
  const s = String(str || '').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''
}

/** 插件自身信息：planet-card v1.1.1 */
export function getPluginMeta() {
  const pkg = readPkg(path.join(pluginPath, 'package.json')) || {}
  return {
    name: pkg.name || 'planet-card',
    version: pkg.version || '1.0.0',
    label: `${pkg.name || 'planet-card'} v${pkg.version || '1.0.0'}`,
  }
}

const NAME_MAP = {
  'miao-yunzai': 'Miao-Yunzai',
  'trss-yunzai': 'TRSS-Yunzai',
  'yunzai-bot': 'Yunzai-Bot',
  'yunzai': 'Yunzai',
  'miao': 'Miao-Yunzai',
}

/**
 * 云崽本体信息：优先读机器人根目录 package.json。
 * 不同分支的 name 不一样（miao-yunzai / trss-yunzai / Yunzai-Bot），原样展示更利于排障。
 */
export function getYunzaiMeta() {
  const pkg = readPkg(path.join(botRoot, 'package.json')) || {}
  const rawName = String(pkg.name || '').toLowerCase()
  const name = NAME_MAP[rawName] || (rawName ? cap(rawName) : 'Yunzai-Bot')
  const version = String(pkg.version || '')
  return {
    name,
    version,
    label: version ? `${name} v${version}` : name,
  }
}

/** 名片页脚 / 帮助文案里统一展示的版本行 */
export function versionLine() {
  const plugin = getPluginMeta()
  const yunzai = getYunzaiMeta()
  return `${plugin.label} · ${yunzai.label}`
}
