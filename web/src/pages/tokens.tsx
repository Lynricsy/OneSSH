import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Controller, useForm, type UseFormReturn } from 'react-hook-form'
import { Check, Copy, PencilSimple, Plus, Ticket, Trash, WarningCircle } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useCreateToken, useDeleteToken, useDeleteTokens, useHosts, useTokens, useToolGroups, useUpdateToken } from '@/api/queries'
import type { Host, Token, TokenPayload, ToolGroup } from '@/api/types'
import { CommandPolicyFields } from '@/components/command-policy-fields'
import { Alert } from '@/components/ui/alert'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { MultiSelect } from '@/components/ui/multi-select'
import { PageHeader } from '@/components/ui/page-header'
import { SelectionBar } from '@/components/ui/selection-bar'
import { SettingRow } from '@/components/ui/setting-row'
import { StatRow } from '@/components/ui/stat-row'
import { Switch } from '@/components/ui/switch'
import { copyText } from '@/lib/clipboard'
import { formatTime } from '@/lib/format'
import { McpClientSnippets, McpConnect } from '@/components/mcp-connect-guide'
import {
  commandPolicyActive,
  commandPolicyFromForm,
  commandPolicySummary,
  commandPolicyToForm,
  defaultCommandPolicyForm,
  type CommandPolicyFormValues,
} from '@/lib/command-policy'

type TokenFormValues = {
  name: string
  all_hosts: boolean
  manage_hosts: boolean
  host_ids: number[]
  disabled_tools: string[]
  command_policy: CommandPolicyFormValues
}

const defaultValues: TokenFormValues = {
  name: '',
  all_hosts: true,
  manage_hosts: false,
  host_ids: [],
  disabled_tools: [],
  command_policy: defaultCommandPolicyForm,
}

/**
 * 「全部主机」是权限状态，用强调色 badge；具体主机名是数据不是状态，
 * 用文本枚举——十几台主机时比一串 badge 更易读，也不会跟状态色抢注意力。
 */
function TokenPermissions({ token, hosts }: { token: Token; hosts: Host[] | undefined }) {
  const names = (token.host_ids ?? []).map(
    (id) => hosts?.find((host) => host.id === id)?.name ?? `#${id}`,
  )
  const scope = token.all_hosts ? (
    <Badge variant="accent">全部主机</Badge>
  ) : names.length === 0 ? (
    <span className="text-sm text-muted">无授权主机</span>
  ) : (
    <span className="line-clamp-2 text-sm text-muted" title={names.join('、')}>
      {names.join('、')}
    </span>
  )

  const disabled = token.disabled_tools ?? []
  return (
    <div className="flex flex-wrap items-center gap-2">
      {scope}
      {token.manage_hosts && <Badge variant="warning">管理主机</Badge>}
      {disabled.length > 0 && (
        <Badge appearance="outline" title={`禁用工具组：${disabled.join('、')}`}>
          禁用 {disabled.length} 组
        </Badge>
      )}
      {commandPolicyActive(token.command_policy) && (
        <Badge
          variant="warning"
          title={`令牌级命令策略只能收紧实例策略：${commandPolicySummary(token.command_policy)}`}
        >
          命令策略 {token.command_policy?.mode} · {commandPolicySummary(token.command_policy)}
        </Badge>
      )}
    </div>
  )
}

type TokenFormFieldsProps = {
  form: UseFormReturn<TokenFormValues>
  idPrefix: string
  hosts: Host[] | undefined
  toolGroups: ToolGroup[] | undefined
}

/** 创建与编辑共用权限字段，避免校验、权限提示和工具组选项发生偏差。 */
function TokenFormFields({ form, idPrefix, hosts, toolGroups }: TokenFormFieldsProps) {
  const { control, register, watch, formState: { errors } } = form
  const allHosts = watch('all_hosts')
  const manageHosts = watch('manage_hosts')

  return (
    <>
      {/* placeholder 已经在示范命名，再加 hint 只是同一句话说两遍 */}
      <Field label="名称" required error={errors.name?.message}>
        {(id) => (
          <Input
            id={id}
            autoFocus
            placeholder="ci-runner"
            invalid={Boolean(errors.name)}
            {...register('name', { required: '请输入名称' })}
          />
        )}
      </Field>

      {/* 开关自带语义，横排成一条设置行比「标签在上、开关在下」更紧凑也更好点 */}
      <SettingRow
        framed
        label="允许全部主机"
        description="关闭后只授权选定的主机"
        htmlFor={`${idPrefix}-all-hosts`}
        control={
          <Controller
            name="all_hosts"
            control={control}
            render={({ field }) => (
              <Switch
                id={`${idPrefix}-all-hosts`}
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
        }
      />

      <SettingRow
        framed
        label="允许管理主机"
        description="可新增、编辑、测试和删除全部 SSH 主机；不会扩大命令执行范围"
        htmlFor={`${idPrefix}-manage-hosts`}
        control={
          <Controller
            name="manage_hosts"
            control={control}
            render={({ field }) => (
              <Switch
                id={`${idPrefix}-manage-hosts`}
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
        }
      />

      {/* 主机选择器是条件字段：直接挂载，不做高度动画 */}
      {!allHosts && (
        <Field label="允许主机" required={!manageHosts} error={errors.host_ids?.message}>
          {(id) => (
            <Controller
              name="host_ids"
              control={control}
              rules={{
                validate: (value) => manageHosts || value.length > 0 || '请至少选择一台主机',
              }}
              render={({ field }) => (
                <MultiSelect
                  id={id}
                  value={field.value}
                  onChange={field.onChange}
                  invalid={Boolean(errors.host_ids)}
                  // 归档主机必须留在候选里：PUT 整体替换授权列表，藏起来会静默丢掉已有授权
                  options={(hosts ?? []).map((host) => ({
                    value: host.id,
                    label: host.archived ? `${host.name}（已归档）` : host.name,
                  }))}
                />
              )}
            />
          )}
        </Field>
      )}

      <Field
        label="禁用 MCP 工具组"
        hint="与 ONESSH_DISABLED_TOOLS 同一套分组；对该令牌隐藏 tools/list 并拒绝 tools/call"
      >
        {(id) => (
          <Controller
            name="disabled_tools"
            control={control}
            render={({ field }) => (
              <MultiSelect
                id={id}
                value={field.value}
                onChange={field.onChange}
                placeholder="未额外禁用（仍受实例配置限制）"
                options={(toolGroups ?? []).map((group) => ({
                  value: group.name,
                  label: group.name,
                }))}
              />
            )}
          />
        )}
      </Field>

      <Controller
        name="command_policy"
        control={control}
        render={({ field }) => <CommandPolicyFields value={field.value} onChange={field.onChange} />}
      />
    </>
  )
}

export function TokensPage() {
  const tokens = useTokens()
  const hosts = useHosts()
  const createToken = useCreateToken()
  const updateToken = useUpdateToken()
  const deleteToken = useDeleteToken()
  const deleteTokens = useDeleteTokens()
  const toolGroups = useToolGroups()
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<Token | null>(null)
  const [plainToken, setPlainToken] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [deleting, setDeleting] = useState<Token | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [batchDeleting, setBatchDeleting] = useState(false)
  const plainRef = useRef<HTMLElement>(null)
  const form = useForm<TokenFormValues>({ defaultValues })
  const { handleSubmit, reset } = form

  const openCreate = () => {
    reset(defaultValues)
    setCreateOpen(true)
  }

  const changeCreateOpen = (open: boolean) => {
    setCreateOpen(open)
    if (!open) reset(defaultValues)
  }

  const toPayload = (values: TokenFormValues): TokenPayload => ({
    name: values.name,
    all_hosts: values.all_hosts,
    manage_hosts: values.manage_hosts,
    host_ids: values.all_hosts ? undefined : values.host_ids,
    disabled_tools: values.disabled_tools,
    command_policy: commandPolicyFromForm(values.command_policy),
  })

  const create = async (values: TokenFormValues) => {
    const created = await createToken.mutateAsync(toPayload(values))
    setCreateOpen(false)
    reset(defaultValues)
    setCopied(false)
    setPlainToken(created.token ?? '')
  }

  const openEdit = (token: Token) => {
    reset({
      name: token.name,
      all_hosts: token.all_hosts,
      manage_hosts: token.manage_hosts,
      host_ids: token.host_ids ?? [],
      disabled_tools: token.disabled_tools ?? [],
      command_policy: commandPolicyToForm(token.command_policy),
    })
    setEditing(token)
  }

  const saveEdit = async (values: TokenFormValues) => {
    if (!editing) return
    await updateToken.mutateAsync({ id: editing.id, payload: toPayload(values) })
    setEditing(null)
    reset(defaultValues)
  }

  const selectPlainToken = () => {
    const el = plainRef.current
    if (!el) return
    const selection = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(el)
    selection?.removeAllRanges()
    selection?.addRange(range)
  }

  const copyPlainToken = async () => {
    if (!plainToken) return
    if (!(await copyText(plainToken))) {
      selectPlainToken()
      toast.error('无法访问剪贴板，已选中明文，请按 Ctrl/⌘ + C 复制')
      return
    }
    setCopied(true)
    toast.success('令牌已复制')
    window.setTimeout(() => setCopied(false), 1800)
  }

  /** 行操作只有两个：直接给带 aria-label 的图标按钮，桌面表格与移动行卡共用 */
  const tokenActions = (token: Token) => (
    <div className="flex shrink-0 justify-end gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`编辑令牌 ${token.name}`}
        title="编辑令牌"
        onClick={() => openEdit(token)}
      >
        <PencilSimple />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`删除令牌 ${token.name}`}
        title="删除令牌"
        onClick={() => setDeleting(token)}
      >
        <Trash />
      </Button>
    </div>
  )

  const columns: Column<Token>[] = [
    {
      key: 'name',
      title: '名称',
      className: 'w-[26%] min-w-[160px]',
      render: (token) => <span className="font-medium">{token.name}</span>,
    },
    {
      key: 'permissions',
      title: '权限',
      render: (token) => <TokenPermissions token={token} hosts={hosts.data} />,
    },
    {
      key: 'created_at',
      // 时间是第三层信息，压到 muted，避免跟名称抢视线
      title: '创建时间',
      className: 'w-[1%] whitespace-nowrap tabular-nums text-muted',
      render: (token) => formatTime(token.created_at),
    },
    {
      key: 'actions',
      title: '操作',
      className: 'w-16 text-right',
      render: tokenActions,
    },
  ]

  const isEmpty = !tokens.isLoading && tokens.data?.length === 0

  // ?new=1 直达创建弹窗（命令面板使用）
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('new') !== '1') return
    openCreate()
    searchParams.delete('new')
    setSearchParams(searchParams, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const tokenList = tokens.data ?? []
  const tokenStats = {
    total: tokenList.length,
    allHosts: tokenList.filter((t) => t.all_hosts).length,
    manage: tokenList.filter((t) => t.manage_hosts).length,
    policy: tokenList.filter((t) => commandPolicyActive(t.command_policy)).length,
    restricted: tokenList.filter((t) => t.disabled_tools.length > 0).length,
  }

  return (
    <>
      <PageHeader
        title="Agent 令牌"
        subtitle="按主机最小授权；明文仅展示一次"
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus size={16} />
            创建令牌
          </Button>
        }
      />

      {tokens.isSuccess && <McpConnect defaultOpen={tokenStats.total === 0} />}

      {tokenStats.total > 0 && (
        <StatRow
          items={[
            { label: '令牌总数', value: tokenStats.total, hint: '手工令牌与 OAuth 授权' },
            { label: '全部主机授权', value: tokenStats.allHosts, hint: `${tokenStats.total - tokenStats.allHosts} 个按主机限定` },
            { label: '可管理主机', value: tokenStats.manage, hint: '拥有 manage_hosts 权限', tone: tokenStats.manage ? 'warning' : 'default' },
            { label: '启用命令策略', value: tokenStats.policy, hint: '黑名单 / 白名单收紧' },
            { label: '禁用工具组', value: tokenStats.restricted, hint: '按组裁剪 MCP 工具' },
          ]}
        />
      )}

      {tokens.isError ? (
        // 拉取失败原本是静默的（query 没有全局 error toast），只剩一具空表头，这里给出原因和重试
        <EmptyState
          fill
          icon={<WarningCircle className="text-danger" />}
          title="令牌列表加载失败"
          description={(tokens.error as Error).message}
          action={<Button onClick={() => void tokens.refetch()}>重试</Button>}
        />
      ) : isEmpty ? (
        <EmptyState
          fill
          icon={<Ticket />}
          title="还没有令牌"
          description="支持 OAuth 的客户端填写上方地址即可接入；不支持 OAuth 的客户端在这里创建令牌，并可限定它只能访问指定主机。"
          action={
            <Button variant="primary" onClick={openCreate}>
              <Plus />
              创建令牌
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          rows={tokens.data}
          rowKey={(token) => token.id}
          loading={tokens.isLoading}
          selection={{ selected, onChange: setSelected, label: (token) => `选择令牌 ${token.name}` }}
          renderCard={(token) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 truncate font-medium text-text">{token.name}</p>
                {tokenActions(token)}
              </div>
              {/* 移动端不复刻表格的「标签 + 值」两列：权限和时间本身自解释，去掉标签更安静 */}
              <TokenPermissions token={token} hosts={hosts.data} />
              <p className="text-xs text-muted">创建于 {formatTime(token.created_at)}</p>
            </div>
          )}
        />
      )}

      <Dialog
        open={createOpen}
        onOpenChange={changeCreateOpen}
        size="md"
        title="创建令牌"
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => changeCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="create-token-form"
              loading={createToken.isPending}
            >
              创建
            </Button>
          </>
        }
      >
        <form id="create-token-form" className="space-y-4" onSubmit={handleSubmit(create)}>
          <TokenFormFields
            form={form}
            idPrefix="create-token"
            hosts={hosts.data}
            toolGroups={toolGroups.data}
          />
        </form>
      </Dialog>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(null)
            reset(defaultValues)
          }
        }}
        size="md"
        title="编辑令牌"
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => { setEditing(null); reset(defaultValues) }}>
              取消
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="edit-token-form"
              loading={updateToken.isPending}
            >
              保存
            </Button>
          </>
        }
      >
        <form id="edit-token-form" className="space-y-4" onSubmit={handleSubmit(saveEdit)}>
          <TokenFormFields
            form={form}
            idPrefix="edit-token"
            hosts={hosts.data}
            toolGroups={toolGroups.data}
          />
        </form>
      </Dialog>

      <Dialog
        open={plainToken !== null}
        onOpenChange={(open) => !open && setPlainToken(null)}
        size="lg"
        title="令牌已创建"
        footer={
          <Button variant="outline" onClick={() => setPlainToken(null)}>
            我已保存
          </Button>
        }
      >
        <div className="space-y-4">
          <Alert tone="warning" title="关闭后无法再次查看">
            <p className="text-muted">网关只存哈希，丢失后只能删除重建。</p>
          </Alert>

          {/* 点击明文即整段选中：剪贴板不可用时用户还能手动 Ctrl/⌘ + C */}
          <div onClick={selectPlainToken} className="cursor-text">
            <CodeBlock label="令牌明文" copy={false} codeRef={plainRef}>
              {plainToken ?? ''}
            </CodeBlock>
          </div>

          {/* 这一步唯一要做的事就是复制：按钮做成弹层里最重的一块，并抢到初始焦点（回车即复制），「我已保存」退成 outline */}
          <Button
            autoFocus
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => void copyPlainToken()}
          >
            {copied ? (
              <>
                <Check />
                已复制到剪贴板
              </>
            ) : (
              <>
                <Copy />
                复制令牌
              </>
            )}
          </Button>

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-sm font-medium text-text">接入客户端</p>
            <p className="text-xs text-muted">以下配置已填好令牌，复制到对应客户端即可。同样只在此处展示。</p>
            <McpClientSnippets token={plainToken ?? undefined} />
          </div>
        </div>
      </Dialog>

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button variant="danger" size="sm" onClick={() => setBatchDeleting(true)}>
          删除
        </Button>
      </SelectionBar>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="删除令牌？"
        description="使用该令牌的 Agent 将立即失去访问权限。"
        confirmText="删除"
        danger
        onConfirm={async () => {
          if (!deleting) return
          await deleteToken.mutateAsync(deleting.id)
          // 删成功才摘掉选中项：失败时保留，批量条上还能看到它并重试
          setSelected((prev) => {
            if (!prev.has(deleting.id)) return prev
            const next = new Set(prev)
            next.delete(deleting.id)
            return next
          })
        }}
      />

      <ConfirmDialog
        open={batchDeleting}
        onOpenChange={setBatchDeleting}
        title={`批量删除 ${selected.size} 个令牌？`}
        description="使用这些令牌的 Agent 将立即失去访问权限。"
        confirmText="删除"
        danger
        onConfirm={async () => {
          // 失败的留在选中态，方便对照着重试
          const { failedIds } = await deleteTokens.mutateAsync([...selected])
          setSelected(new Set(failedIds))
        }}
      />
    </>
  )
}
