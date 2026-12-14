import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { forwardRef } from 'react'
import { cn } from '@/lib/cn'

/** 菜单外观常量：下拉菜单与文件页右键菜单共用 */
export const menuContentClass = 'z-50 min-w-40 rounded-lg border border-border bg-surface p-1 shadow-pop'
// hover / focus-visible 给原生 button 实现的菜单（文件页右键菜单）用，Radix 项靠 data-highlighted
export const menuItemClass =
  'flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-sm select-none outline-none hover:bg-surface-2 focus-visible:bg-surface-2 data-[highlighted]:bg-surface-2'
export const menuSeparatorClass = 'my-1 h-px bg-border'

export const DropdownMenu = DropdownMenuPrimitive.Root
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger

export const DropdownMenuContent = forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>
>(function DropdownMenuContent({ className, sideOffset = 4, ...props }, ref) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        ref={ref}
        sideOffset={sideOffset}
        className={cn(menuContentClass, className)}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  )
})

export const DropdownMenuItem = forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & { danger?: boolean }
>(function DropdownMenuItem({ className, danger, ...props }, ref) {
  return (
    <DropdownMenuPrimitive.Item
      ref={ref}
      className={cn(menuItemClass, danger ? 'text-danger' : 'text-text', className)}
      {...props}
    />
  )
})

export const DropdownMenuSeparator = () => <DropdownMenuPrimitive.Separator className={menuSeparatorClass} />

export const DropdownMenuLabel = ({ children }: { children: React.ReactNode }) => (
  <DropdownMenuPrimitive.Label className="px-2 py-1 text-xs text-faint">{children}</DropdownMenuPrimitive.Label>
)
