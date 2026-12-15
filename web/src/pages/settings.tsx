import { useEffect, useState } from 'react'
import {
  Check,
  ClockCounterClockwise,
  Desktop,
  DeviceMobile,
  Eye,
  EyeSlash,
  GearSix,
  Info,
  LockKey,
  SignOut,
  SlidersHorizontal,
  X,
} from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  describeUA,
  logout,
  useAccount,
  useChangePassword,
  useChangeUsername,
  useRevokeOthers,
  useRevokeSession,
  useSystemInfo,
  type AccountLogin,
} from '@/api/account'
import { Alert } from '@/components/ui/alert'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Code } from '@/components/ui/code'
import { DataTable } from '@/components/ui/data-table'
import { DescriptionList } from '@/components/ui/description-list'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/ui/page-header'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Progress } from '@/components/ui/progress'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { SettingRow } from '@/components/ui/setting-row'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs } from '@/components/ui/tabs'
import { THEME_MODES } from '@/components/ui/theme-menu'
import { cn } from '@/lib/cn'
import { formatSize } from '@/lib/file-types'
import { getIdleMinutes, setIdleMinutes } from '@/lib/idle-lock'
import { useTheme } from '@/lib/theme'
import { setUpdateCheckEnabled, UPGRADE_GUIDE_URL, useUpdateCheckEnabled, useUpdateInfo } from '@/lib/update-check'
import { RuntimeTab } from './settings-runtime'

type Tab = 'security' | 'sessions' | 'logins' | 'prefs' | 'runtime' | 'about'
const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  { id: 'security', label: '账户与密码', icon: <LockKey /> },
  { id: 'sessions', label: '登录设备', icon: <Desktop /> },
  { id: 'logins', label: '登录记录', icon: <ClockCounterClockwise /> },
  { id: 'prefs', label: '偏好设置', icon: <GearSix /> },
  { id: 'runtime', label: '运行配置', icon: <SlidersHorizontal /> },
  { id: 'about', label: '关于系统', icon: <Info /> },
]
const isTab = (value: string | null): value is Tab => TABS.some((t) => t.id === value)

const timeFmt = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const fmt = (sec: number) => (sec ? timeFmt.format(sec * 1000) : '—')
function ago(sec: number) {
  const d = Date.now() / 1000 - sec
  if (d < 90) return '刚刚'
  if (d < 3600) return `${Math.round(d / 60)} 分钟前`
  if (d < 86400) return `${Math.round(d / 3600)} 小时前`
  return `${Math.round(d / 86400)} 天前`
}

/** 密码强度：长度 + 字符种类，0–4 档 */
function strength(pw: string) {
  if (!pw) return { score: 0, label: '' }
  let score = 0
  if (pw.length >= 8) score++
  if (pw.length >= 12) score++
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length
  if (kinds >= 2) score++
  if (kinds >= 3 && pw.length >= 10) score++
  return { score, label: ['太弱', '弱', '一般', '较强', '很强'][score] }
}

/** 与后端 validatePassword 一致：按 Unicode 分小写字母、大写字母、数字、其他四类，返回出现的类别数 */
function passwordClasses(pw: string) {
  const kinds = new Set<string>()
  for (const c of pw) kinds.add(/\p{Ll}/u.test(c) ? 'lower' : /\p{Lu}/u.test(c) ? 'upper' : /\p{Nd}/u.test(c) ? 'digit' : 'other')
  return kinds.size
}

const STORE_DISABLED = '当前实例未启用账户存储：修改密码与用户名、查看登录设备与登录记录都不可用，密码只能通过 ONESSH_ADMIN_PASSWORD 设置。'

function StoreDisabledNotice() {
  return <Alert tone="warning">{STORE_DISABLED}</Alert>
}

const REASONS: Record<string, string> = {
  bad_password: '密码错误',
  bad_username: '用户名错误',
  rate_limited: '尝试过多被锁定',
  bad_current_password: '修改密码时当前密码错误',
  password_changed: '修改了密码',
}

function PasswordInput({ id, value, onChange, autoComplete, placeholder }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; placeholder?: string }) {
  const [show, setShow] = useState(false)
  return (
    <Input
      id={id}
      type={show ? 'text' : 'password'}
      value={value}
      autoComplete={autoComplete}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      suffix={
        <Button variant="ghost" size="icon-xs" onClick={() => setShow((s) => !s)} aria-label={show ? '隐藏' : '显示'} type="button">
          {show ? <EyeSlash size={14} /> : <Eye size={14} />}
        </Button>
      }
    />
  )
}

function SecurityTab() {
  const account = useAccount()
  const change = useChangePassword()
  const rename = useChangeUsername()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [username, setUsername] = useState('')
  useEffect(() => setUsername(account.data?.username ?? ''), [account.data?.username])
  const s = strength(next)
  const nextLength = Array.from(next).length
  // 规则与后端 validatePassword 保持一致：长度按字符计 8–128，四类字符至少两类
  const rules = [
    { ok: nextLength >= 8 && nextLength <= 128, label: nextLength > 128 ? '最多 128 个字符' : '至少 8 个字符' },
    { ok: passwordClasses(next) >= 2, label: '包含小写字母、大写字母、数字、符号中的两类' },
    { ok: !!next && next !== current, label: '与当前密码不同' },
    { ok: !!next && next === confirm, label: '两次输入一致' },
  ]
  const ready = !!current && rules.every((r) => r.ok)

  const submit = async () => {
    setError('')
    try {
      await change.mutateAsync({ current, new: next })
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (account.isLoading) return <Skeleton className="h-80" />
  const info = account.data
  const storeOff = !!info && !info.store_enabled
  const failed = info?.failed_24h ?? 0

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <Panel>
        <PanelHeader title="修改登录密码" description="修改后其他设备上的登录会立即失效，只保留当前这个会话。" />
        <PanelBody>
          {storeOff ? (
            <div className="max-w-md">
              <StoreDisabledNotice />
            </div>
          ) : (
            <form
              className="max-w-md space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                if (ready) void submit()
              }}
            >
              <Field label="当前密码" required>
                {(id) => <PasswordInput id={id} value={current} onChange={setCurrent} autoComplete="current-password" />}
              </Field>
              <Field label="新密码" required>
                {(id) => <PasswordInput id={id} value={next} onChange={setNext} autoComplete="new-password" />}
              </Field>
              {next && (
                <div className="space-y-1">
                  {/* 0 档也给一格，否则「太弱」时整条是空的，看不出在评估 */}
                  <Progress
                    value={(s.score + 1) / 5}
                    tone={s.score <= 1 ? 'danger' : s.score <= 3 ? 'warning' : 'success'}
                    aria-label="密码强度"
                  />
                  <p className="text-xs text-muted">强度：{s.label}</p>
                </div>
              )}
              <Field label="确认新密码" required>
                {(id) => <PasswordInput id={id} value={confirm} onChange={setConfirm} autoComplete="new-password" />}
              </Field>
              <ul className="grid gap-1 sm:grid-cols-2">
                {rules.map((r) => (
                  <li key={r.label} className={cn('flex items-center gap-1.5 text-xs', r.ok ? 'text-success' : 'text-muted')}>
                    {r.ok ? <Check size={14} /> : <span className="mx-1 size-1.5 rounded-full bg-border-strong" />}
                    {r.label}
                  </li>
                ))}
              </ul>
              {error && <Alert tone="danger">{error}</Alert>}
              <Button type="submit" variant="primary" disabled={!ready} loading={change.isPending}>
                修改密码
              </Button>
            </form>
          )}
        </PanelBody>
      </Panel>

      <div className="space-y-5">
        <Panel>
          <PanelHeader title="管理员账户" />
          <PanelBody className="space-y-3">
            <Field label="用户名" hint="登录时使用，不区分大小写">
              {(id) => <Input id={id} value={username} onChange={(e) => setUsername(e.target.value)} maxLength={32} disabled={storeOff} />}
            </Field>
            {storeOff ? (
              <p className="text-xs text-muted">未启用账户存储，用户名不可修改。</p>
            ) : (
              <Button size="sm" disabled={!username.trim() || username === info?.username} loading={rename.isPending} onClick={() => rename.mutate(username.trim())}>
                保存用户名
              </Button>
            )}
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader title="安全状态" />
          <DescriptionList
            items={[
              { label: '密码来源', value: info?.password_source === 'custom' ? '控制台设置' : '启动配置 ONESSH_ADMIN_PASSWORD' },
              { label: '上次修改', value: info?.password_changed_at ? fmt(info.password_changed_at) : '从未修改' },
              { label: '在线设备', value: storeOff ? '—' : `${info?.sessions.length ?? 0} 个` },
              { label: '24 小时失败登录', value: <span className={cn(failed > 0 && 'font-medium text-warning')}>{failed} 次</span> },
            ]}
          />
          <p className="border-t border-border px-4 py-3 text-xs leading-5 text-muted">
            忘记密码？在 <Code>.env</Code> 里加一行 <Code>ONESSH_ADMIN_RESET=1</Code> 重启一次，密码会恢复为 <Code>ONESSH_ADMIN_PASSWORD</Code> 的值（之后记得删掉这一行）。
          </p>
        </Panel>
      </div>
    </div>
  )
}

function SessionsTab() {
  const account = useAccount()
  const revoke = useRevokeSession()
  const revokeOthers = useRevokeOthers()
  const [confirmAll, setConfirmAll] = useState(false)
  if (account.isLoading) return <Skeleton className="h-60" />
  if (account.data && !account.data.store_enabled) return <StoreDisabledNotice />
  const sessions = account.data?.sessions ?? []
  return (
    <Panel className="max-w-3xl">
      <PanelHeader
        title="已登录的设备"
        description="不认识的设备请立即下线并修改密码"
        actions={
          <Button size="sm" disabled={sessions.length < 2} onClick={() => setConfirmAll(true)}>
            <SignOut size={14} />
            下线其他所有设备
          </Button>
        }
      />
      <ul className="divide-y divide-border">
        {sessions.map((s) => {
          const ua = describeUA(s.user_agent)
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className={cn('shrink-0', s.current ? 'text-accent' : 'text-muted')}>
                {ua.mobile ? <DeviceMobile size={20} /> : <Desktop size={20} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-text">
                  {ua.browser}
                  {ua.os && ` · ${ua.os}`}
                  {s.current && <Badge variant="accent">当前设备</Badge>}
                  {s.remember && <Badge appearance="outline">记住 30 天</Badge>}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  <span className="font-mono">{s.ip}</span> · 登录于 {fmt(s.created_at)} · 最近活动 {ago(s.last_seen)} · {fmt(s.expires_at)} 过期
                </p>
              </div>
              {!s.current && (
                <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>
                  <X size={14} />
                  下线
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="下线其他所有设备？"
        description="除了你正在用的这个浏览器，其他地方的登录会立即失效。"
        confirmText="全部下线"
        danger
        onConfirm={() => revokeOthers.mutateAsync()}
      />
    </Panel>
  )
}

type LoginRow = AccountLogin & { key: string }

function LoginsTab() {
  const account = useAccount()
  if (account.isLoading) return <Skeleton className="h-60" />
  if (account.data && !account.data.store_enabled) return <StoreDisabledNotice />
  const logins: LoginRow[] = (account.data?.logins ?? []).map((l, i) => ({ ...l, key: `${l.ts}-${i}` }))
  return (
    <Panel>
      <PanelHeader title="最近的登录与安全事件" description="保留最近 300 条；同一 IP 连续失败 10 次会锁定 15 分钟" />
      <DataTable
        inset
        density="compact"
        rows={logins}
        rowKey={(l) => l.key}
        empty={<EmptyState size="sm" title="暂无记录" />}
        columns={[
          { key: 'ts', title: '时间', className: 'whitespace-nowrap', render: (l) => <span className="text-muted">{fmt(l.ts)}</span> },
          {
            key: 'result',
            title: '结果',
            render: (l) =>
              l.ok ? (
                <Badge appearance="plain" variant="success" dot>
                  {l.reason ? REASONS[l.reason] ?? l.reason : '登录成功'}
                </Badge>
              ) : (
                <Badge appearance="plain" variant="danger" dot>
                  {REASONS[l.reason] ?? '登录失败'}
                </Badge>
              ),
          },
          { key: 'ip', title: 'IP', render: (l) => <span className="font-mono text-xs">{l.ip}</span> },
          {
            key: 'ua',
            title: '设备',
            className: 'hidden md:table-cell',
            render: (l) => {
              const ua = describeUA(l.user_agent)
              return (
                <span className="text-muted">
                  {ua.browser}
                  {ua.os && ` · ${ua.os}`}
                </span>
              )
            },
          },
          { key: 'username', title: '用户名', className: 'hidden lg:table-cell', render: (l) => <span className="font-mono text-xs text-muted">{l.username || '—'}</span> },
        ]}
      />
    </Panel>
  )
}

function PrefsTab() {
  const { mode, setMode } = useTheme()
  const [idle, setIdle] = useState(getIdleMinutes)
  const [remember, setRemember] = useState(() => localStorage.getItem('onessh-login-remember') === '1')
  const updateCheck = useUpdateCheckEnabled()
  return (
    <div className="max-w-3xl space-y-5">
      <Panel>
        <PanelHeader title="外观" />
        <PanelBody className="divide-y divide-border py-0">
          <SettingRow
            label="主题"
            description="浅色、深色，或跟随操作系统切换"
            control={
              <Segmented
                aria-label="主题"
                value={mode}
                onChange={setMode}
                options={THEME_MODES.map((m) => ({ value: m.value, label: m.label }))}
              />
            }
          />
          <SettingRow
            label="有新版本时在左上角提示"
            htmlFor="pref-update-check"
            description="由浏览器直接查询 GitHub 最新发布（api.github.com），每 12 小时一次，网关服务器不发起对外请求"
            control={<Switch id="pref-update-check" checked={updateCheck} onCheckedChange={setUpdateCheckEnabled} />}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader title="登录" />
        <PanelBody className="divide-y divide-border py-0">
          <SettingRow
            label="自动锁定"
            htmlFor="pref-idle"
            description="一段时间没有操作就自动退出登录（只对本浏览器生效），退出时会关闭本页打开的终端会话。"
            control={
              <Select
                id="pref-idle"
                className="w-36"
                value={idle}
                onChange={(v) => {
                  setIdle(v)
                  setIdleMinutes(v)
                  toast.success(v ? `已设置：${v} 分钟无操作自动退出` : '已关闭自动锁定')
                }}
                options={[
                  { value: 0, label: '从不' },
                  { value: 15, label: '15 分钟' },
                  { value: 30, label: '30 分钟' },
                  { value: 60, label: '1 小时' },
                  { value: 240, label: '4 小时' },
                ]}
              />
            }
          />
          <SettingRow
            label="登录页默认勾选「记住我 30 天」"
            htmlFor="pref-remember"
            description="不勾选时登录 24 小时后过期"
            control={
              <Switch
                id="pref-remember"
                checked={remember}
                onCheckedChange={(v) => {
                  setRemember(v)
                  localStorage.setItem('onessh-login-remember', v ? '1' : '0')
                }}
              />
            }
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader title="本地数据" />
        <PanelBody className="py-0">
          <SettingRow
            label="本地缓存"
            description="文件管理的标签页、收藏目录、终端快捷命令与配色都保存在浏览器里。"
            control={
              <Button
                size="sm"
                onClick={() => {
                  for (const key of Object.keys(localStorage)) if (key.startsWith('onessh-files') || key.startsWith('onessh-term')) localStorage.removeItem(key)
                  toast.success('已清除，刷新页面后生效')
                }}
              >
                清除文件与终端的本地设置
              </Button>
            }
          />
        </PanelBody>
      </Panel>
    </div>
  )
}

/** 「关于」页的更新状态：有新版本时给出发布说明与升级方法两个出口 */
function UpdateStatus() {
  const { enabled, release, latest, available } = useUpdateInfo()
  if (!release) return <span className="text-muted">开发构建，不检查更新</span>
  if (!enabled) return <span className="text-muted">已关闭（偏好设置中开启）</span>
  if (latest.isPending) return <span className="text-muted">检查中…</span>
  if (latest.isError) return <Alert tone="warning">无法访问 GitHub，检查失败</Alert>
  if (!available) return <Alert tone="success">已是最新（{latest.data.version}）</Alert>
  return (
    <Alert
      tone="info"
      title={`新版本 ${available.version} 可用`}
      action={
        <span className="flex gap-3">
          <a href={available.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
            发布说明
          </a>
          <a href={UPGRADE_GUIDE_URL} target="_blank" rel="noreferrer" className="text-accent hover:underline">
            升级方法
          </a>
        </span>
      }
    />
  )
}

function AboutTab() {
  const sys = useSystemInfo()
  if (sys.isLoading) return <Skeleton className="h-60" />
  const s = sys.data
  if (!s) return null
  return (
    <Panel className="max-w-3xl">
      <PanelHeader title="关于系统" />
      <DescriptionList
        items={[
          { label: '版本', value: s.version, mono: true },
          { label: '更新', value: <UpdateStatus /> },
          { label: '运行时长', value: ago(s.started_at).replace('前', '') },
          { label: '启动时间', value: fmt(s.started_at) },
          { label: '监听地址', value: s.listen, mono: true },
          { label: '数据目录', value: s.data_dir, mono: true },
          { label: '数据库大小', value: formatSize(s.db_bytes) },
          { label: '主密钥来源', value: s.master_key_source },
          { label: '运行平台', value: `${s.platform} · ${s.go_version} · PID ${s.pid}` },
          { label: '纳管资源', value: `${s.hosts} 台主机 · ${s.keys} 把密钥 · ${s.tokens} 个令牌` },
        ]}
      />
    </Panel>
  )
}

const CONTENT: Record<Tab, () => React.ReactNode> = {
  security: () => <SecurityTab />,
  sessions: () => <SessionsTab />,
  logins: () => <LoginsTab />,
  prefs: () => <PrefsTab />,
  runtime: () => <RuntimeTab />,
  about: () => <AboutTab />,
}

export function SettingsPage() {
  const [params, setParams] = useSearchParams()
  // 非法取值一律当作 security，左侧标签与内容保持一致
  const raw = params.get('tab')
  const tab: Tab = isTab(raw) ? raw : 'security'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const account = useAccount()
  const failed = account.data?.failed_24h ?? 0
  return (
    <>
      <PageHeader
        title="系统设置"
        subtitle={`以 ${account.data?.username ?? 'admin'} 身份登录 · 账户安全、登录设备与偏好`}
        actions={
          <Button
            onClick={async () => {
              await logout()
              qc.clear()
              navigate('/login', { replace: true })
            }}
          >
            <SignOut />
            退出登录
          </Button>
        }
      />
      <div className="grid flex-1 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <div className="min-w-0 border-b border-border p-2 lg:border-r lg:border-b-0 lg:p-3">
          <Tabs
            orientation="vertical"
            aria-label="设置分区"
            value={tab}
            onChange={(t) => setParams({ tab: t }, { replace: true })}
            items={TABS.map((t) => ({
              value: t.id,
              label: t.label,
              icon: <span className="text-muted">{t.icon}</span>,
              badge:
                t.id === 'logins' && failed > 0 ? (
                  <Badge variant="warning">{failed}</Badge>
                ) : t.id === 'sessions' && account.data ? (
                  <span className="text-xs text-faint">{account.data.sessions.length}</span>
                ) : undefined,
            }))}
          />
        </div>
        <div className="min-w-0 space-y-5 px-4 py-5 md:px-6">{CONTENT[tab]()}</div>
      </div>
    </>
  )
}
