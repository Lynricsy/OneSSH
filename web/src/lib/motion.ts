import type { Transition, Variants } from 'motion/react'

/** 页面进场：轻微上浮淡入 */
export const pageVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } },
}

/** 列表/网格容器：子项 30ms 依次入场，仅首次挂载 */
export const staggerContainer: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.03 } },
}

export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } },
}

/** 弹层：spring 弹入，overlay 单独 fade */
export const overlayTransition: Transition = { duration: 0.15 }
export const popTransition: Transition = { type: 'spring', stiffness: 400, damping: 32 }

/** 统计数字滚动时长（秒） */
export const COUNT_DURATION = 0.6

/** 浮层缓动：对话框与菜单类淡入 + 轻微放大 */
export const overlayEase = [0.23, 1, 0.32, 1] as const
export const popIn: Transition = { duration: 0.14, ease: overlayEase }
export const popOut: Transition = { duration: 0.1, ease: overlayEase }
/** 抽屉滑入 */
export const sheetSlide: Transition = { duration: 0.22, ease: [0.32, 0.72, 0, 1] }
