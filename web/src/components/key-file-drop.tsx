import { useRef, useState } from 'react'
import { CloudArrowUp, FileLock, LockKey, WarningCircle, X } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/cn'
import {
  algorithmLabel,
  formatFileSize,
  readKeyFile,
  type LoadedKeyFile,
} from '@/lib/ssh-key-file'

/**
 * 私钥文件投放区：点击选择或直接拖入。只在浏览器内读取文本做预检，
 * 不会自行上传——调用方决定什么时候把内容交给 /keys 接口。
 */
export function KeyFileDrop({
  file,
  onLoad,
  onClear,
  className,
}: {
  file: LoadedKeyFile | null
  onLoad: (file: LoadedKeyFile) => void
  onClear?: () => void
  className?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const accept = async (picked: File | undefined) => {
    if (!picked) return
    try {
      onLoad(await readKeyFile(picked))
    } catch (error) {
      toast.error((error as Error).message)
    }
  }

  const picker = (
    <input
      ref={inputRef}
      type="file"
      className="hidden"
      // 私钥文件通常没有扩展名（id_ed25519），accept 一旦收窄反而选不到
      onChange={(event) => {
        void accept(event.target.files?.[0])
        event.target.value = ''
      }}
    />
  )

  const dropHandlers = {
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault()
      setDragging(true)
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault()
      setDragging(false)
      void accept(event.dataTransfer.files?.[0])
    },
  }

  if (file) {
    const { info } = file
    const algorithm = algorithmLabel(info.algorithm)
    return (
      <div
        {...dropHandlers}
        className={cn(
          'flex items-center gap-3 rounded-md border px-3 py-2 transition-colors duration-100',
          info.problem ? 'border-danger bg-danger-soft' : 'border-border bg-surface',
          dragging && 'border-accent bg-accent-soft',
          className,
        )}
      >
        {picker}
        {info.problem ? (
          <WarningCircle size={20} className="shrink-0 text-danger" />
        ) : (
          <FileLock size={20} className="shrink-0 text-accent" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-xs font-medium text-text">{file.fileName}</p>
          {info.problem ? (
            <p className="mt-0.5 text-xs text-danger">{info.problem}</p>
          ) : (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
              <span>{formatFileSize(file.size)}</span>
              {algorithm && (
                <>
                  <span className="text-faint">·</span>
                  <span>{algorithm}</span>
                </>
              )}
              <span className="text-faint">·</span>
              {info.encrypted ? (
                <span className="inline-flex items-center gap-1 text-warning">
                  <LockKey size={14} />
                  受口令保护
                </span>
              ) : (
                <span className="text-success">无口令</span>
              )}
            </p>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => inputRef.current?.click()}>
          更换
        </Button>
        {onClear && (
          <Button type="button" variant="ghost" size="icon-xs" className="shrink-0" aria-label="移除文件" onClick={onClear}>
            <X size={14} />
          </Button>
        )}
      </div>
    )
  }

  return (
    <button
      type="button"
      {...dropHandlers}
      onClick={() => inputRef.current?.click()}
      className={cn(
        'flex w-full flex-col items-center justify-center gap-1.5 rounded-md border border-dashed px-4 py-5 text-center transition-colors duration-100',
        dragging ? 'border-accent bg-accent-soft' : 'border-border-strong bg-bg hover:bg-surface-2',
        className,
      )}
    >
      {picker}
      <CloudArrowUp size={20} className="text-accent" />
      <span className="text-sm font-medium text-text">
        拖入私钥文件，或 <span className="text-accent">点击选择</span>
      </span>
      <span className="text-xs text-muted">
        支持 OpenSSH / PEM（id_ed25519、id_rsa、*.pem），不超过 64 KiB
      </span>
    </button>
  )
}
