#!/usr/bin/env node
// 设计守卫：扫描 src/**/*.{ts,tsx}，禁止脱离设计令牌的写法。
// 用法：node scripts/check-design.mjs（npm run check:design；build 前自动执行）
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const srcDir = join(root, 'src')

const PALETTE = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black'
const TOKENS = 'bg|surface|surface-2|border|border-strong|text|muted|faint|accent|accent-hover|accent-fg|success|warning|danger|info'
const ICON_SIZES = new Set([14, 16, 20])

/**
 * 每条规则：id、说明、test(line, file) → 命中片段数组（空数组即未命中）。
 * file 为相对 src 的 POSIX 路径。
 */
const regexRule = (id, desc, patterns, exempt = () => false) => ({
  id,
  desc,
  test(line, file) {
    if (exempt(file)) return []
    const hits = []
    for (const re of patterns) for (const m of line.matchAll(re)) hits.push(m[0])
    return hits
  },
})

const RULES = [
  regexRule('R1', '任意或越界圆角', [
    /rounded(-[a-z]{1,2})?-\[[^\]]*\]/g,
    /\brounded(-[a-z]{1,2})?-(xs|xl|2xl|3xl|4xl)\b/g,
    /\brounded(?=["'`\s])/g,
  ]),
  regexRule('R2', '任意字号', [/text-\[[0-9.]+(px|rem)\]/g]),
  regexRule('R3', '非令牌阴影', [/shadow-\[[^\]]*\]/g, /\bshadow-(xs|sm|md|lg|xl|2xl|card)\b/g]),
  regexRule(
    'R4',
    '硬编码 hex 颜色',
    [/(?<=["'`(:\s])#[0-9a-fA-F]{3,8}\b/g],
    (file) => file === 'lib/terminal-manager.ts' || file === 'lib/theme.tsx',
  ),
  regexRule('R5', 'Tailwind 原生色板类', [
    // 只认色板写法（bg-red-500 / bg-white），不误伤 bg-neutral-soft 这类令牌
    new RegExp(`\\b(text|bg|border|ring|outline|fill|stroke|divide|from|to|via|decoration|caret|accent)-(${PALETTE})(?:-\\d{2,3})?(?![\\w-])`, 'g'),
  ]),
  {
    id: 'R6',
    desc: '渐变',
    test(line, file) {
      const hits = [...line.matchAll(/bg-linear-|bg-gradient-|gradient\(/g)].map((m) => m[0])
      if (file !== 'components/brand/logo.tsx') hits.push(...[...line.matchAll(/<(linearGradient|radialGradient)\b/g)].map((m) => m[0]))
      return hits
    },
  },
  regexRule('R7', '第二强调色', [/accent-2/g]),
  regexRule('R8', '全大写或字距', [/\buppercase\b|\btracking-[\w-]+/g]),
  regexRule('R9', 'transition-all', [/transition-all/g]),
  regexRule('R10', 'backdrop-blur', [/backdrop-blur[\w-]*/g]),
  {
    id: 'R11',
    desc: '装饰性动画',
    test(line, file) {
      const hits = [...line.matchAll(/animate-ping/g)].map((m) => m[0])
      if (file !== 'components/ui/skeleton.tsx') hits.push(...[...line.matchAll(/animate-pulse/g)].map((m) => m[0]))
      return hits
    },
  },
  {
    id: 'R12',
    desc: '非 regular 图标字重',
    test(line, file) {
      const hits = [...line.matchAll(/weight="(thin|light|fill|duotone)"/g)].map((m) => m[0])
      if (file !== 'components/ui/checkbox.tsx') hits.push(...[...line.matchAll(/weight="bold"/g)].map((m) => m[0]))
      return hits
    },
  },
  {
    id: 'R13',
    desc: '图标尺寸只允许 14 / 16 / 20',
    test(line) {
      return [...line.matchAll(/\bsize=\{(\d+)\}/g)].filter((m) => !ICON_SIZES.has(Number(m[1]))).map((m) => m[0])
    },
  },
  regexRule('R14', '令牌色上的透明度修饰', [
    new RegExp(`\\b(bg|text|border|ring|outline|fill|stroke|divide)-(${TOKENS})/[\\w.\\[\\]]+`, 'g'),
  ]),
  regexRule('R15', '自定义焦点样式', [/focus:outline-none|focus:ring-[\w-]+|focus-visible:ring-[\w-]+/g]),
]

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.(ts|tsx)$/.test(name)) out.push(full)
  }
  return out
}

const files = walk(srcDir).sort()
const violations = []

for (const full of files) {
  const file = relative(srcDir, full).split(sep).join('/')
  const lines = readFileSync(full, 'utf8').split('\n')
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      for (const hit of rule.test(line, file)) violations.push({ file, line: i + 1, rule: rule.id, desc: rule.desc, hit })
    }
  })
}

for (const v of violations) console.log(`src/${v.file}:${v.line} ${v.rule} ${v.desc}  ${v.hit}`)
console.log(`design guard: ${violations.length} violations`)
process.exit(violations.length ? 1 : 0)
