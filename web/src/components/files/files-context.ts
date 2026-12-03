import { createContext, useContext } from 'react'
import type { Host } from '@/api/types'
import type { FsEntry } from '@/api/fs'

export type Clip = { op: 'copy' | 'cut'; hostId: number; entries: FsEntry[]; from: string }

export type DroppedFile = { file: File; rel: string }
/** 拖入 / 选择的本地内容：files 为文件，emptyDirs 为不含任何文件的空目录（相对路径），需要在远端单独创建 */
export type Dropped = { files: DroppedFile[]; emptyDirs: string[] }

export type FilesActions = {
  hosts: Host[]
  hostById: (id: number) => Host | undefined
  showHidden: boolean
  setShowHidden: (v: boolean) => void
  clipboard: Clip | null
  setClipboard: (clip: Clip | null) => void
  paste: (dstHostId: number, dstDir: string) => void
  dropTransfer: (srcHostId: number, entries: FsEntry[], dstHostId: number, dstDir: string, op: 'copy' | 'move') => void
  upload: (hostId: number, dir: string, dropped: Dropped, existing: string[]) => void
  openEntry: (hostId: number, entry: FsEntry, siblings: FsEntry[]) => void
  editEntry: (hostId: number, entry: FsEntry) => void
  remove: (hostId: number, entries: FsEntry[]) => void
  rename: (hostId: number, entry: FsEntry) => void
  newItem: (hostId: number, dir: string, kind: 'dir' | 'file') => void
  chmod: (hostId: number, entries: FsEntry[]) => void
  compress: (hostId: number, dir: string, entries: FsEntry[]) => void
  extract: (hostId: number, entry: FsEntry) => void
  transferTo: (op: 'copy' | 'move', hostId: number, entries: FsEntry[], dir: string) => void
  download: (hostId: number, entries: FsEntry[]) => void
  properties: (hostId: number, entry: FsEntry) => void
  openTerminal: (hostId: number, dir: string) => void
  bookmarks: (hostId: number) => string[]
  toggleBookmark: (hostId: number, dir: string) => void
  rememberDir: (hostId: number, dir: string) => void
}

export const FilesContext = createContext<FilesActions | null>(null)

export function useFiles() {
  const ctx = useContext(FilesContext)
  if (!ctx) throw new Error('FilesContext missing')
  return ctx
}

export const DRAG_MIME = 'application/x-onessh-files'

/** 拖进来的本地文件 / 文件夹展开成 {file, 相对路径}，空目录单独列出；必须在 drop 事件同步阶段取出 entry */
export async function collectDropped(dt: DataTransfer): Promise<Dropped> {
  const roots: FileSystemEntry[] = []
  for (const item of Array.from(dt.items)) {
    const entry = item.kind === 'file' ? item.webkitGetAsEntry() : null
    if (entry) roots.push(entry)
  }
  if (roots.length === 0) return { files: Array.from(dt.files).map((file) => ({ file, rel: file.name })), emptyDirs: [] }
  const files: DroppedFile[] = []
  const emptyDirs: string[] = []
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail))
      files.push({ file, rel: prefix + entry.name })
      return
    }
    if (!entry.isDirectory) return
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    let children = 0
    // readEntries 每次最多返回 100 条，要循环到空为止
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail))
      if (batch.length === 0) break
      children += batch.length
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`)
    }
    // 只记录叶子空目录：上传文件时后端会自动创建父目录，空目录则按 parents 方式单独创建
    if (children === 0) emptyDirs.push(prefix + entry.name)
  }
  for (const root of roots) await walk(root, '')
  return { files, emptyDirs }
}
