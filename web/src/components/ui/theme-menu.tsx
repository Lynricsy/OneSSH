import { Check, Desktop, Moon, Sun } from '@phosphor-icons/react'
import { useTheme, type ThemeMode } from '@/lib/theme'
import { Button } from './button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'

export const THEME_MODES: { value: ThemeMode; label: string; icon: React.ReactNode }[] = [
  { value: 'light', label: '浅色', icon: <Sun /> },
  { value: 'dark', label: '深色', icon: <Moon /> },
  { value: 'system', label: '跟随系统', icon: <Desktop /> },
]

/** 主题三选一的菜单项：账户菜单与独立页的主题菜单共用 */
export function ThemeMenuItems() {
  const { mode, setMode } = useTheme()
  return (
    <>
      {THEME_MODES.map((m) => (
        <DropdownMenuItem key={m.value} onSelect={() => setMode(m.value)}>
          <span className="text-muted">{m.icon}</span>
          <span className="flex-1">{m.label}</span>
          {mode === m.value && <Check size={14} className="text-accent" />}
        </DropdownMenuItem>
      ))}
    </>
  )
}

export function ThemeMenu() {
  const { resolved } = useTheme()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="切换主题">
          {resolved === 'dark' ? <Moon /> : <Sun />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <ThemeMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
