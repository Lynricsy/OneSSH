import * as SelectPrimitive from '@radix-ui/react-select'
import { CaretDown, Check } from '@phosphor-icons/react'
import { cn } from '@/lib/cn'
import { inputClass } from './input'

export type SelectOption<T extends string | number> = { value: T; label: string }

/**
 * Radix Select 的受控封装：对外用真实值类型（number 主机 id 常见），
 * 内部转字符串——Radix 只接受 string，这层转换必须集中，否则各页面各写一遍容易漏。
 */
export function Select<T extends string | number>({
  value,
  onChange,
  options,
  placeholder = '请选择',
  className,
  disabled,
  id,
  invalid,
}: {
  value: T | undefined
  onChange: (value: T) => void
  options: SelectOption<T>[]
  placeholder?: string
  className?: string
  disabled?: boolean
  id?: string
  invalid?: boolean
}) {
  const isNumeric = options.length > 0 && typeof options[0].value === 'number'
  return (
    <SelectPrimitive.Root
      value={value == null ? undefined : String(value)}
      onValueChange={(v) => onChange((isNumeric ? Number(v) : v) as T)}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-invalid={invalid || undefined}
        className={cn(
          inputClass,
          'inline-flex items-center justify-between gap-2 text-left data-[placeholder]:text-faint [&>span:first-child]:truncate',
          invalid ? 'border-danger' : 'border-border-strong',
          className,
        )}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon>
          <CaretDown size={14} className="shrink-0 text-muted" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-border bg-surface p-1 shadow-pop"
        >
          <SelectPrimitive.Viewport>
            {options.map((o) => (
              <SelectPrimitive.Item
                key={String(o.value)}
                value={String(o.value)}
                className="relative flex h-8 cursor-default items-center rounded-md pr-8 pl-2 text-sm text-text outline-none select-none data-[highlighted]:bg-surface-2"
              >
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2">
                  <Check size={14} className="text-accent" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
            {options.length === 0 && <p className="px-2 py-1.5 text-sm text-muted">暂无选项</p>}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
