import { Check, Copy } from '@phosphor-icons/react'
import { useState } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/cn'
import { copyText } from '@/lib/clipboard'
import { Button } from './button'

/**
 * 原文块：命令、配置片段、日志这类需要原样带走的内容。
 * tone=terminal 为深底（与 MCP 卡片的输出块同源）；clamp 限高滚动，免得超长内容撑开整页。
 */
export function CodeBlock({
  children,
  label,
  copy = true,
  tone = 'surface',
  clamp,
  wrap = true,
  codeRef,
  className,
  preClassName,
}: {
  children: string
  label?: string
  copy?: boolean
  tone?: 'surface' | 'terminal'
  clamp?: boolean
  wrap?: boolean
  codeRef?: React.Ref<HTMLElement>
  className?: string
  /** 额外的 pre 类，例如比 clamp 更矮的限高 */
  preClassName?: string
}) {
  const [copied, setCopied] = useState(false)
  const doCopy = async () => {
    if (!(await copyText(children))) {
      toast.error('复制失败，请手动选择文本')
      return
    }
    setCopied(true)
    toast.success('已复制')
    window.setTimeout(() => setCopied(false), 1600)
  }
  const copyButton = copy && (
    <Button variant="ghost" size="icon-xs" aria-label={`复制${label ?? ''}`} title="复制" onClick={() => void doCopy()}>
      {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
    </Button>
  )
  return (
    <div className={cn('min-w-0', className)}>
      {(label || copy) && (
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-xs text-muted">{label}</span>
          {copyButton}
        </div>
      )}
      <pre
        className={cn(
          'rounded-md px-3 py-2 font-mono text-xs leading-5',
          tone === 'surface' ? 'border border-border bg-bg text-text' : 'bg-term-bg text-term-fg',
          clamp && 'max-h-56 overflow-auto',
          wrap ? 'break-all whitespace-pre-wrap' : 'overflow-x-auto whitespace-pre',
          preClassName,
        )}
      >
        <code ref={codeRef}>{children}</code>
      </pre>
    </div>
  )
}
