import { List, MagnifyingGlass } from '@phosphor-icons/react'
import { LogoTile } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'

/** 窄屏（<lg）顶部 48px 条：导航抽屉入口、品牌与搜索 */
export function MobileBar({ onOpenNav, onOpenSearch }: { onOpenNav: () => void; onOpenSearch: () => void }) {
  return (
    <div className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface px-2 lg:hidden">
      <Button variant="ghost" size="icon" aria-label="打开导航" onClick={onOpenNav}>
        <List />
      </Button>
      <span className="flex items-center gap-2">
        <LogoTile className="size-6" />
        <span className="text-sm font-semibold text-text">OneSSH</span>
      </span>
      <Button variant="ghost" size="icon" aria-label="搜索" className="ml-auto" onClick={onOpenSearch}>
        <MagnifyingGlass />
      </Button>
    </div>
  )
}
