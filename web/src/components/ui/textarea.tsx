import { forwardRef } from 'react'
import { cn } from '@/lib/cn'

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, invalid, ...props },
  ref,
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        'w-full resize-y rounded-md border bg-surface px-2.5 py-2 font-mono text-xs leading-5 text-text',
        'placeholder:text-faint transition-colors duration-100 hover:border-muted focus-visible:outline-offset-0',
        'disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:text-lg',
        invalid ? 'border-danger' : 'border-border-strong',
        className,
      )}
      {...props}
    />
  )
})
