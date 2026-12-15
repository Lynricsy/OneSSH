import { Check, Copy } from '@phosphor-icons/react'
import { useState } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/cn'
import { copyText } from '@/lib/clipboard'
import { Button } from './button'

export function Code({
  children,
  copyable,
  className,
  title,
}: {
  children: string
  copyable?: boolean
  className?: string
  title?: string
}) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (!(await copyText(children))) {
      toast.error('复制失败，请手动选择文本')
      return
    }
    setCopied(true)
    toast.success('已复制')
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5', className)}>
      <code className="truncate font-mono text-xs text-muted" title={title ?? children}>
        {children}
      </code>
      {copyable && (
        <Button variant="ghost" size="icon-xs" onClick={() => void copy()} aria-label="复制" className="shrink-0">
          {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
        </Button>
      )}
    </span>
  )
}
