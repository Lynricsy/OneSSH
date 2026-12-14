import { useState } from 'react'
import { CaretDown, PlugsConnected } from '@phosphor-icons/react'
import { useSystemInfo } from '@/api/account'
import { CopyableBlock } from '@/components/copyable-block'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/cn'

type Client = 'json' | 'claude' | 'codex'

const CLIENTS: Array<{ id: Client; label: string }> = [
  { id: 'json', label: '通用 JSON' },
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
]

type Snippet = { label: string; value: string }

/** MCP 端点：显式配置的 ONESSH_PUBLIC_URL 优先，否则用当前访问来源（与服务端按请求推导的口径一致） */
export function useMcpEndpoint() {
  const sys = useSystemInfo()
  return `${(sys.data?.public_url || window.location.origin).replace(/\/+$/, '')}/mcp`
}

/**
 * 生成各客户端的接入配置。token 为空时生成 OAuth 版本：客户端从 401 响应自动发现授权服务器，
 * 配置里只需要端点；给了 token 时生成手工令牌版本，令牌已经填好，可以原样粘贴。
 */
function snippets(client: Client, url: string, token?: string): Snippet[] {
  switch (client) {
    case 'json': {
      const server: Record<string, unknown> = { type: 'streamable-http', url }
      if (token) server.headers = { Authorization: `Bearer ${token}` }
      return [
        {
          label: token ? 'MCP 配置（字段名以客户端文档为准）' : 'MCP 配置（客户端首次连接时会打开浏览器授权）',
          value: JSON.stringify({ mcpServers: { onessh: server } }, null, 2),
        },
      ]
    }
    case 'claude':
      return token
        ? [{ label: '终端执行', value: `claude mcp add --transport http onessh ${url} --header "Authorization: Bearer ${token}"` }]
        : [{ label: '终端执行，然后在 Claude Code 里输入 /mcp 完成授权', value: `claude mcp add --transport http onessh ${url}` }]
    case 'codex':
      return token
        ? [
            { label: '配置文件', value: `# ~/.codex/config.toml\n[mcp_servers.onessh]\nurl = "${url}"\nbearer_token_env_var = "ONESSH_TOKEN"` },
            { label: '环境变量（启动前设置）', value: `export ONESSH_TOKEN="${token}"` },
          ]
        : [{ label: '终端执行（第二条打开浏览器授权）', value: `codex mcp add onessh --url ${url}\ncodex mcp login onessh` }]
  }
}

/** 按客户端切换的接入配置片段；token 为空时给出 OAuth 写法 */
export function McpClientSnippets({ token }: { token?: string }) {
  const url = useMcpEndpoint()
  const [client, setClient] = useState<Client>('json')
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="MCP 客户端" className="flex gap-1 rounded-[10px] bg-surface-2 p-1">
        {CLIENTS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={client === c.id}
            onClick={() => setClient(c.id)}
            className={cn(
              'flex-1 rounded-[8px] px-3 py-1.5 text-[12.5px] font-medium transition-colors',
              client === c.id ? 'bg-surface text-text shadow-sm' : 'text-muted hover:text-text',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      {snippets(client, url, token).map((s) => (
        <CopyableBlock key={s.label} label={s.label} value={s.value} />
      ))}
    </div>
  )
}

/**
 * 令牌页顶部的接入说明：端点常驻可复制，各客户端配置按需展开。
 * 没有令牌时默认展开——这正是用户最不知道下一步该做什么的时候。
 */
export function McpConnectCard({ defaultOpen, className }: { defaultOpen: boolean; className?: string }) {
  const url = useMcpEndpoint()
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Card className={cn('p-5', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
            <PlugsConnected size={18} weight="duotone" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[14px] font-semibold text-text">接入 MCP 客户端</h3>
            <p className="mt-0.5 text-[12.5px] text-muted">
              支持 OAuth 的客户端只需填写下方地址，首次连接时在浏览器里授权，无需创建令牌；不支持 OAuth 的客户端再在本页创建手工令牌。
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          客户端配置
          <CaretDown size={14} className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      </div>
      <div className="mt-4">
        <CopyableBlock label="MCP 地址" value={url} />
      </div>
      {open && (
        <div className="mt-4">
          <McpClientSnippets />
        </div>
      )}
    </Card>
  )
}
