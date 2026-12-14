import type { Icon } from '@phosphor-icons/react'
import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileCss,
  FileDoc,
  FileHtml,
  FileImage,
  FileJs,
  FileLock,
  FilePdf,
  FilePy,
  FileSql,
  FileText,
  FileTs,
  FileVideo,
  FileXls,
  Folder,
  FolderSimpleUser,
  Gear,
  LinkSimple,
  TerminalWindow,
} from '@phosphor-icons/react'

export type FileKind = 'dir' | 'image' | 'video' | 'audio' | 'pdf' | 'archive' | 'text' | 'binary'

const ext = (name: string) => {
  const lower = name.toLowerCase()
  for (const multi of ['.tar.gz', '.tar.xz', '.tar.bz2', '.tar.zst']) if (lower.endsWith(multi)) return multi.slice(1)
  const i = lower.lastIndexOf('.')
  return i > 0 ? lower.slice(i + 1) : ''
}

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg', 'avif'])
const VIDEO = new Set(['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv'])
const AUDIO = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus'])
const ARCHIVE = new Set(['zip', 'tar', 'gz', 'tgz', 'tar.gz', 'tar.xz', 'txz', 'tar.bz2', 'tbz2', 'tar.zst', '7z', 'rar', 'xz', 'bz2', 'zst'])
export const EXTRACTABLE = new Set(['zip', 'tar', 'gz', 'tgz', 'tar.gz', 'tar.xz', 'txz', 'tar.bz2', 'tbz2', 'tar.zst', '7z'])
const BINARY = new Set(['exe', 'dll', 'so', 'o', 'a', 'bin', 'iso', 'img', 'deb', 'rpm', 'apk', 'jar', 'class', 'pyc', 'db', 'sqlite', 'woff', 'woff2', 'ttf', 'otf', 'docx', 'xlsx', 'pptx'])

export function kindOf(name: string, directory = false): FileKind {
  if (directory) return 'dir'
  const e = ext(name)
  if (IMAGE.has(e)) return 'image'
  if (VIDEO.has(e)) return 'video'
  if (AUDIO.has(e)) return 'audio'
  if (e === 'pdf') return 'pdf'
  if (ARCHIVE.has(e)) return 'archive'
  if (BINARY.has(e)) return 'binary'
  return 'text'
}

export const isExtractable = (name: string) => EXTRACTABLE.has(ext(name))

// 用 Map 而不是普通对象：扩展名来自用户文件名，`x.constructor` 之类不能命中原型链上的属性
const ICONS = new Map<string, Icon>(Object.entries({
  js: FileJs,
  mjs: FileJs,
  cjs: FileJs,
  jsx: FileJs,
  ts: FileTs,
  tsx: FileTs,
  py: FilePy,
  html: FileHtml,
  htm: FileHtml,
  css: FileCss,
  scss: FileCss,
  sql: FileSql,
  md: FileText,
  txt: FileText,
  log: FileText,
  pdf: FilePdf,
  doc: FileDoc,
  docx: FileDoc,
  xls: FileXls,
  xlsx: FileXls,
  csv: FileXls,
  sh: TerminalWindow,
  bash: TerminalWindow,
  zsh: TerminalWindow,
  conf: Gear,
  cfg: Gear,
  ini: Gear,
  toml: Gear,
  yml: Gear,
  yaml: Gear,
  json: FileCode,
  go: FileCode,
  rs: FileCode,
  java: FileCode,
  php: FileCode,
  key: FileLock,
  pem: FileLock,
  pub: FileLock,
}))

/** 需要提醒注意的文件（密钥类）：与压缩包同用警告色 */
const SENSITIVE = new Set(['key', 'pem', 'pub'])

/**
 * 文件图标与语义色：目录强调色、符号链接信息色、压缩包与密钥警告色，其余中性。
 * 颜色以类名给出，跟随主题令牌。
 */
export function iconOf(name: string, directory: boolean, symlink = false): { icon: Icon; className: string } {
  if (directory) {
    const icon = /^(home|root)$/.test(name) ? FolderSimpleUser : Folder
    return { icon, className: symlink ? 'text-info' : 'text-accent' }
  }
  if (symlink) return { icon: LinkSimple, className: 'text-info' }
  const e = ext(name)
  const known = ICONS.get(e)
  if (known) return { icon: known, className: SENSITIVE.has(e) ? 'text-warning' : 'text-muted' }
  if (/^(dockerfile|makefile|\.env.*|\.bashrc|\.profile|\.zshrc|\.gitignore)$/i.test(name)) return { icon: Gear, className: 'text-muted' }
  switch (kindOf(name)) {
    case 'image':
      return { icon: FileImage, className: 'text-muted' }
    case 'video':
      return { icon: FileVideo, className: 'text-muted' }
    case 'audio':
      return { icon: FileAudio, className: 'text-muted' }
    case 'archive':
      return { icon: FileArchive, className: 'text-warning' }
    case 'text':
      return { icon: FileText, className: 'text-muted' }
    default:
      return { icon: File, className: 'text-muted' }
  }
}

/** 编辑器语言：按扩展名与常见文件名推断 */
export function languageOf(name: string): string {
  const lower = name.toLowerCase()
  if (lower === 'dockerfile' || lower.startsWith('dockerfile.')) return 'dockerfile'
  if (lower === 'nginx.conf' || lower.endsWith('.nginx') || /sites-(available|enabled)/.test(lower)) return 'nginx'
  if (/^\.(bashrc|bash_profile|profile|zshrc|bash_aliases)$/.test(lower)) return 'shell'
  if (lower.startsWith('.env')) return 'properties'
  const e = ext(name)
  const map = new Map(Object.entries({
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx',
    json: 'json', json5: 'json', py: 'python', yml: 'yaml', yaml: 'yaml', md: 'markdown', markdown: 'markdown',
    html: 'html', htm: 'html', vue: 'html', css: 'css', scss: 'css', less: 'css', sql: 'sql', xml: 'xml', svg: 'xml',
    go: 'go', sh: 'shell', bash: 'shell', zsh: 'shell', toml: 'toml', ini: 'properties', conf: 'nginx', cfg: 'properties',
    properties: 'properties', service: 'properties', lua: 'lua', rb: 'ruby', pl: 'perl', php: 'text', rs: 'rust',
    java: 'java', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', kt: 'kotlin', swift: 'swift', ps1: 'powershell',
  }))
  // php 编辑器暂无语法包，按纯文本打开，避免语言下拉框里出现无对应选项的值
  return map.get(e) ?? 'text'
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB']
  let v = bytes / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}

const dateFmt = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
export const formatMtime = (sec: number) => (sec ? dateFmt.format(sec * 1000) : '—')

/** 编辑器里可手动切换的语言 */
export const LANGUAGES: Array<{ value: string; label: string }> = [
  { value: 'text', label: '纯文本' },
  { value: 'shell', label: 'Shell' },
  { value: 'nginx', label: 'Nginx' },
  { value: 'yaml', label: 'YAML' },
  { value: 'json', label: 'JSON' },
  { value: 'toml', label: 'TOML' },
  { value: 'properties', label: 'INI / .env' },
  { value: 'dockerfile', label: 'Dockerfile' },
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'jsx', label: 'JSX' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'tsx', label: 'TSX' },
  { value: 'go', label: 'Go' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'sql', label: 'SQL' },
  { value: 'xml', label: 'XML' },
  { value: 'lua', label: 'Lua' },
  { value: 'rust', label: 'Rust' },
  { value: 'java', label: 'Java' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'swift', label: 'Swift' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'perl', label: 'Perl' },
  { value: 'powershell', label: 'PowerShell' },
]
