import * as PopoverPrimitive from '@radix-ui/react-popover'
import { CaretDown, MagnifyingGlass, Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import { cn } from '@/lib/cn'
import { Badge } from './badge'
import { Button } from './button'
import { Checkbox } from './checkbox'
import { Input, inputClass } from './input'

export type MultiSelectOption<T extends string | number> = { value: T; label: string }

/** 触发器里最多平铺几个 chip，其余折成「+N」——多选不该把筛选栏撑高 */
const MAX_VISIBLE_CHIPS = 2

/** 搜索词命中片段高亮，与审计页工具名的等宽语境一致，由调用方决定是否套 mono */
function Highlight({ text, query }: { text: string; query: string }) {
  const i = text.toLowerCase().indexOf(query.toLowerCase())
  if (!query || i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-sm bg-accent-soft px-px text-accent">
        {text.slice(i, i + query.length)}
      </mark>
      {text.slice(i + query.length)}
    </>
  )
}

/**
 * 多选 + 搜索的受控封装，外观对齐 Select。
 * 值类型与 Select 一样开放 string | number（主机 id 是 number、工具名是 string）。
 * 优化点：触发器固定高度（超出折成 +N）、已选置顶、回车直接勾选首个匹配项、一键清空。
 */
export function MultiSelect<T extends string | number>({
  value,
  onChange,
  options,
  placeholder = '选择主机',
  searchPlaceholder = '搜索…',
  emptyText = '无可选项',
  invalid,
  id,
  maxSelected,
  onCreateOption,
  createText = (q) => `创建标签「${q}」`,
  'aria-label': ariaLabel,
}: {
  value: T[]
  onChange: (value: T[]) => void
  options: MultiSelectOption<T>[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  invalid?: boolean
  maxSelected?: number
  id?: string
  /** 传入即开启「创建新选项」：搜索词与现有 label 无完全匹配（大小写不敏感）时露出创建行 */
  onCreateOption?: (label: string) => void
  /** 创建行文案，默认面向标签场景；其它场景按需覆盖 */
  createText?: (query: string) => string
  'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const toggle = (v: T) => {
    if (!value.includes(v) && maxSelected != null && value.length >= maxSelected) return
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  }
  const labelOf = (v: T) => options.find((o) => o.value === v)?.label ?? String(v)

  const q = query.trim()
  // 已选置顶：长列表里勾选后不用滚回去确认，再次打开也能一眼看到当前选择
  const visible = options
    .filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(value.includes(b.value)) - Number(value.includes(a.value)))

  // 与现有 label 完全相同（忽略大小写）时不提供创建，避免造出肉眼难分的重复项
  const canCreate =
    Boolean(q) &&
    onCreateOption != null &&
    !options.some((o) => o.label.toLowerCase() === q.toLowerCase())
  const create = () => {
    if (!canCreate) return
    onCreateOption(q)
    setQuery('')
  }

  const shown = value.slice(0, MAX_VISIBLE_CHIPS)
  const rest = value.length - shown.length

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <PopoverPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        // chip 被截断时靠 title 补全，触发器里不再塞第二层控件
        title={value.length > 0 ? value.map(labelOf).join('、') : undefined}
        onKeyDown={(e) => {
          // 关闭态下 Backspace/Delete 摘掉最后一项：chip 上的伪按钮（span[role=button]）
          // 是嵌在触发器里的嵌套控件，键盘根本够不着，改由触发器自身承担快捷移除，
          // 完整的增删仍在弹层里的 checkbox 与「清空」上
          if (!open && (e.key === 'Backspace' || e.key === 'Delete') && value.length > 0) {
            e.preventDefault()
            onChange(value.slice(0, -1))
          }
        }}
        className={cn(
          inputClass,
          'flex items-center justify-between gap-2 overflow-hidden text-left',
          invalid ? 'border-danger' : 'border-border-strong',
        )}
      >
        {value.length === 0 ? (
          <span className="min-w-0 flex-1 truncate text-faint">{placeholder}</span>
        ) : (
          // flex-1 + overflow-hidden 把 chips 约束在 caret 左侧；chip 允许收缩截断，
          // 否则两个长名字会越过 caret 被 overflow 裁掉（看起来像被下拉图标遮住）
          <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {shown.map((v) => (
              <Badge key={String(v)} className="min-w-0 max-w-36">
                <span className="truncate">{labelOf(v)}</span>
              </Badge>
            ))}
            {rest > 0 && (
              <Badge className="shrink-0">
                +{rest}
              </Badge>
            )}
          </span>
        )}
        <CaretDown size={14} className="shrink-0 text-muted" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          className="z-50 flex max-h-72 w-[var(--radix-popover-trigger-width)] min-w-56 flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-pop"
        >
          <div className="border-b border-border p-1.5">
            <Input
              autoFocus
              prefix={<MagnifyingGlass />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !q) return
                // 有搜索词时回车直接勾选首个匹配项，全程不需要碰鼠标
                if (visible.length > 0) {
                  e.preventDefault()
                  toggle(visible[0].value)
                } else if (canCreate) {
                  // 没有可勾选的匹配项时，回车退一步触发创建，与点击创建行等效
                  e.preventDefault()
                  create()
                }
              }}
              placeholder={searchPlaceholder}
              className="h-7"
            />
          </div>
          <div className="flex-1 overflow-y-auto p-1">
            {visible.length === 0 && (
              <p className="px-2 py-1.5 text-sm text-muted">
                {q ? `没有匹配「${q}」的选项` : emptyText}
              </p>
            )}
            {visible.map((o) => {
              const disabled =
                !value.includes(o.value) && maxSelected != null && value.length >= maxSelected
              return (
                <label
                  key={String(o.value)}
                  className={cn(
                    'flex h-8 items-center gap-2 rounded-md px-2 text-sm text-text',
                    disabled ? 'cursor-not-allowed opacity-50' : 'cursor-default hover:bg-surface-2',
                  )}
                >
                  <Checkbox
                    checked={value.includes(o.value)}
                    disabled={disabled}
                    onCheckedChange={() => toggle(o.value)}
                  />
                  <span className="truncate">
                    <Highlight text={o.label} query={q} />
                  </span>
                </label>
              )
            })}
            {canCreate && (
              // 创建行与选项行同款排版，只把前置的 checkbox 换成 Plus，行为差异一眼可辨
              <Button type="button" variant="ghost" size="sm" onClick={create} className="h-8 w-full justify-start gap-2 px-2 text-sm text-text">
                <Plus size={14} className="shrink-0 text-accent" />
                <span className="truncate">{createText(q)}</span>
              </Button>
            )}
          </div>
          {value.length > 0 && (
            <div className="flex items-center justify-between border-t border-border py-1 pr-1 pl-3">
              <span className="text-xs text-muted">
                已选 {value.length} 项{maxSelected != null && ` · 最多 ${maxSelected} 项`}
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])} className="hover:text-danger">
                清空
              </Button>
            </div>
          )}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
