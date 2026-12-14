import { useState } from 'react'
import { LockKey } from '@phosphor-icons/react'
import { useRuntimeSettings, useUpdateRuntimeSettings, type InstanceConfig, type RuntimeSettings } from '@/api/runtime-settings'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DescriptionList } from '@/components/ui/description-list'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Select } from '@/components/ui/select'
import { SettingRow } from '@/components/ui/setting-row'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'

/** 由环境变量设置的项：显示变量名，提示只能改环境变量后重启 */
function EnvLock({ env, locked }: { env: string; locked: boolean }) {
  if (!locked) return null
  return (
    <Badge appearance="outline" title="由环境变量设置：修改环境变量并重启后生效" className="font-mono">
      <LockKey size={14} />
      {env}
    </Badge>
  )
}

function GeoIPPanel({ geoip }: { geoip: RuntimeSettings['geoip'] }) {
  const update = useUpdateRuntimeSettings()
  return (
    <Panel>
      <PanelHeader title="主机自动定位" actions={<EnvLock env="ONESSH_GEOIP" locked={geoip.locked} />} />
      <PanelBody className="py-0">
        <SettingRow
          label="按公网 IP 自动定位主机"
          htmlFor="runtime-geoip"
          description="开启后网关经 HTTPS 把主机公网 IP 发给 ipwho.is 查询位置；关闭时分布地图只显示手动标注的位置"
          control={
            <Switch
              id="runtime-geoip"
              checked={geoip.value}
              disabled={geoip.locked || update.isPending}
              onCheckedChange={(v) => update.mutate({ geoip: v })}
            />
          }
        />
      </PanelBody>
    </Panel>
  )
}

const POLL_PRESETS = [0, 30, 60, 120, 300, 600, 1800]

function pollLabel(seconds: number) {
  if (seconds === 0) return '关闭'
  if (seconds < 60) return `${seconds} 秒`
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`
  return `${seconds} 秒`
}

function PollPanel({ poll }: { poll: RuntimeSettings['poll_interval'] }) {
  const update = useUpdateRuntimeSettings()
  const options = (POLL_PRESETS.includes(poll.value) ? POLL_PRESETS : [...POLL_PRESETS, poll.value].sort((a, b) => a - b)).map((v) => ({
    value: v,
    label: pollLabel(v),
  }))
  return (
    <Panel>
      <PanelHeader title="监控轮询" actions={<EnvLock env="ONESSH_POLL_INTERVAL" locked={poll.locked} />} />
      <PanelBody className="py-0">
        <SettingRow
          label="采样间隔"
          htmlFor="runtime-poll"
          description="定时采集已开启监控主机的 CPU、内存与磁盘；单轮最多并发采样 5 台，上一轮未结束时跳过。"
          control={
            <Select
              id="runtime-poll"
              className="w-36"
              value={poll.value}
              disabled={poll.locked || update.isPending}
              onChange={(v) => update.mutate({ poll_interval: v })}
              options={options}
            />
          }
        />
      </PanelBody>
    </Panel>
  )
}

function EmbeddingPanel({ embedding }: { embedding: RuntimeSettings['embedding'] }) {
  const update = useUpdateRuntimeSettings()
  const [apiURL, setApiURL] = useState(embedding.api_url)
  const [model, setModel] = useState(embedding.model)
  const [apiKey, setApiKey] = useState('')
  const enabled = !!embedding.api_url && !!embedding.model
  const locked = embedding.locked
  const busy = update.isPending

  const save = () =>
    update.mutate(
      // 密钥输入框留空表示保留已保存的密钥，所以只在填写了新值时才发送
      { embedding: { api_url: apiURL, model, ...(apiKey ? { api_key: apiKey } : {}) } },
      { onSuccess: () => setApiKey('') },
    )
  const disable = () =>
    update.mutate(
      { embedding: { api_url: '', model: '' } },
      {
        onSuccess: () => {
          setApiURL('')
          setModel('')
          setApiKey('')
        },
      },
    )
  const clearKey = () => update.mutate({ embedding: { api_url: embedding.api_url, model: embedding.model, api_key: '' } })

  return (
    <Panel>
      <PanelHeader
        title="语义记忆（Embedding）"
        description={enabled ? '当前已启用' : '当前未启用'}
        actions={<EnvLock env="ONESSH_EMBEDDING_*" locked={locked} />}
      />
      <PanelBody className="space-y-4">
        <p className="text-xs text-muted">
          配置 OpenAI 兼容的 embedding 服务后，记忆召回在全文检索之外叠加向量相似度；未配置时只用全文检索。换模型后旧向量不再参与召回。
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="API 地址" hint="如 https://api.example.com/v1">
            {(id) => <Input id={id} value={apiURL} onChange={(e) => setApiURL(e.target.value)} disabled={locked} placeholder="https://api.example.com/v1" />}
          </Field>
          <Field label="模型">
            {(id) => <Input id={id} value={model} onChange={(e) => setModel(e.target.value)} disabled={locked} placeholder="text-embedding-3-small" />}
          </Field>
          <Field label="API 密钥" hint={embedding.api_key_set ? '已保存密钥，留空则保持不变' : '服务不需要鉴权时可留空'} className="md:col-span-2">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                disabled={locked}
                placeholder={embedding.api_key_set ? '••••••••（已保存）' : ''}
              />
            )}
          </Field>
        </div>
        {!locked && (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={save} disabled={busy || !apiURL.trim() || !model.trim()}>
              保存
            </Button>
            {embedding.api_key_set && (
              <Button size="sm" onClick={clearKey} disabled={busy}>
                清除已保存的密钥
              </Button>
            )}
            {enabled && (
              <Button size="sm" onClick={disable} disabled={busy}>
                停用
              </Button>
            )}
          </div>
        )}
      </PanelBody>
    </Panel>
  )
}

function InstancePanel({ instance: i }: { instance: InstanceConfig }) {
  const rows: Array<[string, string, string]> = [
    ['对外地址', 'ONESSH_PUBLIC_URL', i.public_url || '未设置（按请求推导）'],
    ['MCP 交互卡片', 'ONESSH_MCP_APPS', i.mcp_apps ? '开启' : '关闭'],
    ['远端搜索 helper', 'ONESSH_SEARCH_HELPER', i.search_helper ? 'auto' : 'off'],
    ['禁用工具组', 'ONESSH_DISABLED_TOOLS', i.disabled_tools?.length ? i.disabled_tools.join('、') : '无'],
    [
      '命令策略',
      'ONESSH_COMMAND_POLICY',
      i.command_policy === 'off' || !i.command_policy ? 'off' : `${i.command_policy} · 拒绝规则 ${i.command_deny} 条 · 白名单 ${i.command_allow} 条`,
    ],
    ['额外敏感环境变量', 'ONESSH_COMMAND_ENV_KEYS', i.command_env_keys?.length ? i.command_env_keys.join(', ') : '无'],
    ['路径策略', 'ONESSH_PATH_POLICY', i.path_policy === 'deny' ? `deny · 受保护路径 ${i.path_deny} 条` : 'off'],
  ]
  return (
    <Panel>
      <PanelHeader
        title="实例级配置（只读）"
        description="实例级护栏与启动参数只能通过环境变量设置，修改后重启生效。令牌页可以在此基础上按令牌进一步禁用工具组、收紧命令策略。"
      />
      <DescriptionList
        items={rows.map(([label, env, value]) => ({
          label,
          value: (
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="break-all">{value}</span>
              <span className="font-mono text-xs text-faint">{env}</span>
            </span>
          ),
        }))}
      />
    </Panel>
  )
}

/** 系统设置「运行配置」：可在控制台修改并立即生效的配置，加上只读的实例级配置 */
export function RuntimeTab() {
  const q = useRuntimeSettings()
  if (q.isLoading) return <Skeleton className="h-80" />
  if (q.isError || !q.data) return <Alert tone="danger">运行配置加载失败：{(q.error as Error | null)?.message}</Alert>
  const s = q.data
  return (
    <div className="max-w-3xl space-y-5">
      <p className="text-xs text-muted">以下配置保存后立即生效，无需重启。设置了对应环境变量的项以环境变量为准，此处只读。</p>
      <GeoIPPanel geoip={s.geoip} />
      <PollPanel poll={s.poll_interval} />
      {/* 以服务端值作 key：保存或停用后表单按新值重置，不用 effect 同步 */}
      <EmbeddingPanel key={`${s.embedding.api_url}|${s.embedding.model}`} embedding={s.embedding} />
      <InstancePanel instance={s.instance} />
    </div>
  )
}
