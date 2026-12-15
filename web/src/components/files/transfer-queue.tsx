import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowsLeftRight,
  CaretDown,
  CaretUp,
  CheckCircle,
  CloudArrowUp,
  Prohibit,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { fsApi, uploadWithProgress, type Conflict, type Transfer, type UploadHandle } from '@/api/fs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { formatSize } from '@/lib/file-types'

export type UploadTask = {
  id: string
  hostId: number
  hostName: string
  dest: string
  name: string
  size: number
  loaded: number
  status: 'queued' | 'uploading' | 'done' | 'failed' | 'cancelled'
  error?: string
  startedAt?: number
  handle?: UploadHandle
  file: File
  overwrite: boolean
}

const UPLOAD_CONCURRENCY = 3
let seq = 0

/*
 * 上传队列放在模块级而不是 FilesPage 的 state：离开 /files 再回来，排队中的上传继续执行、进度仍可见。
 * 最多 3 个并发，带进度、可取消；每完成一个刷新所在目录。
 */
let uploadTasks: UploadTask[] = []
const uploadListeners = new Set<() => void>()
// 上传完成后刷新目录缓存；由 useUploadQueue 注入（QueryClient 全局唯一，页面卸载后仍可用）
let onUploaded: ((hostId: number) => void) | null = null

function commitUploads(next: UploadTask[]) {
  uploadTasks = next
  for (const fn of uploadListeners) fn()
}

function patchUpload(id: string, update: Partial<UploadTask>) {
  commitUploads(uploadTasks.map((t) => (t.id === id ? { ...t, ...update } : t)))
}

function pumpUploads() {
  const running = uploadTasks.filter((t) => t.status === 'uploading').length
  const next = uploadTasks.filter((t) => t.status === 'queued').slice(0, Math.max(0, UPLOAD_CONCURRENCY - running))
  for (const task of next) {
    const handle = uploadWithProgress(task.hostId, task.dest, task.file, (loaded) => patchUpload(task.id, { loaded }), task.overwrite)
    patchUpload(task.id, { status: 'uploading', handle, startedAt: Date.now() })
    handle.promise
      .then(() => {
        patchUpload(task.id, { status: 'done', loaded: task.size })
        onUploaded?.(task.hostId)
      })
      .catch((error: Error) => {
        const cancelled = error.message === '已取消'
        patchUpload(task.id, { status: cancelled ? 'cancelled' : 'failed', error: error.message })
        if (!cancelled) toast.error(`上传 ${task.name} 失败：${error.message}`)
      })
      .finally(pumpUploads)
  }
}

function subscribeUploads(fn: () => void) {
  uploadListeners.add(fn)
  return () => {
    uploadListeners.delete(fn)
  }
}

function enqueueUploads(items: Array<{ hostId: number; hostName: string; dest: string; file: File; overwrite: boolean }>) {
  commitUploads([
    ...uploadTasks,
    ...items.map((item) => ({
      id: `up-${++seq}`,
      hostId: item.hostId,
      hostName: item.hostName,
      dest: item.dest,
      name: item.file.name,
      size: item.file.size,
      loaded: 0,
      status: 'queued' as const,
      file: item.file,
      overwrite: item.overwrite,
    })),
  ])
  pumpUploads()
}

function cancelUpload(id: string) {
  const task = uploadTasks.find((t) => t.id === id)
  if (!task) return
  if (task.status === 'uploading') task.handle?.abort()
  else if (task.status === 'queued') patchUpload(id, { status: 'cancelled' })
}

function clearFinishedUploads() {
  commitUploads(uploadTasks.filter((t) => t.status === 'queued' || t.status === 'uploading'))
}

export function useUploadQueue() {
  const qc = useQueryClient()
  useEffect(() => {
    onUploaded = (hostId) => void qc.invalidateQueries({ queryKey: ['fs', hostId] })
  }, [qc])
  const tasks = useSyncExternalStore(subscribeUploads, () => uploadTasks)
  return { tasks, enqueue: enqueueUploads, cancel: cancelUpload, clearFinished: clearFinishedUploads }
}

/** 服务端复制/移动任务：有任务在跑时每秒轮询，结束后刷新相关目录 */
export function useTransfers() {
  const qc = useQueryClient()
  const seen = useRef(new Map<string, string>())
  // 调用方关心的任务结束回调（例如剪切粘贴成功后才清空剪贴板），任务离开 running 时触发一次
  const finishers = useRef(new Map<string, (t: Transfer) => void>())
  const query = useQuery({
    queryKey: ['transfers'],
    queryFn: fsApi.transfers,
    refetchInterval: (q) => ((q.state.data as Transfer[] | undefined)?.some((t) => t.status === 'running') ? 1000 : 10_000),
  })

  useEffect(() => {
    for (const t of query.data ?? []) {
      const prev = seen.current.get(t.id)
      seen.current.set(t.id, t.status)
      if (prev === 'running' && t.status !== 'running') {
        void qc.invalidateQueries({ queryKey: ['fs', t.dst_host_id] })
        if (t.op === 'move' || t.src_host_id === t.dst_host_id) void qc.invalidateQueries({ queryKey: ['fs', t.src_host_id] })
        const verb = t.op === 'move' ? '移动' : '复制'
        if (t.status === 'done') toast.success(`${verb}完成：${t.done_files} 个文件 → ${t.dst_host}`)
        else if (t.status === 'partial') toast.warning(`${verb}部分完成：${t.errors.length} 项失败`)
        else if (t.status === 'failed') toast.error(`${verb}失败：${t.errors[0] ?? '未知错误'}`)
        finishers.current.get(t.id)?.(t)
        finishers.current.delete(t.id)
      }
    }
  }, [query.data, qc])

  const start = useCallback(
    async (
      body: { src_host_id: number; src_paths: string[]; dst_host_id: number; dst_dir: string; op: 'copy' | 'move'; conflict: Conflict },
      onFinish?: (t: Transfer) => void,
    ) => {
      try {
        const job = await fsApi.startTransfer(body)
        seen.current.set(job.id, 'running')
        if (onFinish) finishers.current.set(job.id, onFinish)
        qc.setQueryData<Transfer[]>(['transfers'], (old = []) => [job, ...old])
        void qc.invalidateQueries({ queryKey: ['transfers'] })
        return job
      } catch (error) {
        toast.error((error as Error).message)
        return undefined
      }
    },
    [qc],
  )

  const cancel = useCallback(
    async (id: string, remove = false) => {
      await fsApi.cancelTransfer(id, remove).catch((e: Error) => toast.error(e.message))
      void qc.invalidateQueries({ queryKey: ['transfers'] })
    },
    [qc],
  )

  return { transfers: query.data ?? [], start, cancel }
}

type ProgressTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral'

const speed = (bytes: number, startedAt?: number) => {
  if (!startedAt) return ''
  const secs = (Date.now() - startedAt) / 1000
  return secs > 0.5 ? `${formatSize(bytes / secs)}/s` : ''
}

/** 右下角浮动面板：上传与服务器间复制/移动统一展示 */
export function TransferPanel({
  uploads,
  transfers,
  onCancelUpload,
  onClearUploads,
  onCancelTransfer,
}: {
  uploads: UploadTask[]
  transfers: Transfer[]
  onCancelUpload: (id: string) => void
  onClearUploads: () => void
  onCancelTransfer: (id: string, remove?: boolean) => void
}) {
  const [open, setOpen] = useState(true)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const visibleTransfers = transfers.filter((t) => !dismissed.has(t.id) && (t.status === 'running' || Date.now() / 1000 - (t.finished_at ?? 0) < 600))
  const activeUploads = uploads.filter((u) => u.status === 'queued' || u.status === 'uploading').length
  const activeTransfers = visibleTransfers.filter((t) => t.status === 'running').length
  const active = activeUploads + activeTransfers
  const failed = uploads.filter((u) => u.status === 'failed').length + visibleTransfers.filter((t) => t.status === 'failed' || t.status === 'partial').length
  // 有新任务时展开；全部结束 4 秒后自动收起成一条，不再遮挡文件列表；有失败项时保持展开，避免错误被藏起来
  useEffect(() => {
    if (active > 0) {
      setOpen(true)
      return
    }
    if (failed > 0) return
    const timer = window.setTimeout(() => setOpen(false), 4000)
    return () => window.clearTimeout(timer)
  }, [active, failed])
  if (uploads.length === 0 && visibleTransfers.length === 0) return null

  return (
    <div className="fixed right-4 bottom-4 z-40 w-96 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-border bg-surface shadow-pop">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-10 w-full items-center gap-2 px-3 text-left transition-colors duration-100 hover:bg-bg focus-visible:-outline-offset-2"
      >
        <ArrowsLeftRight className="shrink-0 text-muted" />
        <span className="flex-1 truncate text-sm font-semibold text-text">
          传输队列
          <span className="ml-2 text-xs font-normal text-muted">
            {active > 0 ? `${active} 项进行中` : failed > 0 ? '' : '全部完成'}
            {failed > 0 && <span className="text-danger">{active > 0 ? ' · ' : ''}{failed} 项失败</span>}
          </span>
        </span>
        {open ? <CaretDown size={14} className="text-muted" /> : <CaretUp size={14} className="text-muted" />}
      </button>
      {open && (
        <ul className="max-h-[360px] divide-y divide-border overflow-y-auto border-t border-border">
          {visibleTransfers.map((t) => {
            const ratio = t.total_bytes ? t.done_bytes / t.total_bytes : t.total_files ? t.done_files / t.total_files : t.status === 'running' ? 0 : 1
            const tone: ProgressTone = t.status === 'failed' ? 'danger' : t.status === 'partial' ? 'warning' : t.status === 'cancelled' ? 'neutral' : 'accent'
            return (
              <li key={t.id} className="px-3 py-2">
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant={t.op === 'move' ? 'info' : 'default'}>{t.op === 'move' ? '移动' : '复制'}</Badge>
                  <span className="min-w-0 flex-1 truncate text-text">
                    {t.src_paths.length === 1 ? t.src_paths[0].split('/').pop() : `${t.src_paths.length} 项`}
                    <span className="text-muted"> · {t.src_host} → {t.dst_host}</span>
                  </span>
                  {t.status === 'running' ? (
                    <Button variant="ghost" size="icon-xs" title="取消" aria-label="取消" onClick={() => onCancelTransfer(t.id)} className="hover:text-danger">
                      <Prohibit size={14} />
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title="移除"
                      aria-label="移除"
                      onClick={() => {
                        setDismissed((s) => new Set(s).add(t.id))
                        onCancelTransfer(t.id, true)
                      }}
                    >
                      <X size={14} />
                    </Button>
                  )}
                </div>
                <Progress className="mt-1.5" value={ratio} tone={tone} />
                <p className="mt-1 flex justify-between gap-2 text-xs text-muted">
                  <span className="truncate" title={t.current || t.dst_dir}>
                    {t.status === 'running'
                      ? t.current
                        ? `正在处理 ${t.current.split('/').pop()}`
                        : '统计中…'
                      : t.status === 'done'
                        ? `完成 · ${t.done_files} 个文件${t.skipped ? ` · 跳过 ${t.skipped}` : ''}`
                        : t.status === 'cancelled'
                          ? '已取消'
                          : `${t.errors.length} 项失败：${t.errors[0] ?? ''}`}
                  </span>
                  <span className="shrink-0">
                    {t.total_bytes ? `${formatSize(t.done_bytes)} / ${formatSize(t.total_bytes)}` : `${t.done_files}/${t.total_files}`}
                  </span>
                </p>
              </li>
            )
          })}
          {uploads
            .slice()
            .reverse()
            .map((u) => {
              const tone: ProgressTone = u.status === 'failed' ? 'danger' : u.status === 'cancelled' ? 'neutral' : u.status === 'done' ? 'success' : 'accent'
              return (
                <li key={u.id} className="px-3 py-2">
                  <div className="flex items-center gap-2 text-xs">
                    {u.status === 'done' ? (
                      <CheckCircle size={14} className="shrink-0 text-success" />
                    ) : u.status === 'failed' ? (
                      <WarningCircle size={14} className="shrink-0 text-danger" />
                    ) : (
                      <CloudArrowUp size={14} className="shrink-0 text-accent" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-text" title={u.dest}>
                      {u.name}
                      <span className="text-muted"> → {u.hostName}</span>
                    </span>
                    {(u.status === 'uploading' || u.status === 'queued') && (
                      <Button variant="ghost" size="icon-xs" title="取消" aria-label="取消" onClick={() => onCancelUpload(u.id)} className="hover:text-danger">
                        <Prohibit size={14} />
                      </Button>
                    )}
                  </div>
                  <Progress className="mt-1.5" value={u.size ? u.loaded / u.size : u.status === 'done' ? 1 : 0} tone={tone} />
                  <p className="mt-1 flex justify-between gap-2 text-xs text-muted">
                    <span className="truncate">
                      {u.status === 'queued' ? '排队中' : u.status === 'uploading' ? speed(u.loaded, u.startedAt) || '上传中' : u.status === 'done' ? '已完成' : u.error}
                    </span>
                    <span className="shrink-0">
                      {formatSize(u.loaded)} / {formatSize(u.size)}
                    </span>
                  </p>
                </li>
              )
            })}
          {uploads.some((u) => u.status !== 'queued' && u.status !== 'uploading') && (
            <li className="flex justify-center px-3 py-1">
              <Button variant="ghost" size="sm" onClick={onClearUploads}>
                <Trash size={14} />
                清除已结束的上传
              </Button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
