/** 语义色调：组件与图表只经此取状态色，不直接写颜色值 */
export type Tone = 'default' | 'accent' | 'success' | 'warning' | 'danger' | 'info'

/** 色调 → CSS 变量引用；default 用三级文字色 */
export const toneVar = (tone: Tone) => (tone === 'default' ? 'var(--faint)' : `var(--${tone})`)

/** 资源占用阈值：≥90 危险，≥75 警告 */
export const usageTone = (pct: number): 'accent' | 'warning' | 'danger' => (pct >= 90 ? 'danger' : pct >= 75 ? 'warning' : 'accent')
