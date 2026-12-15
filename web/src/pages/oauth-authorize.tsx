import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowSquareOut, Check, ShieldCheck, WarningCircle } from '@phosphor-icons/react'
import { api, post, type ApiError } from '@/api/client'
import type { OAuthAuthorizationInfo, OAuthDecisionPayload, OAuthDecisionResult } from '@/api/types'
import { LogoTile } from '@/components/brand/logo'
import { CommandPolicyFields } from '@/components/command-policy-fields'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { MultiSelect } from '@/components/ui/multi-select'
import { Panel, PanelSection } from '@/components/ui/panel'
import { SettingRow } from '@/components/ui/setting-row'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { ThemeMenu } from '@/components/ui/theme-menu'
import { commandPolicyFromForm, defaultCommandPolicyForm, type CommandPolicyFormValues } from '@/lib/command-policy'

type ConsentFormValues = {
  all_hosts: boolean
  manage_hosts: boolean
  host_ids: number[]
  disabled_tools: string[]
  command_policy: CommandPolicyFormValues
}

/** 与令牌创建保持同一套默认值：先给最宽的执行范围，管理权限必须显式打开 */
const defaultValues: ConsentFormValues = {
  all_hosts: true,
  manage_hosts: false,
  host_ids: [],
  disabled_tools: [],
  command_policy: defaultCommandPolicyForm,
}

/** 后端目前只签发 mcp 一种范围；未知范围原样展示，不编造语义 */
const SCOPE_HINTS: Record<string, string> = {
  mcp: '使用 OneSSH MCP 工具',
}

type CallbackTrust = {
  /** 展示用地址：http(s) 只留 host + path，自定义协议保持原样 */
  display: string
  badge: string
  tone: 'success' | 'warning' | 'default'
  detail: string
}

/**
 * 回调地址是这个页面唯一能验证「授权码会去哪」的线索，所以按可信度分级说明，
 * 而不是笼统地把 redirect_uri 丢给用户自己判断。
 */
function describeCallback(raw: string): CallbackTrust {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return {
      display: raw,
      badge: '无法解析',
      tone: 'warning',
      detail: '这不是一个合法的回调 URL，除非你确认客户端来源，否则不要授权。',
    }
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      display: raw,
      badge: '本机应用',
      tone: 'success',
      detail: `授权码交给本机注册了 ${url.protocol.replace(':', '')}: 协议的应用，不经过网络。`,
    }
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const isLoopback =
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '::1' ||
    /^127\./.test(hostname)
  const display = url.host + (url.pathname === '/' ? '' : url.pathname)

  if (isLoopback) {
    return {
      display,
      badge: '本机回调',
      tone: 'success',
      detail: '回调指向你这台机器上的本地端口，授权码不会离开本机。',
    }
  }
  if (url.protocol === 'http:') {
    return {
      display,
      badge: '明文外部地址',
      tone: 'warning',
      detail: '回调走未加密的 HTTP 发往外部主机，授权码可能在链路中被读取。',
    }
  }
  return {
    display,
    badge: '外部地址',
    tone: 'default',
    detail: '授权码会被发往这个外部地址，确认你信任它再继续。',
  }
}

/** 页面骨架与真实内容同分区，避免加载完成时整卡跳动 */
function ConsentSkeleton() {
  return (
    <Panel aria-busy>
      <div className="px-4 py-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-2 h-6 w-52" />
        <Skeleton className="mt-3 h-3 w-full max-w-80" />
      </div>
      <PanelSection>
        <Skeleton className="h-3 w-16" />
        <Skeleton className="mt-3 h-16 w-full" />
      </PanelSection>
      <PanelSection>
        <Skeleton className="h-3 w-16" />
        <Skeleton className="mt-3 h-4 w-40" />
      </PanelSection>
      <PanelSection className="space-y-3">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </PanelSection>
      <div className="rounded-b-lg border-t border-border bg-bg px-4 py-3">
        <Skeleton className="h-10 w-full sm:ml-auto sm:w-40" />
      </div>
    </Panel>
  )
}

export function OAuthAuthorizePage() {
  const { search } = useLocation()
  // 两个按钮共用一次提交，用 pending 记住是谁在提交：另一个按钮同时禁用，spinner 也只转在被点的那个上
  const [pending, setPending] = useState<'approve' | 'deny' | null>(null)
  const [submitError, setSubmitError] = useState('')

  const authorization = useQuery({
    queryKey: ['oauth-authorization', search],
    queryFn: () => api<OAuthAuthorizationInfo>(`/oauth/authorization${search}`),
    // 授权请求是一次性的：重试只会让用户对着 spinner 多等一轮，失败原因也不会变
    retry: false,
    staleTime: Infinity,
    enabled: search.length > 0,
  })

  const {
    clearErrors,
    control,
    getValues,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<ConsentFormValues>({ defaultValues })
  const allHosts = watch('all_hosts')
  const manageHosts = watch('manage_hosts')
  const hostIds = watch('host_ids')

  const info = authorization.data
  const hosts = info?.hosts ?? []

  const submit = async (decision: 'approve' | 'deny', values: ConsentFormValues) => {
    setPending(decision)
    setSubmitError('')
    const payload: OAuthDecisionPayload = {
      query: search,
      decision,
      all_hosts: values.all_hosts,
      manage_hosts: values.manage_hosts,
      host_ids: values.all_hosts ? undefined : values.host_ids,
      disabled_tools: values.disabled_tools,
      command_policy: commandPolicyFromForm(values.command_policy),
    }
    try {
      const result = await post<OAuthDecisionResult>('/oauth/authorization', payload)
      // 成功后不复位 pending：页面正在离开，按钮保持禁用比闪回可点状态更诚实
      window.location.assign(result.redirect_uri)
    } catch (e) {
      setSubmitError((e as ApiError).message)
      setPending(null)
    }
  }

  const approve = handleSubmit((values) => submit('approve', values))

  const header = (
    <header className="mb-4 flex items-center gap-2">
      <LogoTile className="size-7" />
      <span className="truncate text-sm font-semibold text-text">OneSSH</span>
      <span className="text-sm text-faint">授权请求</span>
      <div className="ml-auto">
        <ThemeMenu />
      </div>
    </header>
  )

  const shell = (children: React.ReactNode) => (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto w-full max-w-xl px-4 py-10 sm:py-16">
        {header}
        {children}
        <p className="mt-4 px-1 text-xs leading-5 text-muted">
          授权后客户端会拿到一枚 Agent 令牌，你可以随时在控制台的「Agent 令牌」页面撤销它。
        </p>
      </div>
    </div>
  )

  if (!search) {
    return shell(
      <Panel>
        <EmptyState
          icon={<WarningCircle className="text-danger" />}
          title="授权链接不完整"
          description="地址里缺少 OAuth 参数，请回到客户端重新发起授权。"
        />
      </Panel>,
    )
  }

  if (authorization.isPending) return shell(<ConsentSkeleton />)

  if (authorization.isError || !info) {
    return shell(
      <Panel>
        <EmptyState
          icon={<WarningCircle className="text-danger" />}
          title="无法读取授权请求"
          description={(authorization.error as Error | null)?.message}
          action={<Button onClick={() => void authorization.refetch()}>重试</Button>}
        />
      </Panel>,
    )
  }

  const callback = describeCallback(info.redirect_uri)

  return shell(
    <Panel>
      <form onSubmit={approve}>
        <div className="px-4 py-4">
          <p className="text-xs text-muted">MCP 客户端请求接入</p>
          <h1 className="mt-1 text-lg font-semibold break-words text-text">{info.client_name}</h1>
          {/* client_uri 由客户端自报，只放行 http(s)，其余一律降级成纯文本 */}
          {info.client_uri &&
            (/^https?:\/\//i.test(info.client_uri) ? (
              <a
                href={info.client_uri}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex max-w-full items-center gap-1 rounded-sm text-sm text-accent underline-offset-2 hover:underline"
              >
                <span className="truncate">{info.client_uri}</span>
                <ArrowSquareOut size={14} className="shrink-0" />
              </a>
            ) : (
              <p className="mt-1 truncate font-mono text-xs text-muted" title={info.client_uri}>
                {info.client_uri}
              </p>
            ))}
          <p className="mt-3 text-sm text-muted">它将以你的身份调用 OneSSH，能做什么完全由下面这几项决定。</p>
        </div>

        <PanelSection title="回调地址">
          <div className="rounded-md border border-border bg-bg px-3 py-2">
            {/* 窄屏把徽章挑到上一行：回调地址是这里最该被逐字读完的东西，不能被挤成两截 */}
            <div className="flex flex-col gap-1.5 sm:flex-row-reverse sm:items-start sm:justify-between sm:gap-3">
              <Badge
                variant={callback.tone === 'success' ? 'success' : callback.tone === 'warning' ? 'warning' : 'default'}
                appearance={callback.tone === 'default' ? 'outline' : 'soft'}
                className="self-start"
              >
                {callback.tone === 'success' ? (
                  <ShieldCheck size={14} />
                ) : callback.tone === 'warning' ? (
                  <WarningCircle size={14} />
                ) : null}
                {callback.badge}
              </Badge>
              <code className="min-w-0 font-mono text-xs break-all text-text" title={info.redirect_uri}>
                {callback.display}
              </code>
            </div>
            <p className="mt-1.5 text-xs text-muted">{callback.detail}</p>
          </div>
        </PanelSection>

        <PanelSection title="请求的范围">
          {info.requested_scopes.length === 0 ? (
            <p className="text-sm text-muted">客户端没有声明额外范围，权限完全由下面的主机设置决定。</p>
          ) : (
            <ul className="space-y-2">
              {info.requested_scopes.map((scope) => (
                <li key={scope} className="flex gap-2">
                  <Check size={14} className="mt-0.5 shrink-0 text-accent" />
                  {/* 认识的范围给中文语义、原文降为脚注；不认识的只敢原样照抄，不替后端编语义 */}
                  {SCOPE_HINTS[scope] ? (
                    <div className="min-w-0">
                      <p className="text-sm text-text">{SCOPE_HINTS[scope]}</p>
                      <code className="font-mono text-xs break-all text-faint">{scope}</code>
                    </div>
                  ) : (
                    <code className="min-w-0 font-mono text-xs break-all text-text">{scope}</code>
                  )}
                </li>
              ))}
            </ul>
          )}
        </PanelSection>

        <PanelSection title="主机权限">
          <div className="space-y-2">
            {/* 开关横排成设置行，与令牌创建表单完全同构，避免同一套权限出现两种界面 */}
            <SettingRow
              framed
              label="允许全部主机"
              htmlFor="oauth-all-hosts"
              description={allHosts ? `可访问当前全部 ${hosts.length} 台主机，以及之后新增的主机` : '只授权下面选定的主机'}
              control={
                <Controller
                  name="all_hosts"
                  control={control}
                  render={({ field }) => (
                    <Switch
                      id="oauth-all-hosts"
                      checked={field.value}
                      onCheckedChange={(checked) => {
                        field.onChange(checked)
                        clearErrors('host_ids')
                      }}
                      disabled={pending !== null}
                    />
                  )}
                />
              }
            />
            <SettingRow
              framed
              label="允许管理主机"
              htmlFor="oauth-manage-hosts"
              description={
                <>
                  <Badge variant="warning" className="mr-1.5">
                    高权限
                  </Badge>
                  可新增、编辑、测试和删除全部 SSH 主机；不会扩大命令执行范围
                </>
              }
              control={
                <Controller
                  name="manage_hosts"
                  control={control}
                  render={({ field }) => (
                    <Switch
                      id="oauth-manage-hosts"
                      checked={field.value}
                      // 打开管理权限后主机不再必填，旧的红字校验必须跟着撤掉
                      onCheckedChange={(checked) => {
                        field.onChange(checked)
                        if (checked) clearErrors('host_ids')
                      }}
                      disabled={pending !== null}
                    />
                  )}
                />
              }
            />
            {!allHosts && (
              <Field
                label="允许主机"
                className="pt-1"
                required={!manageHosts}
                error={errors.host_ids?.message}
                hint={hosts.length === 0 ? '当前没有可授权的主机' : `已选 ${hostIds.length} 台，共 ${hosts.length} 台`}
              >
                {(id) => (
                  <Controller
                    name="host_ids"
                    control={control}
                    rules={{ validate: (value) => manageHosts || value.length > 0 || '请至少选择一台主机' }}
                    render={({ field }) => (
                      <MultiSelect
                        id={id}
                        value={field.value}
                        onChange={field.onChange}
                        invalid={Boolean(errors.host_ids)}
                        options={hosts.map((host) => ({ value: host.id, label: host.name }))}
                      />
                    )}
                  />
                )}
              </Field>
            )}
          </div>
        </PanelSection>

        <PanelSection title="MCP 工具组">
          <Field label="禁用工具组" hint="与 ONESSH_DISABLED_TOOLS 同一套分组；对该客户端隐藏并拒绝调用">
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
                    options={(info.tool_groups ?? []).map((group) => ({ value: group.name, label: group.name }))}
                  />
                )}
              />
            )}
          </Field>
        </PanelSection>

        <PanelSection
          title="命令策略"
          description="在实例策略之上进一步收紧本客户端：任何一层拒绝规则命中都会拒绝，白名单模式要求每一层都放行；令牌设置无法放宽实例策略。"
        >
          <Controller
            name="command_policy"
            control={control}
            render={({ field }) => <CommandPolicyFields value={field.value} onChange={field.onChange} />}
          />
        </PanelSection>

        <div className="space-y-3 rounded-b-lg border-t border-border bg-bg px-4 py-3">
          {/* 提交失败是服务端结果而不是字段校验，贴在按钮上方比 toast 更容易被看到 */}
          {submitError && <Alert tone="danger">{submitError}</Alert>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              size="lg"
              className="w-full sm:w-auto"
              onClick={() => void submit('deny', getValues())}
              loading={pending === 'deny'}
              disabled={pending !== null}
            >
              拒绝授权
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full sm:w-auto"
              loading={pending === 'approve'}
              disabled={pending !== null}
            >
              允许访问
            </Button>
          </div>
        </div>
      </form>
    </Panel>,
  )
}
