import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretLeft,
  CaretRight,
  DownloadSimple,
  FloppyDisk,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  TextAlignLeft,
  WarningCircle,
  X,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { fileUrl, fsApi, triggerDownload, type FsEntry } from '@/api/fs'
import type { ApiError } from '@/api/client'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { DialogShell } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Kbd } from '@/components/ui/kbd'
import { Panel } from '@/components/ui/panel'
import { Select } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/cn'
import { formatMtime, formatSize, iconOf, kindOf, LANGUAGES, languageOf } from '@/lib/file-types'
import { watchFrameActivity } from '@/lib/idle-lock'

const CodeEditor = lazy(() => import('./code-editor').then((m) => ({ default: m.CodeEditor })))

/** 编辑器里的 Esc 留给搜索框等内部组件，关闭交给按钮与未保存确认 */
const shellContentProps = {
  onEscapeKeyDown: (event: KeyboardEvent) => {
    if ((event.target as HTMLElement)?.closest?.('.cm-editor')) event.preventDefault()
  },
}

/**
 * 查看器外壳：近全屏的对话框。不做进出动画：关闭时内容随 target 立即卸载，
 * 若保留淡出会闪出一个空白大框。
 */
function Shell({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: React.ReactNode; label: string }) {
  return (
    <DialogShell
      open={open}
      onOpenChange={(o) => !o && onClose()}
      label={label}
      animate={false}
      contentProps={shellContentProps}
      className="fixed inset-3 z-50 flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-dialog md:inset-6"
    >
      {children}
    </DialogShell>
  )
}

/** 查看器底部状态栏：与文件面板同款 */
const statusBarClass =
  'flex h-7 shrink-0 items-center gap-x-4 overflow-hidden border-t border-border bg-bg px-3 font-mono text-xs whitespace-nowrap text-muted'

/* ── 文本编辑器 ── */

export type EditorTarget = { hostId: number; hostName: string; entry: FsEntry } | null

export function FileEditor({ target, onClose, onSaved }: { target: EditorTarget; onClose: () => void; onSaved: (hostId: number) => void }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [binary, setBinary] = useState(false)
  const [content, setContent] = useState('')
  const [original, setOriginal] = useState('')
  const [sha, setSha] = useState('')
  const [meta, setMeta] = useState({ size: 0, mtime: 0, perm: '' })
  const [language, setLanguage] = useState('text')
  const [wrap, setWrap] = useState(() => localStorage.getItem('onessh-editor-wrap') === '1')
  const [saving, setSaving] = useState(false)
  const [cursor, setCursor] = useState({ line: 1, col: 1 })
  const [confirmClose, setConfirmClose] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [forceText, setForceText] = useState(false)
  const dirty = content !== original
  // 只有成功加载、内容确有改动、且不是未经确认的二进制文件时才允许写回；按钮与 Ctrl+S 共用
  const canSave = !loading && !error && dirty && !(binary && !forceText)
  // 读取请求序号：target 切换或重新加载后，丢弃旧请求的响应，避免把别的文件内容写进编辑器
  const requestSeq = useRef(0)

  const load = useCallback(async () => {
    if (!target) return
    const seq = ++requestSeq.current
    setLoading(true)
    setError('')
    try {
      const res = await fsApi.read(target.hostId, target.entry.path)
      if (seq !== requestSeq.current) return
      setBinary(res.binary)
      setContent(res.content ?? '')
      setOriginal(res.content ?? '')
      setSha(res.sha256)
      setMeta({ size: res.size, mtime: res.mtime, perm: res.perm })
    } catch (e) {
      if (seq === requestSeq.current) setError((e as Error).message)
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [target])

  useEffect(() => {
    if (!target) {
      requestSeq.current++
      return
    }
    setLanguage(languageOf(target.entry.name))
    setForceText(false)
    setConflict(false)
    void load()
  }, [target, load])

  useEffect(() => localStorage.setItem('onessh-editor-wrap', wrap ? '1' : '0'), [wrap])

  useEffect(() => {
    if (!dirty) return
    const guard = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])

  const save = useCallback(
    async (force = false) => {
      if (!target || saving || !canSave) return
      const seq = requestSeq.current
      setSaving(true)
      try {
        const res = await fsApi.write(target.hostId, target.entry.path, content, force ? undefined : sha)
        // 保存期间切换了文件或重新加载：写入已完成，但不再用旧内容覆盖当前编辑器状态
        if (seq === requestSeq.current) {
          setOriginal(content)
          setSha(res.sha256)
          setMeta((m) => ({ ...m, size: res.size, mtime: res.mtime }))
          setConflict(false)
        }
        toast.success(`已保存 ${target.entry.name}`)
        onSaved(target.hostId)
      } catch (e) {
        if ((e as ApiError).status === 409) {
          if (seq === requestSeq.current) setConflict(true)
        } else toast.error((e as Error).message)
      } finally {
        setSaving(false)
      }
    },
    [target, content, sha, saving, canSave, onSaved],
  )

  // Ctrl+S 在窗口层捕获：既不依赖编辑器是否获得焦点，也能拦住浏览器自己的「另存为网页」
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    if (!target) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault()
        event.stopPropagation()
        void saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [target])

  const requestClose = () => (dirty ? setConfirmClose(true) : onClose())
  const onCursor = useCallback((line: number, col: number) => setCursor({ line, col }), [])
  const { icon: Glyph, className: glyphClass } = target ? iconOf(target.entry.name, false) : { icon: X, className: '' }
  const lines = useMemo(() => (content ? content.split('\n').length : 0), [content])

  return (
    <Shell open={target != null} onClose={requestClose} label={target?.entry.name ?? '编辑文件'}>
      {target && (
        <>
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
            <Glyph size={20} className={cn('shrink-0', glyphClass)} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 truncate text-sm font-semibold text-text">
                {target.entry.name}
                {dirty && <span className="size-2 shrink-0 rounded-full bg-warning" title="有未保存的修改" />}
              </p>
              <p className="truncate font-mono text-xs text-muted">
                {target.hostName}:{target.entry.path}
              </p>
            </div>
            <Select className="h-7 w-36 text-xs" value={language} onChange={setLanguage} options={LANGUAGES} />
            <Button size="sm" variant={wrap ? 'outline' : 'ghost'} onClick={() => setWrap((w) => !w)} title="自动换行" aria-pressed={wrap}>
              <TextAlignLeft />
              换行
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => void load()} title="从服务器重新加载" aria-label="从服务器重新加载" disabled={loading}>
              <ArrowClockwise />
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => triggerDownload(fileUrl(target.hostId, target.entry.path), target.entry.name)} title="下载" aria-label="下载">
              <DownloadSimple />
            </Button>
            <Button size="sm" variant="primary" onClick={() => void save()} loading={saving} disabled={!canSave}>
              <FloppyDisk />
              保存
              <Kbd className="ml-1 border-transparent bg-accent-hover text-accent-fg">Ctrl S</Kbd>
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={requestClose} aria-label="关闭">
              <X />
            </Button>
          </div>
          {conflict && (
            <Alert
              tone="warning"
              className="shrink-0 rounded-none border-b border-border px-4"
              action={
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => void load()}>
                    放弃我的修改并重新加载
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => void save(true)} disabled={!canSave} loading={saving}>
                    仍然覆盖保存
                  </Button>
                </div>
              }
            >
              <p className="py-1">文件在你打开之后被修改过（可能是 Agent 或其他人）。</p>
            </Alert>
          )}
          <div className="relative min-h-0 flex-1">
            {loading ? (
              <div className="grid h-full place-items-center">
                <Spinner className="size-6 text-accent" />
              </div>
            ) : error ? (
              <EmptyState
                className="h-full"
                icon={<WarningCircle className="text-danger" />}
                title={error}
                action={
                  <Button variant="outline" onClick={() => triggerDownload(fileUrl(target.hostId, target.entry.path), target.entry.name)}>
                    下载文件
                  </Button>
                }
              />
            ) : binary && !forceText ? (
              <EmptyState
                className="h-full"
                title="这看起来是一个二进制文件"
                description="在线编辑可能会损坏它，建议下载后用专门的工具处理。"
                action={
                  <Button variant="outline" onClick={() => triggerDownload(fileUrl(target.hostId, target.entry.path), target.entry.name)}>
                    下载
                  </Button>
                }
              />
            ) : (
              <Suspense fallback={<div className="grid h-full place-items-center"><Spinner className="size-6 text-accent" /></div>}>
                <CodeEditor value={content} onChange={setContent} language={language} wrap={wrap} onCursor={onCursor} />
              </Suspense>
            )}
          </div>
          <div className={statusBarClass}>
            <span>
              行 {cursor.line}，列 {cursor.col}
            </span>
            <span>{lines} 行</span>
            <span>{formatSize(new Blob([content]).size)}</span>
            <span>权限 {meta.perm}</span>
            <span>修改于 {formatMtime(meta.mtime)}</span>
            <span className="ml-auto">UTF-8 · Ctrl+F 搜索 · Ctrl+H 替换</span>
          </div>
          <ConfirmDialog
            open={confirmClose}
            onOpenChange={setConfirmClose}
            title="放弃未保存的修改？"
            description={`${target.entry.name} 有修改还没保存，关闭后会丢失。`}
            confirmText="放弃修改"
            danger
            onConfirm={() => {
              setOriginal(content)
              onClose()
            }}
          />
        </>
      )}
    </Shell>
  )
}

/* ── 媒体预览：图片 / 视频 / 音频 / PDF，左右键切换同目录文件 ── */

export type PreviewTarget = { hostId: number; hostName: string; entry: FsEntry; siblings: FsEntry[] } | null

export const isPreviewable = (entry: FsEntry) => ['image', 'video', 'audio', 'pdf'].includes(kindOf(entry.name, entry.directory))

export function FilePreview({ target, onClose, onEdit }: { target: PreviewTarget; onClose: () => void; onEdit: (entry: FsEntry) => void }) {
  const [index, setIndex] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(true)
  const list = useMemo(() => target?.siblings.filter(isPreviewable) ?? [], [target])

  useEffect(() => {
    if (!target) return
    setIndex(Math.max(0, list.findIndex((e) => e.path === target.entry.path)))
    setZoom(1)
    setFit(true)
  }, [target, list])

  const entry = list[index]
  const go = useCallback((delta: number) => {
    if (list.length < 2) return
    setIndex((i) => (i + delta + list.length) % list.length)
    setZoom(1)
  }, [list.length])

  useEffect(() => {
    if (!target) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') go(1)
      else if (event.key === 'ArrowLeft') go(-1)
      else if (event.key === '+' || event.key === '=') setZoom((z) => Math.min(8, z * 1.25))
      else if (event.key === '-') setZoom((z) => Math.max(0.1, z / 1.25))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [target, go])

  if (!target || !entry) return <Shell open={false} onClose={onClose} label="预览">{null}</Shell>
  const kind = kindOf(entry.name)
  const src = fileUrl(target.hostId, entry.path, true)

  return (
    <Shell open onClose={onClose} label={entry.name}>
      <div className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-text">{entry.name}</p>
          <p className="truncate text-xs text-muted">
            {target.hostName} · {formatSize(entry.size)} · {formatMtime(entry.mtime)}
            {list.length > 1 && ` · ${index + 1} / ${list.length}`}
          </p>
        </div>
        {kind === 'image' && (
          <>
            <Button size="icon-sm" variant="ghost" onClick={() => setZoom((z) => Math.max(0.1, z / 1.25))} aria-label="缩小">
              <MagnifyingGlassMinus />
            </Button>
            <span className="w-12 text-center text-xs text-muted">{Math.round(zoom * 100)}%</span>
            <Button size="icon-sm" variant="ghost" onClick={() => setZoom((z) => Math.min(8, z * 1.25))} aria-label="放大">
              <MagnifyingGlassPlus />
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => setFit((f) => !f)} aria-label="适应窗口" title={fit ? '原始尺寸' : '适应窗口'}>
              {fit ? <ArrowsOutSimple /> : <ArrowsInSimple />}
            </Button>
            {entry.name.toLowerCase().endsWith('.svg') && (
              <Button size="sm" variant="ghost" onClick={() => onEdit(entry)}>
                编辑源码
              </Button>
            )}
          </>
        )}
        <Button size="sm" variant="outline" onClick={() => triggerDownload(fileUrl(target.hostId, entry.path), entry.name)}>
          <DownloadSimple />
          下载
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="关闭">
          <X />
        </Button>
      </div>
      <div className={cn('relative flex min-h-0 flex-1 items-center justify-center overflow-auto', kind === 'image' ? 'checkerboard' : kind === 'video' ? 'bg-term-bg' : 'bg-bg')}>
        {kind === 'image' && (
          <img
            key={entry.path}
            src={src}
            alt={entry.name}
            className={cn('select-none', fit && zoom === 1 && 'max-h-full max-w-full object-contain')}
            style={!fit || zoom !== 1 ? { transform: `scale(${zoom})`, transformOrigin: 'center' } : undefined}
            draggable={false}
          />
        )}
        {kind === 'video' && <video key={entry.path} src={src} controls autoPlay className="max-h-full max-w-full" />}
        {kind === 'audio' && (
          <Panel className="p-8 text-center">
            <p className="mb-4 text-base font-medium text-text">{entry.name}</p>
            <audio key={entry.path} src={src} controls autoPlay className="w-[420px] max-w-full" />
          </Panel>
        )}
        {kind === 'pdf' && <iframe key={entry.path} src={src} title={entry.name} className="h-full w-full border-0" onLoad={(e) => watchFrameActivity(e.currentTarget)} />}
        {list.length > 1 && (
          <>
            <Button size="icon" onClick={() => go(-1)} aria-label="上一个" className="absolute top-1/2 left-3 -translate-y-1/2">
              <CaretLeft />
            </Button>
            <Button size="icon" onClick={() => go(1)} aria-label="下一个" className="absolute top-1/2 right-3 -translate-y-1/2">
              <CaretRight />
            </Button>
          </>
        )}
      </div>
      {list.length > 1 && kind === 'image' && (
        <div className="flex shrink-0 gap-1.5 overflow-x-auto border-t border-border bg-bg p-2">
          {list.map((item, i) =>
            kindOf(item.name) === 'image' ? (
              <button key={item.path} type="button" onClick={() => setIndex(i)} className={cn('size-14 shrink-0 overflow-hidden rounded-md border bg-surface', i === index ? 'border-accent' : 'border-border opacity-70 hover:opacity-100')}>
                <img src={fileUrl(target.hostId, item.path, true)} alt="" loading="lazy" className="size-full object-cover" />
              </button>
            ) : null,
          )}
        </div>
      )}
    </Shell>
  )
}
