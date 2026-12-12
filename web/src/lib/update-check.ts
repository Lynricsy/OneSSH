import { useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSystemInfo } from '@/api/account'

/**
 * 更新检查在浏览器里直接问 GitHub：网关服务器本身不发起对外请求（与 ONESSH_GEOIP 默认关闭同一立场），
 * 内网或无法访问 GitHub 的部署也不会因此拖慢启动。结果缓存 12 小时，多个标签页、反复刷新共用一次查询，
 * 远低于 GitHub 匿名 API 每小时 60 次的限额。
 */
const PREF_KEY = 'onessh-update-check'
const CACHE_KEY = 'onessh-latest-release'
const TTL = 12 * 60 * 60 * 1000
const LATEST_API = 'https://api.github.com/repos/Lynricsy/OneSSH/releases/latest'

/** README 的升级说明：Docker 部署要 pull 后再 up -d 重建容器，二进制部署从 Release 下载替换 */
export const UPGRADE_GUIDE_URL = 'https://github.com/Lynricsy/OneSSH#升级'

export type LatestRelease = { version: string; url: string }

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getUpdateCheckEnabled = () => localStorage.getItem(PREF_KEY) !== '0'

export function setUpdateCheckEnabled(on: boolean) {
  localStorage.setItem(PREF_KEY, on ? '1' : '0')
  for (const listener of listeners) listener()
}

export const useUpdateCheckEnabled = () => useSyncExternalStore(subscribe, getUpdateCheckEnabled)

/** 只认发布版本号 vX.Y.Z（可带预发布后缀）；dev、ci 这类本地或 CI 构建返回 null，不参与检查 */
export function parseVersion(version: string) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/.exec(version.trim())
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], prerelease: Boolean(m[4]) } : null
}

/** latest 是否比 current 新；核心版本相同时，正式版比同号预发布版新 */
export function isNewer(latest: string, current: string) {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i]
  return b.prerelease && !a.prerelease
}

function readCache(): LatestRelease | null {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; release: LatestRelease } | null
    return cached && Date.now() - cached.at < TTL ? cached.release : null
  } catch {
    return null
  }
}

async function fetchLatest(): Promise<LatestRelease> {
  const cached = readCache()
  if (cached) return cached
  const res = await fetch(LATEST_API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`GitHub 返回 ${res.status}`)
  const body = (await res.json()) as { tag_name: string; html_url: string }
  const release = { version: body.tag_name, url: body.html_url }
  localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), release }))
  return release
}

/**
 * 当前版本与更新状态。checkable 为 false 表示用户关闭了检查或当前不是发布构建；
 * available 非空表示有更新的正式发布。
 */
export function useUpdateInfo() {
  const sys = useSystemInfo()
  const enabled = useUpdateCheckEnabled()
  const current = sys.data?.version ?? ''
  const release = parseVersion(current) !== null
  const checkable = enabled && release
  const latest = useQuery({
    queryKey: ['latest-release'],
    queryFn: fetchLatest,
    enabled: checkable,
    staleTime: TTL,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const available = checkable && latest.data && isNewer(latest.data.version, current) ? latest.data : null
  return { current, enabled, release, checkable, latest, available }
}
