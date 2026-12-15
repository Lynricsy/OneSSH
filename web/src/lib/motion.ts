import type { Transition } from 'motion/react'

/** 浮层缓动：对话框与菜单类淡入 + 轻微放大 */
export const overlayEase = [0.23, 1, 0.32, 1] as const
export const popIn: Transition = { duration: 0.14, ease: overlayEase }
export const popOut: Transition = { duration: 0.1, ease: overlayEase }
/** 抽屉滑入 */
export const sheetSlide: Transition = { duration: 0.22, ease: [0.32, 0.72, 0, 1] }
