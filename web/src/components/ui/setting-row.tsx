import { cn } from '@/lib/cn'
import { Label } from './label'

/** 设置行：左侧标签与说明，右侧控件（开关、分段、按钮）；framed 用于表单里单独成框 */
export function SettingRow({
  label,
  description,
  htmlFor,
  control,
  framed,
  className,
}: {
  label: string
  description?: React.ReactNode
  htmlFor?: string
  control: React.ReactNode
  framed?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-4',
        framed ? 'rounded-md border border-border px-3 py-2.5' : 'py-3',
        className,
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <Label htmlFor={htmlFor}>{label}</Label>
        {description && <p className="text-xs text-muted">{description}</p>}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}
