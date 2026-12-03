import { useEffect, useRef } from 'react'

const KEY = 'onessh-idle-minutes'
const LAST = 'onessh-last-activity'
const EVENTS = ['mousemove', 'keydown', 'mousedown', 'wheel', 'touchstart'] as const

export const getIdleMinutes = () => Number(localStorage.getItem(KEY) || 0)
export const setIdleMinutes = (m: number) => localStorage.setItem(KEY, String(m))

let lastWrite = 0

/** 记录一次活动；写 localStorage 节流到 5 秒一次 */
function touch(force = false) {
  const now = Date.now()
  if (force || now - lastWrite > 5000) {
    lastWrite = now
    localStorage.setItem(LAST, String(now))
  }
}

const onActivity = () => touch()

/** 登录 / 登出时调用：把「最后活动时间」重置为现在，否则上一次会话留下的旧时间戳会让刚登录的人立刻被锁 */
export const resetIdleActivity = () => touch(true)

/**
 * iframe 里的操作（如 PDF 预览）不会冒泡到外层 window，加载后给它的 contentWindow 挂同样的监听。
 * 跨域或浏览器内置查看器拿不到 contentWindow 时静默忽略；iframe 文档卸载时监听随之释放。
 */
export function watchFrameActivity(frame: HTMLIFrameElement) {
  try {
    const win = frame.contentWindow
    if (!win) return
    for (const e of EVENTS) win.addEventListener(e, onActivity, { passive: true })
  } catch {
    /* 跨域 iframe：无法挂监听 */
  }
}

/** 空闲自动退出：多个标签页共享同一个「最后活动时间」，任意一个页面有操作都算 */
export function useIdleLock(onLock: () => void) {
  const lockRef = useRef(onLock)
  lockRef.current = onLock

  useEffect(() => {
    let locked = false
    const check = () => {
      const minutes = getIdleMinutes()
      if (!minutes || locked) return locked
      const last = Number(localStorage.getItem(LAST))
      if (last && Date.now() - last > minutes * 60_000) {
        locked = true
        lockRef.current()
      }
      return locked
    }
    // 先按存储的时间判断再记录活动：挂载时先 touch 会抹掉离开期间的空闲时长，重新打开页面就永远不会锁
    if (check()) return
    touch(true)
    for (const e of EVENTS) window.addEventListener(e, onActivity, { passive: true })
    const timer = window.setInterval(check, 20_000)
    return () => {
      for (const e of EVENTS) window.removeEventListener(e, onActivity)
      window.clearInterval(timer)
    }
  }, [])
}
