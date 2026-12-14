/** 页头：满幅、底部发丝线；标题是页面唯一的 h1 */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-2.5 md:px-6">
      {/* basis-40：按钮多时先整体换行，不把标题挤成省略号 */}
      <div className="min-w-0 flex-1 basis-40">
        <h1 className="truncate text-lg font-semibold text-text">{title}</h1>
        {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
