import { forwardRef } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/cn'
import { Spinner } from './spinner'

const button = cva(
  'inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors duration-100 ' +
    'disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-fg hover:bg-accent-hover',
        outline: 'border border-border bg-surface text-text hover:bg-surface-2',
        ghost: 'text-muted hover:bg-surface-2 hover:text-text',
        danger: 'bg-danger text-danger-fg hover:opacity-90',
        link: 'h-auto px-0 text-accent underline-offset-2 hover:underline',
      },
      size: {
        sm: 'h-7 gap-1.5 px-2.5 text-xs',
        md: 'h-8 gap-1.5 px-3 text-sm',
        lg: 'h-10 gap-2 px-4 text-base',
        icon: 'size-8',
        'icon-sm': 'size-7',
        'icon-xs': 'size-6',
      },
    },
    compoundVariants: [
      // 链接按钮没有盒子：不论尺寸都不要高度与内边距
      { variant: 'link', className: 'h-auto px-0' },
    ],
    defaultVariants: { variant: 'outline', size: 'md' },
  },
)

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof button> & { loading?: boolean }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, loading, disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn(button({ variant, size }), className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Spinner className="size-3.5" />}
      {children}
    </button>
  )
})
