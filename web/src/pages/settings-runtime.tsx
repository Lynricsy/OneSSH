import { useState } from 'react'
import { LockKey } from '@phosphor-icons/react'
import { useRuntimeSettings, useUpdateRuntimeSettings, type InstanceConfig, type RuntimeSettings } from '@/api/runtime-settings'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'

/** 由环境变量设置的项：显示变量名，提示只能改环境变量后重启 */
function EnvLock({ env }: { env: string }) {
  return (
    <Badge appearance="outline" title="由环境变量设置：修改环境变量并重启后生效" className="gap-1 font-mono">
      <LockKey size={11} />
      {env}
    </Badge>
  )
}

function CardTitle({ title, env, locked }: { title: string; env: string; locked: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-[14px] font-semibold text-text">{title}</h3>
      {locked && <EnvLock env={env} />}
    </div>
  )
}

function GeoIPCard({ geoip }: { geoip: RuntimeSettings['geoip'] }) {
  const update = useUpdateRuntimeSettings()
  return (
    <Card className="p-5">
      <CardTitle title="主机自动定位" env="ONESSH_GEOIP" locked={geoip.locked} />
      <label className="mt-3 flex items-center justify-between gap-3 text-[13px] text-text">
        <span>
          按公网 IP 自动定位主机
          <span className="block text-[12px] text-muted">开启后网关经 HTTPS 把主机公网 IP 发给 ipwho.is 查询位置；关闭时分布地图只显示手动标注的位置</span>
        </span>
        <Switch
          checked={geoip.value}
          disabled={geoip.locked || update.isPending}
          onCheckedChange={(v) => update.mutate({ geoip: v })}
        />
      </label>
    </Card>
  )
}

const POLL_PRESETS = [0, 30, 60, 120, 300, 600, 1800]

function pollLabel(seconds: number) {
  if (seconds === 0) return '关闭'
  if (seconds < 60) return `${seconds} 秒`
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`
  return `${seconds} 秒`
}

function PollCard({ poll }: { poll: RuntimeSettings['poll_interval'] }) {
  const update = useUpdateRuntimeSettings()
  const options = (POLL_PRESETS.includes(poll.value) ? POLL_PRESETS : [...POLL_PRESETS, poll.value].sort((a, b) => a - b)).map((v) => ({
    value: v,
    label: pollLabel(v),
  }))
  return (
    <Card className="p-5">
      <CardTitle title="监控轮询" env="ONESSH_POLL_INTERVAL" locked={poll.locked} />
      <p className="mt-1 text-[12.5px] text-muted">定时采集已开启监控主机的 CPU、内存与磁盘；单轮最多并发采样 5 台，上一轮未结束时跳过。</p>
      <Select
        className="mt-3 w-56"
        value={poll.value}
        disabled={poll.locked || update.isPending}
        onChange={(v) => update.mutate({ poll_interval: v })}
        options={options}
      />
    </Card>
  )
}

function EmbeddingCard({ embedding }: { embedding: RuntimeSettings['embedding'] }) {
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
    <Card className="p-5">
      <CardTitle title="语义记忆（Embedding）" env="ONESSH_EMBEDDING_*" locked={locked} />
      <p className="mt-1 text-[12.5px] text-muted">
        配置 OpenAI 兼容的 embedding 服务后，记忆召回在全文检索之外叠加向量相似度；未配置时只用全文检索。换模型后旧向量不再参与召回。
        {enabled ? ' 当前已启用。' : ' 当前未启用。'}
      </p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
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
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" size="sm" onClick={save} disabled={busy || !apiURL.trim() || !model.trim()}>
            保存
          </Button>
          {embedding.api_key_set && (
            <Button variant="outline" size="sm" onClick={clearKey} disabled={busy}>
              清除已保存的密钥
            </Button>
          )}
          {enabled && (
            <Button variant="outline" size="sm" onClick={disable} disabled={busy}>
              停用
            </Button>
          )}
        </div>
      )}
    </Card>
  )
}

function InstanceCard({ instance: i }: { instance: InstanceConfig }) {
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
    <Card className="overflow-hidden p-0">
      <div className="px-5 pt-5 pb-3">
        <h3 className="text-[14px] font-semibold text-text">实例级配置（只读）</h3>
        <p className="mt-1 text-[12.5px] text-muted">
          实例级护栏与启动参数只能通过环境变量设置，修改后重启生效。令牌页可以在此基础上按令牌进一步禁用工具组、收紧命令策略。
        </p>
      </div>
      <dl className="divide-y divide-border border-t border-border">
        {rows.map(([label, env, value]) => (
          <div key={env} className="grid grid-cols-[140px_1fr] gap-4 px-5 py-2.5 text-[13px] md:grid-cols-[140px_220px_1fr]">
            <dt className="text-muted">{label}</dt>
            <dd className="hidden font-mono text-[12px] text-faint md:block">{env}</dd>
            <dd className="min-w-0 break-all text-text">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

/** 系统设置「运行配置」：可在控制台修改并立即生效的配置，加上只读的实例级配置 */
export function RuntimeTab() {
  const q = useRuntimeSettings()
  if (q.isLoading) return <Skeleton className="h-80 rounded-[12px]" />
  if (q.isError || !q.data) return <Card className="p-5 text-[13px] text-danger">运行配置加载失败：{(q.error as Error | null)?.message}</Card>
  const s = q.data
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-muted">以下配置保存后立即生效，无需重启。设置了对应环境变量的项以环境变量为准，此处只读。</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <GeoIPCard geoip={s.geoip} />
        <PollCard poll={s.poll_interval} />
      </div>
      {/* 以服务端值作 key：保存或停用后表单按新值重置，不用 effect 同步 */}
      <EmbeddingCard key={`${s.embedding.api_url}|${s.embedding.model}`} embedding={s.embedding} />
      <InstanceCard instance={s.instance} />
    </div>
  )
}
