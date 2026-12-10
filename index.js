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
import { stripStoredCookies } from './lib/storage.js'

const pluginPath = path.dirname(fileURLToPath(import.meta.url))
const appPath = path.join(pluginPath, 'apps')
const cfgDir = path.join(pluginPath, 'config')
const defDir = path.join(pluginPath, 'defSet')

// 首次运行时生成可编辑配置，不覆盖用户已有配置
if (!fs.existsSync(cfgDir)) fs.mkdirSync(cfgDir, { recursive: true })
const cfgFile = path.join(cfgDir, 'config.yaml')
const defFile = path.join(defDir, 'config.yaml')
if (!fs.existsSync(cfgFile) && fs.existsSync(defFile)) {
  fs.copyFileSync(defFile, cfgFile)
}

// 旧版本曾把 Cookie 存在本机 users.json 里；新版不再保存登录态，顺手抹掉
try {
  if (stripStoredCookies()) logger.info('已清理本机遗留的 Cookie 记录')
} catch {
  // 清理失败不影响插件加载
}

logger.info('*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*')
logger.info('星布谷地查询插件 planet-card 加载中')
logger.info('*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*-*')

const files = fs.existsSync(appPath)
  ? fs.readdirSync(appPath).filter(f => f.endsWith('.js'))
  : []

const settled = await Promise.allSettled(files.map(f => import(`./apps/${f}`)))
const apps = {}
files.forEach((file, i) => {
  const name = file.replace(/\.js$/, '')
  if (settled[i].status !== 'fulfilled') {
    logger.error(`[星布谷地] 载入模块 ${logger.red(name)} 失败`)
    logger.error(settled[i].reason)
    return
  }
  const mod = settled[i].value
  // 云崽 v3 由核心统一实例化插件类，这里只导出类本身；
  // 取模块里的第一个函数导出，避免辅助导出（常量/工具函数）被误当成插件
  const Klass = Object.keys(mod)
    .map(key => mod[key])
    .find(value => typeof value === 'function')
  if (Klass) apps[name] = Klass
})

export { apps }
