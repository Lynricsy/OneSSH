import { forwardRef } from 'react'
import { cn } from '@/lib/cn'

export type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'prefix'> & {
  /** 左侧图标槽（14px） */
  prefix?: React.ReactNode
  /** 右侧槽：显示/隐藏密码之类的小按钮 */
  suffix?: React.ReactNode
  invalid?: boolean
}

/** 输入类控件共用外观：Select、MultiSelect 的触发器也引用它 */
export const inputClass =
  'h-8 w-full rounded-md border bg-surface px-2.5 text-sm text-text placeholder:text-faint transition-colors duration-100 ' +
  'hover:border-muted focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:text-lg'

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, prefix, suffix, invalid, ...props },
  ref,
) {
  const field = (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        inputClass,
        invalid ? 'border-danger' : 'border-border-strong',
        prefix && 'pl-8',
        suffix && 'pr-8',
        className,
      )}
      {...props}
    />
  )
  if (!prefix && !suffix) return field
  return (
    <div className="relative">
      {prefix && (
        <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint [&>svg]:size-3.5">
          {prefix}
        </span>
      )}
      {field}
      {suffix && <span className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center">{suffix}</span>}
    </div>
  )
})
