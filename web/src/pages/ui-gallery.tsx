import { Cube, FolderSimple, HardDrives, Key, MagnifyingGlass, Plus, Terminal, Trash } from '@phosphor-icons/react'
import { useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { useConfirm } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ChartLegend, ChartTooltip, chartColor } from '@/components/ui/chart'
import { Checkbox } from '@/components/ui/checkbox'
import { Code } from '@/components/ui/code'
import { CodeBlock } from '@/components/ui/code-block'
import { DataTable } from '@/components/ui/data-table'
import { DescriptionList } from '@/components/ui/description-list'
import { Dialog } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { MultiSelect } from '@/components/ui/multi-select'
import { OptionCards } from '@/components/ui/option-cards'
import { Panel, PanelBody, PanelGrid, PanelHeader, PanelSection } from '@/components/ui/panel'
import { Progress } from '@/components/ui/progress'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { SettingRow } from '@/components/ui/setting-row'
import { Sheet } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { StatRow } from '@/components/ui/stat-row'
import { Switch } from '@/components/ui/switch'
import { TabStrip, TabStripClose, TabStripItem } from '@/components/ui/tab-strip'
import { Tabs } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { ThemeMenu } from '@/components/ui/theme-menu'
import { Toolbar } from '@/components/ui/toolbar'
import { Tooltip } from '@/components/ui/tooltip'
import type { Tone } from '@/lib/tone'

/** 开发专用的组件画廊（仅 DEV 构建注册 /__ui 路由），用于截图巡检共享组件的全部变体 */

const TONES: Tone[] = ['default', 'accent', 'success', 'warning', 'danger', 'info']

type Row = { id: number; name: string; addr: string; status: Tone; label: string }
const ROWS: Row[] = [
  { id: 1, name: 'hk-edge-01', addr: '203.0.113.10', status: 'success', label: '健康' },
  { id: 2, name: 'tokyo-db-primary', addr: '198.51.100.24', status: 'warning', label: '偏高' },
  { id: 3, name: 'fra-worker-07', addr: '192.0.2.77', status: 'danger', label: '告警' },
]

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-b border-border px-4 py-5 md:px-6">
      <h2 className="text-sm font-semibold text-text">{title}</h2>
      {children}
    </section>
  )
}

export default function UiGallery() {
  const [dialog, setDialog] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [seg, setSeg] = useState<'1h' | '6h' | '24h'>('1h')
  const [tab, setTab] = useState<'a' | 'b' | 'c'>('a')
  const [vtab, setVtab] = useState<'a' | 'b' | 'c'>('a')
  const [option, setOption] = useState<'generate' | 'import'>('generate')
  const [select, setSelect] = useState<string | undefined>('key')
  const [multi, setMulti] = useState<string[]>(['prod'])
  const [checked, setChecked] = useState(true)
  const [on, setOn] = useState(true)
  const [selected, setSelected] = useState<Set<number>>(new Set([2]))
  const [stat, setStat] = useState('在役主机')
  const [confirm, confirmElement] = useConfirm()

  return (
    <div className="min-h-dvh bg-surface text-text">
      <header className="flex min-h-14 items-center gap-4 border-b border-border px-4 py-2.5 md:px-6">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">UI Gallery</h1>
          <p className="truncate text-xs text-muted">共享组件的全部变体、尺寸与状态</p>
        </div>
        <ThemeMenu />
      </header>

      <StatRow
        items={[
          { label: '在役主机', value: 5, hint: '另有 1 台已归档', onClick: () => setStat('在役主机'), active: stat === '在役主机' },
          { label: '平均 CPU', value: '49.6%', hint: '峰值 internal-builder', onClick: () => setStat('平均 CPU'), active: stat === '平均 CPU' },
          { label: '最高磁盘', value: '86.2%', tone: 'warning', hint: 'hk-edge-01' },
          { label: '异常退出', value: 1, tone: 'danger' },
          { label: '正常', value: 3, tone: 'success' },
        ]}
      />
      <StatRow loading items={[{ label: '加载中', value: 0 }, { label: '加载中 2', value: 0 }, { label: '加载中 3', value: 0 }]} />
      <Toolbar>
        <Input prefix={<MagnifyingGlass />} placeholder="搜索名称、地址…" className="w-full sm:w-64" aria-label="搜索" />
        <Select
          className="w-40"
          value={select}
          onChange={setSelect}
          options={[
            { value: 'key', label: 'SSH 密钥' },
            { value: 'password', label: '密码' },
          ]}
        />
        <div className="ml-auto">
          <Button variant="primary">
            <Plus /> 添加主机
          </Button>
        </div>
      </Toolbar>

      <DataTable
        columns={[
          { key: 'name', title: '主机', render: (r) => <span className="font-medium">{r.name}</span> },
          { key: 'addr', title: '地址', render: (r) => <span className="font-mono text-xs text-muted">{r.addr}</span> },
          { key: 'status', title: '状态', render: (r) => <Badge appearance="plain" variant={r.status} dot>{r.label}</Badge> },
          { key: 'cpu', title: 'CPU', render: (r) => <Progress className="w-16" value={r.id / 4} tone={r.status === 'danger' ? 'danger' : 'accent'} aria-label="CPU" /> },
        ]}
        rows={ROWS}
        rowKey={(r) => r.id}
        selection={{ selected, onChange: setSelected, label: (r) => `选择主机 ${r.name}` }}
        renderCard={(r) => (
          <div className="space-y-1">
            <p className="font-medium">{r.name}</p>
            <Badge appearance="plain" variant={r.status} dot>{r.label}</Badge>
          </div>
        )}
      />

      <Section title="按钮">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary">主要</Button>
          <Button>描边（默认）</Button>
          <Button variant="ghost">幽灵</Button>
          <Button variant="danger">危险</Button>
          <Button variant="link">链接按钮</Button>
          <Button variant="primary" loading>保存中</Button>
          <Button disabled>禁用</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">小号</Button>
          <Button size="md">中号</Button>
          <Button size="lg" variant="primary">大号</Button>
          <Button size="icon" aria-label="终端"><Terminal /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="删除"><Trash /></Button>
          <Button size="icon-xs" variant="ghost" aria-label="新建"><Plus size={14} /></Button>
        </div>
      </Section>

      <Section title="徽章与提示">
        <div className="flex flex-wrap items-center gap-2">
          {TONES.map((t) => <Badge key={t} variant={t}>{t}</Badge>)}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {TONES.map((t) => <Badge key={t} variant={t} appearance="plain" dot>{t}</Badge>)}
          <Badge appearance="outline">环境变量</Badge>
          <Kbd>Ctrl K</Kbd>
          <Kbd>Esc</Kbd>
          <Code copyable>ssh-ed25519 AAAAC3Nza…</Code>
          <Spinner className="size-4 text-accent" />
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <Alert tone="info" title="提示">支持 OAuth 的客户端只需填写 URL。</Alert>
          <Alert tone="success">已是最新版本。</Alert>
          <Alert tone="warning" action={<Button size="sm">重新加载</Button>}>文件已被其他人修改。</Alert>
          <Alert tone="danger" title="保存失败">网络错误，请重试。</Alert>
        </div>
      </Section>

      <Section title="表单控件">
        <div className="grid max-w-3xl gap-4 md:grid-cols-2">
          <Field label="名称" required>{(id) => <Input id={id} placeholder="例如 hk-edge-01" />}</Field>
          <Field label="地址" error="请填写地址">{(id) => <Input id={id} invalid />}</Field>
          <Field label="密码" hint="留空保留原密码">
            {(id) => <Input id={id} type="password" suffix={<Button variant="ghost" size="icon-xs" aria-label="显示">·</Button>} />}
          </Field>
          <Field label="禁用">{(id) => <Input id={id} disabled value="不可编辑" readOnly />}</Field>
          <Field label="标签">
            {(id) => (
              <MultiSelect
                id={id}
                value={multi}
                onChange={setMulti}
                options={['prod', 'staging', 'db', 'edge'].map((v) => ({ value: v, label: v }))}
                placeholder="选择标签"
              />
            )}
          </Field>
          <Field label="私钥">{(id) => <Textarea id={id} rows={3} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />}</Field>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-2">
            <Checkbox id="g-check" checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
            <label htmlFor="g-check" className="text-sm">记住我</label>
          </span>
          <Checkbox checked="indeterminate" aria-label="半选" />
          <Checkbox checked={false} disabled aria-label="禁用" />
          <Switch checked={on} onCheckedChange={setOn} />
          <Switch checked={false} onCheckedChange={() => undefined} disabled />
        </div>
        <div className="max-w-xl space-y-2">
          <SettingRow framed label="资源监控" description="定期采集 CPU、内存、负载与磁盘" htmlFor="g-switch" control={<Switch id="g-switch" checked={on} onCheckedChange={setOn} />} />
          <OptionCards
            aria-label="模式"
            value={option}
            onChange={setOption}
            options={[
              { value: 'generate', title: '生成新密钥', description: '服务端生成 ed25519', icon: <Key /> },
              { value: 'import', title: '导入私钥', description: '粘贴或拖入私钥文件', icon: <FolderSimple /> },
            ]}
          />
        </div>
      </Section>

      <Section title="分段、标签、标签条">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented aria-label="时间范围" value={seg} onChange={setSeg} options={[{ value: '1h', label: '1 小时' }, { value: '6h', label: '6 小时' }, { value: '24h', label: '24 小时' }]} />
          <Segmented size="sm" aria-label="布局" value={seg} onChange={setSeg} options={[{ value: '1h', label: <Cube />, title: '单栏' }, { value: '6h', label: <HardDrives />, title: '双栏' }, { value: '24h', label: <Terminal />, title: '四宫格' }]} />
        </div>
        <Tabs aria-label="示例标签" value={tab} onChange={setTab} items={[{ value: 'a', label: '通用 JSON' }, { value: 'b', label: 'Claude Code' }, { value: 'c', label: 'Codex', badge: <Badge variant="warning">2</Badge> }]} />
        <div className="max-w-56">
          <Tabs orientation="vertical" aria-label="设置分区" value={vtab} onChange={setVtab} items={[{ value: 'a', label: '账户与密码', icon: <Key /> }, { value: 'b', label: '登录设备', icon: <Terminal />, badge: <span className="text-xs text-faint">2</span> }, { value: 'c', label: '偏好设置', icon: <Cube /> }]} />
        </div>
        <TabStrip>
          <TabStripItem active emphasized>
            <span className="truncate">hk-edge-01 · app</span>
            <TabStripClose aria-label="关闭标签" />
          </TabStripItem>
          <TabStripItem>
            <span className="truncate">tokyo-db · ~</span>
            <TabStripClose aria-label="关闭标签" />
          </TabStripItem>
          <TabStripItem dropTarget>
            <span className="truncate">拖入目标</span>
          </TabStripItem>
        </TabStrip>
      </Section>

      <Section title="浮层">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setDialog(true)}>打开对话框</Button>
          <Button onClick={() => setSheet(true)}>打开抽屉</Button>
          <Button variant="danger" onClick={() => void confirm({ title: '删除主机？', description: '此操作不可撤销', danger: true })}>
            确认框
          </Button>
          {confirmElement}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>菜单</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>主机</DropdownMenuLabel>
              <DropdownMenuItem>编辑</DropdownMenuItem>
              <DropdownMenuItem>重置指纹</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger>删除</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip content="提示文字" side="top">
            <Button variant="ghost">悬停提示</Button>
          </Tooltip>
        </div>
        <Dialog
          open={dialog}
          onOpenChange={setDialog}
          title="添加主机"
          description="填写 SSH 目标与认证方式"
          footer={
            <>
              <Button variant="ghost" onClick={() => setDialog(false)}>取消</Button>
              <Button variant="primary" onClick={() => setDialog(false)}>保存</Button>
            </>
          }
        >
          <Field label="名称">{(id) => <Input id={id} />}</Field>
        </Dialog>
        <Sheet open={sheet} onOpenChange={setSheet} title="审计详情" width="min(480px, 92vw)">
          <DescriptionList items={[{ label: '工具', value: 'exec', mono: true }, { label: '主机', value: 'hk-edge-01' }, { label: '耗时', value: '812 ms' }]} />
        </Sheet>
      </Section>

      <Section title="内容块">
        <div className="grid gap-4 md:grid-cols-2">
          <CodeBlock label="MCP 地址">http://127.0.0.1:8866/mcp</CodeBlock>
          <CodeBlock label="输出" tone="terminal" clamp>{' 10:21:04 up 41 days,  load average: 0.82, 0.71, 0.66\nFilesystem  Size  Used Avail Use%\n/dev/vda1    96G   83G   13G  86%'}</CodeBlock>
          <DescriptionList layout="grid" columns="grid-cols-2 md:grid-cols-3" items={[{ label: '系统', value: 'Ubuntu 24.04' }, { label: '内核', value: '6.8.0-45', mono: true }, { label: '空值', value: '' }]} />
          <div className="space-y-2">
            <Progress value={0.42} aria-label="进度 1" />
            <Progress value={0.8} tone="warning" aria-label="进度 2" />
            <Progress value={0.95} tone="danger" aria-label="进度 3" />
            <Progress value={0.3} tone="neutral" aria-label="进度 4" />
            <Skeleton className="h-6" />
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-6">
          <ChartTooltip active label="10:20" payload={[{ name: 'hk-edge-01', value: 42.3, color: chartColor(0) }, { name: 'tokyo-db', value: 58.1, color: chartColor(1) }]} />
          <ChartLegend items={Array.from({ length: 8 }, (_, i) => ({ label: `序列 ${i + 1}`, color: chartColor(i) }))} />
        </div>
      </Section>

      <PanelGrid className="md:grid-cols-3">
        <Panel flush className="md:col-span-2">
          <PanelHeader title="资源趋势" description="近 1 小时" actions={<Segmented size="sm" aria-label="指标" value={seg} onChange={setSeg} options={[{ value: '1h', label: 'CPU' }, { value: '6h', label: '内存' }, { value: '24h', label: '负载' }]} />} />
          <PanelBody>
            <EmptyState size="sm" title="暂无数据" description="开启监控后这里会出现折线" />
          </PanelBody>
        </Panel>
        <Panel flush>
          <PanelHeader title="主机健康" />
          <PanelBody>
            <EmptyState icon={<HardDrives />} title="还没有主机" description="添加第一台主机开始使用" action={<Button variant="primary" size="sm">添加主机</Button>} />
          </PanelBody>
        </Panel>
      </PanelGrid>

      <div className="max-w-xl px-4 py-5 md:px-6">
        <Panel>
          <PanelHeader title="修改登录密码" actions={<Button size="sm">全部下线</Button>} />
          <PanelSection title="回调地址" description="授权完成后跳回此地址">
            <Code>http://127.0.0.1:33418/callback</Code>
          </PanelSection>
          <PanelSection title="主机权限">
            <SettingRow label="全部主机" control={<Switch checked={on} onCheckedChange={setOn} />} />
          </PanelSection>
        </Panel>
      </div>
    </div>
  )
}
