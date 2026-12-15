/** 字节数人类可读（沿用旧 App.tsx 的分档逻辑） */
export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KiB`
  return `${(n / 1048576).toFixed(1)} MiB`
}

/** 后端时间戳统一为「秒」，与 JS 的毫秒差一个量级——集中转换避免各页面漏乘 1000 */
export function formatTime(unixSec: number) {
  return new Date(unixSec * 1000).toLocaleString()
}

/** 耗时（毫秒）：1s 以下给毫秒，1 分钟以下给两位小数秒，再往上给分秒 */
export function formatDuration(ms: number) {
  if (ms < 1000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
}

/** 百分比，缺值显破折号 */
export function formatPct(v: number | null | undefined, digits = 1) {
  if (v == null || Number.isNaN(v)) return '—'
  return `${v.toFixed(digits)}%`
}
