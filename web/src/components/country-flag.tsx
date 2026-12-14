import { cn } from '@/lib/cn'
import { countryName, flagUrl } from '@/lib/countries'

/** Windows 不渲染国旗 emoji，统一用 SVG；找不到国旗时退回两位代码 */
export function CountryFlag({ code, className }: { code?: string | null; className?: string }) {
  const url = flagUrl(code)
  const label = countryName(code)
  if (!url) {
    return (
      <span title={label} className={cn('shrink-0 font-mono text-2xs text-faint', className)}>
        {code ? code.toUpperCase() : '?'}
      </span>
    )
  }
  return (
    <img
      src={url}
      alt={label}
      title={label}
      loading="lazy"
      className={cn('inline-block h-3 w-4 shrink-0 rounded-sm object-cover ring-1 ring-border', className)}
    />
  )
}
