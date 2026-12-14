#!/usr/bin/env node
// 设计守卫：扫描 src/**/*.{ts,tsx}，禁止脱离设计令牌的写法。
// 用法：node scripts/check-design.mjs [--list-legacy]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const srcDir = join(root, 'src')

/** 尚未迁移到新设计的文件：命中规则不计失败；迁移完一个就删一个 */
const LEGACY = [
  'app.tsx',
  'components/command-palette.tsx',
  'components/command-policy-fields.tsx',
  'components/command-run-detail.tsx',
  'components/copyable-block.tsx',
  'components/country-flag.tsx',
  'components/dashboard-geo.tsx',
  'components/files/context-menu.tsx',
  'components/files/file-dialogs.tsx',
  'components/files/file-pane.tsx',
  'components/files/file-viewer.tsx',
  'components/files/transfer-queue.tsx',
  'components/host-connection.tsx',
  'components/host-profile.tsx',
  'components/inline-key-upload.tsx',
  'components/key-file-drop.tsx',
  'components/layout/app-shell.tsx',
  'components/layout/sidebar.tsx',
  'components/layout/topbar.tsx',
  'components/location-cell.tsx',
  'components/mcp-connect-guide.tsx',
  'components/ui/alert-dialog.tsx',
  'components/ui/badge.tsx',
  'components/ui/button.tsx',
  'components/ui/card.tsx',
  'components/ui/checkbox.tsx',
  'components/ui/code.tsx',
  'components/ui/data-table.tsx',
  'components/ui/dialog.tsx',
  'components/ui/dropdown-menu.tsx',
  'components/ui/empty-state.tsx',
  'components/ui/field.tsx',
  'components/ui/input.tsx',
  'components/ui/label.tsx',
  'components/ui/multi-select.tsx',
  'components/ui/page-header.tsx',
  'components/ui/select.tsx',
  'components/ui/selection-bar.tsx',
  'components/ui/sheet.tsx',
  'components/ui/skeleton.tsx',
  'components/ui/stat-card.tsx',
  'components/ui/stat-strip.tsx',
  'components/ui/switch.tsx',
  'components/ui/textarea.tsx',
  'components/ui/tooltip.tsx',
  'components/world-map.tsx',
  'lib/file-types.ts',
  'lib/use-locations.ts',
  'pages/activity.tsx',
  'pages/dashboard.tsx',
  'pages/files.tsx',
  'pages/hosts.tsx',
  'pages/jobs.tsx',
  'pages/keys.tsx',
  'pages/login.tsx',
  'pages/map.tsx',
  'pages/memories.tsx',
  'pages/metrics.tsx',
  'pages/not-found.tsx',
  'pages/oauth-authorize.tsx',
  'pages/settings-runtime.tsx',
  'pages/settings.tsx',
  'pages/terminal.tsx',
  'pages/tokens.tsx',
]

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
    new RegExp(`\\b(text|bg|border|ring|outline|fill|stroke|divide|from|to|via|decoration|caret|accent)-(${PALETTE})\\b`, 'g'),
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
const hitFiles = new Set()

for (const full of files) {
  const file = relative(srcDir, full).split(sep).join('/')
  const lines = readFileSync(full, 'utf8').split('\n')
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      for (const hit of rule.test(line, file)) {
        hitFiles.add(file)
        violations.push({ file, line: i + 1, rule: rule.id, desc: rule.desc, hit })
      }
    }
  })
}

if (process.argv.includes('--list-legacy')) {
  for (const file of [...hitFiles].sort()) console.log(file)
  process.exit(0)
}

const legacy = new Set(LEGACY)
const failing = violations.filter((v) => !legacy.has(v.file))
for (const v of failing) console.log(`src/${v.file}:${v.line} ${v.rule} ${v.desc}  ${v.hit}`)
// 已从 LEGACY 移除却不存在的文件名属于脚本失修，同样报错
const stale = LEGACY.filter((f) => !files.some((full) => relative(srcDir, full).split(sep).join('/') === f))
for (const f of stale) console.log(`LEGACY 中的文件不存在：${f}`)
console.log(`design guard: ${failing.length} violations, ${legacy.size} legacy files`)
process.exit(failing.length || stale.length ? 1 : 0)
