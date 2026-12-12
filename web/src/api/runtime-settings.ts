import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, put } from './client'
import { queryKeys } from './queries'

/** 某项配置的当前值；locked 表示由环境变量设置，控制台只读 */
export type LockedValue<T> = { value: T; locked: boolean }

export type InstanceConfig = {
  public_url: string
  mcp_apps: boolean
  search_helper: boolean
  disabled_tools: string[] | null
  command_policy: string
  command_deny: number
  command_allow: number
  command_env_keys: string[] | null
  path_policy: string
  path_deny: number
}

export type RuntimeSettings = {
  geoip: LockedValue<boolean>
  /** 秒，0 表示关闭 */
  poll_interval: LockedValue<number>
  embedding: { api_url: string; model: string; api_key_set: boolean; locked: boolean }
  instance: InstanceConfig
}

/** 部分更新：未出现的字段保持不变；embedding.api_key 省略时保留原密钥，空串清除 */
export type RuntimeSettingsUpdate = {
  geoip?: boolean
  poll_interval?: number
  embedding?: { api_url: string; model: string; api_key?: string }
}

const runtimeKey = ['runtime-settings'] as const

export const useRuntimeSettings = () => useQuery({ queryKey: runtimeKey, queryFn: () => api<RuntimeSettings>('/settings/runtime') })

export function useUpdateRuntimeSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: RuntimeSettingsUpdate) => put<RuntimeSettings>('/settings/runtime', body),
    onSuccess: (data, body) => {
      qc.setQueryData(runtimeKey, data)
      // 自动定位开关直接决定 /geo 的返回内容，地图要按新开关重新取一次
      if (body.geoip !== undefined) void qc.invalidateQueries({ queryKey: queryKeys.geo })
      toast.success('已保存，立即生效')
    },
    onError: (e: Error) => toast.error(e.message),
  })
}
