/**
 * 复制文本到剪贴板，逐级降级：clipboard API（非 https 部署时根本不存在）→ execCommand。
 * 两条路都失败时返回 false，由调用方决定是否改为选中文本让用户自己按快捷键。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyByExecCommand(text)
  }
}

function copyByExecCommand(text: string) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
  document.body.append(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  return ok
}
