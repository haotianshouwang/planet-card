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

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../resources/card/img')
const cache = new Map()

/** 图片转 data URI：渲染器无论跑在本地还是远端浏览器，都能拿到素材 */
function load(name) {
  if (cache.has(name)) return cache.get(name)
  const file = path.join(dir, name)
  let uri = ''
  try {
    if (fs.existsSync(file)) {
      const type = /\.jpe?g$/i.test(name) ? 'image/jpeg' : 'image/png'
      uri = `data:${type};base64,${fs.readFileSync(file).toString('base64')}`
    }
  } catch {
    uri = ''
  }
  cache.set(name, uri)
  return uri
}

/** 名片用到的官方素材（星布谷地 logo、纸张纹理、表情包贴纸） */
export function cardAssets() {
  return {
    logo: load('logo.png'),
    paper: load('paper.png'),
    stickers: [load('sticker-1.png'), load('sticker-2.png'), load('sticker-3.png'), load('sticker-4.png')],
  }
}

// ---- 友邻头像 ----

const npcDir = path.join(dir, 'npc')
let npcIndex = null

/**
 * 扫描 resources/card/img/npc/，建立「角色名 → data URI」索引（只扫一次）。
 * 文件名统一用 ASCII（npc-01.png…），中文名靠 manifest.json 映射，
 * 这样打包成 zip 后在各种系统解压都不会变成乱码。
 * 额外支持直接丢入「角色名.png」的文件，无需改清单。
 */
function npcMap() {
  if (npcIndex) return npcIndex
  const map = new Map()
  try {
    if (fs.existsSync(npcDir)) {
      const files = fs.readdirSync(npcDir)
      const manifestFile = path.join(npcDir, 'manifest.json')
      const claimed = new Set()
      if (fs.existsSync(manifestFile)) {
        try {
          const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
          for (const [name, file] of Object.entries(manifest)) {
            if (typeof file !== 'string' || !file) continue
            claimed.add(file)
            map.set(name, load(path.join('npc', file)))
          }
        } catch {
          // 清单损坏时退回按文件名匹配
        }
      }
      for (const file of files) {
        if (!/\.png$/i.test(file) || claimed.has(file)) continue
        const name = file.replace(/\.png$/i, '')
        if (!map.has(name)) map.set(name, load(path.join('npc', file)))
      }
    }
  } catch {
    // 目录缺失或不可读时静默降级到首字头像
  }
  npcIndex = map
  return map
}

/**
 * 按角色名取官方头像。接口只返回 npc 的名字与好感度、没有立绘地址，
 * 所以用本地素材包兜底；名字带后缀（如「云果（种植家）」）也能匹配。
 */
export function npcPortrait(name) {
  const key = String(name || '').trim()
  if (!key) return ''
  const map = npcMap()
  const hit = map.get(key)
  if (hit) return hit
  for (const [k, uri] of map) {
    if (key.includes(k) || k.includes(key)) return uri
  }
  return ''
}

const PALETTE = [
  ['#f6d7a3', '#e0ab63'], ['#cfe3d0', '#93bf9b'], ['#e8d0e4', '#c39ac0'],
  ['#d5ddf1', '#9aaad6'], ['#f3d4c4', '#d79f83'], ['#e9e2bd', '#c8b96f'],
  ['#cfe6e8', '#94c2c8'], ['#ecd6c0', '#c9a682'],
]

/** 素材包里没有的角色（后续版本新增 NPC 等）：用名字首字生成同款色块头像 */
export function npcFallback(name) {
  const text = String(name || '').trim()
  if (!text) return ''
  let hash = 0
  for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)) % 9973
  const [from, to] = PALETTE[hash % PALETTE.length]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 112 112">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
<rect width="112" height="112" rx="56" fill="url(#g)"/>
<text x="56" y="72" font-size="46" font-family="Microsoft YaHei,PingFang SC,sans-serif" font-weight="700" fill="#fffaf0" fill-opacity=".92" text-anchor="middle">${text.charAt(0)}</text>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** 素材包收录了哪些角色，供调试与文档使用 */
export function listNpcPortraits() {
  return [...npcMap().keys()]
}
