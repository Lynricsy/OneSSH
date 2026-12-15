import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { Check, ClipboardText, Copy, Key, LockKey, Plus, Sparkle, Trash, UploadSimple } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useCreateKey, useDeleteKey, useDeleteKeys, useHosts, useKeys } from '@/api/queries'
import type { KeyPayload, SSHKey } from '@/api/types'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { OptionCards } from '@/components/ui/option-cards'
import { PageHeader } from '@/components/ui/page-header'
import { SelectionBar } from '@/components/ui/selection-bar'
import { StatRow } from '@/components/ui/stat-row'
import { Textarea } from '@/components/ui/textarea'
import { KeyFileDrop } from '@/components/key-file-drop'
import { cn } from '@/lib/cn'
import { copyText } from '@/lib/clipboard'
import { formatTime } from '@/lib/format'
import {
  algorithmLabel,
  fingerprintOf,
  inspectKeyText,
  keyNameFromFile,
  uniqueKeyName,
  type LoadedKeyFile,
} from '@/lib/ssh-key-file'

type KeyFormValues = {
  name: string
  mode: KeyPayload['mode']
  private_key: string
  passphrase: string
}

const defaultValues: KeyFormValues = {
  name: '',
  mode: 'generate',
  private_key: '',
  passphrase: '',
}

function useFingerprint(publicKey: string) {
  const [value, setValue] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void fingerprintOf(publicKey).then((fp) => alive && setValue(fp))
    return () => {
      alive = false
    }
  }, [publicKey])
  return value
}

/** 公钥首段是算法标识，第二段 base64 才是真正需要核对的材料（末尾注释不参与核对） */
function splitPublicKey(publicKey: string) {
  const [first = '', second] = publicKey.trim().split(/\s+/)
  return second ? { algorithm: first, material: second } : { algorithm: 'ssh-key', material: first }
}

/** 指纹异步计算（非安全上下文拿不到 crypto.subtle 时为空），抽成小组件才能按行调用 hook */
function KeyFingerprint({ publicKey }: { publicKey: string }) {
  const fingerprint = useFingerprint(publicKey)
  if (!fingerprint) return <span className="text-xs text-faint">—</span>
  return (
    <span className="block max-w-40 truncate font-mono text-xs text-muted" title={fingerprint}>
      {fingerprint}
    </span>
  )
}

/** 使用该密钥的主机：最多列 3 个，其余折成 +N */
function KeyUsage({ usedBy }: { usedBy: string[] }) {
  if (usedBy.length === 0) return <span className="text-xs text-faint">暂无主机使用</span>
  return (
    <div className="flex flex-wrap items-center gap-1" title={usedBy.join('、')}>
      {usedBy.slice(0, 3).map((name) => (
        <Badge key={name} className="max-w-40">
          <span className="truncate">{name}</span>
        </Badge>
      ))}
      {usedBy.length > 3 && <span className="text-xs text-muted">+{usedBy.length - 3}</span>}
    </div>
  )
}

export function KeysPage() {
  const keys = useKeys()
  const hosts = useHosts()
  const createKey = useCreateKey()
  const deleteKey = useDeleteKey()
  const deleteKeys = useDeleteKeys()
  const [createOpen, setCreateOpen] = useState(false)
  const [deleting, setDeleting] = useState<SSHKey | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [batchDeleting, setBatchDeleting] = useState(false)
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [file, setFile] = useState<LoadedKeyFile | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const {
    handleSubmit,
    register,
    reset,
    watch,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<KeyFormValues>({ defaultValues })
  const mode = watch('mode')
  const privateKey = watch('private_key')
  const pasted = useMemo(() => (privateKey.trim() ? inspectKeyText(privateKey) : null), [privateKey])

  /** 主机名按密钥聚合：引用关系决定删除的破坏力，表格与确认弹层都要用 */
  const usage = useMemo(() => {
    const map = new Map<number, string[]>()
    for (const host of hosts.data ?? []) {
      if (host.auth_type !== 'key' || host.key_id == null) continue
      map.set(host.key_id, [...(map.get(host.key_id) ?? []), host.name])
    }
    return map
  }, [hosts.data])
  const usageOf = (keyId: number) => usage.get(keyId)?.length ?? 0

  const total = keys.data?.length ?? 0
  const inUse = (keys.data ?? []).filter((key) => usageOf(key.id) > 0).length

  const openCreate = (initialMode: KeyPayload['mode']) => {
    reset({ ...defaultValues, mode: initialMode })
    setFile(null)
    setPasteOpen(false)
    setCreateOpen(true)
  }

  const changeCreateOpen = (open: boolean) => {
    setCreateOpen(open)
    if (!open) {
      reset(defaultValues)
      setFile(null)
    }
  }

  const loadFile = (loaded: LoadedKeyFile) => {
    setFile(loaded)
    setValue('private_key', loaded.text, { shouldValidate: true })
    setValue('passphrase', '')
    if (!getValues('name').trim()) {
      setValue(
        'name',
        uniqueKeyName(
          keyNameFromFile(loaded.fileName),
          (keys.data ?? []).map((key) => key.name),
        ),
        { shouldValidate: true },
      )
    }
  }

  const clearFile = () => {
    setFile(null)
    setValue('private_key', '')
  }

  const create = async (values: KeyFormValues) => {
    await createKey.mutateAsync({
      name: values.name.trim(),
      mode: values.mode,
      private_key: values.mode === 'import' ? values.private_key : undefined,
      passphrase: values.mode === 'import' && values.passphrase ? values.passphrase : undefined,
    })
    changeCreateOpen(false)
  }

  const copyPublicKey = async (key: SSHKey) => {
    if (!(await copyText(key.public_key))) {
      toast.error('复制失败，请手动选择文本')
      return
    }
    // 图标就地变勾比只弹 toast 更贴近操作发生的位置
    setCopiedId(key.id)
    setTimeout(() => setCopiedId((current) => (current === key.id ? null : current)), 1600)
    toast.success('公钥已复制')
  }

  const needsPassphrase = Boolean(pasted?.encrypted)

  const copyButton = (key: SSHKey) => (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`复制公钥 ${key.name}`}
      title="复制公钥"
      onClick={() => void copyPublicKey(key)}
    >
      {copiedId === key.id ? <Check className="text-success" /> : <Copy />}
    </Button>
  )

  const deleteButton = (key: SSHKey) => (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`删除密钥 ${key.name}`}
      title="删除密钥"
      onClick={() => setDeleting(key)}
    >
      <Trash />
    </Button>
  )

  const algorithmBadge = (key: SSHKey) => {
    const { algorithm } = splitPublicKey(key.public_key)
    return <Badge>{algorithmLabel(algorithm) ?? algorithm}</Badge>
  }

  const columns: Column<SSHKey>[] = [
    {
      key: 'name',
      title: '名称',
      className: 'whitespace-nowrap',
      render: (key) => <span className="font-medium">{key.name}</span>,
    },
    { key: 'algorithm', title: '算法', render: algorithmBadge },
    {
      key: 'fingerprint',
      title: '指纹',
      className: 'hidden lg:table-cell',
      render: (key) => <KeyFingerprint publicKey={key.public_key} />,
    },
    {
      key: 'public_key',
      title: '公钥',
      render: (key) => {
        const { material } = splitPublicKey(key.public_key)
        // 中间截断：首尾足够核对，完整内容走复制
        const short = material.length > 40 ? `${material.slice(0, 24)}…${material.slice(-12)}` : material
        return (
          <div className="flex items-center gap-1">
            <span className="font-mono text-xs whitespace-nowrap text-text" title={key.public_key}>
              {short}
            </span>
            {copyButton(key)}
          </div>
        )
      },
    },
    {
      key: 'used_by',
      title: '使用主机',
      render: (key) => <KeyUsage usedBy={usage.get(key.id) ?? []} />,
    },
    {
      key: 'created_at',
      title: '创建时间',
      className: 'whitespace-nowrap text-muted',
      render: (key) => formatTime(key.created_at),
    },
    {
      key: 'actions',
      title: '操作',
      className: 'w-14 text-right',
      render: (key) => <div className="flex justify-end">{deleteButton(key)}</div>,
    },
  ]

  // ?upload=1 / ?new=1 直达上传或生成弹窗（命令面板使用）
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    const intent = searchParams.get('upload') === '1' ? 'import' : searchParams.get('new') === '1' ? 'generate' : null
    if (!intent) return
    openCreate(intent)
    searchParams.delete('upload')
    searchParams.delete('new')
    setSearchParams(searchParams, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  return (
    <>
      <PageHeader
        title="密钥"
        subtitle="生成 ed25519 密钥，或上传已有的 OpenSSH / PEM 私钥文件"
        actions={
          <>
            <Button onClick={() => openCreate('import')}>
              <UploadSimple />
              上传私钥
            </Button>
            <Button variant="primary" onClick={() => openCreate('generate')}>
              <Plus />
              新建密钥
            </Button>
          </>
        }
      />

      {(keys.isLoading || total > 0) && (
        <StatRow
          loading={keys.isLoading}
          items={[
            { label: '密钥总数', value: total },
            { label: '在用', value: inUse, hint: '至少一台主机引用' },
            { label: '闲置', value: total - inUse, hint: '没有主机引用' },
          ]}
        />
      )}

      {!keys.isLoading && total === 0 ? (
        <EmptyState
          fill
          icon={<Key />}
          title="还没有密钥"
          description="生成一把 ed25519 密钥，或直接拖入已有的私钥文件。"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => openCreate('import')}>
                <UploadSimple />
                上传私钥文件
              </Button>
              <Button variant="primary" onClick={() => openCreate('generate')}>
                <Plus />
                生成第一把密钥
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={keys.data}
            rowKey={(key) => key.id}
            loading={keys.isLoading}
            selection={{ selected, onChange: setSelected, label: (key) => `选择密钥 ${key.name}` }}
            renderCard={(key) => (
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="min-w-0 truncate font-medium text-text">{key.name}</p>
                    {algorithmBadge(key)}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {copyButton(key)}
                    {deleteButton(key)}
                  </div>
                </div>
                <KeyFingerprint publicKey={key.public_key} />
                <KeyUsage usedBy={usage.get(key.id) ?? []} />
              </div>
            )}
          />
          <p className="px-4 py-3 text-xs text-faint md:px-6">
            私钥经 AES-256-GCM 加密保存，界面与 MCP 都不会返回私钥
          </p>
        </>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={changeCreateOpen}
        size="md"
        title={mode === 'import' ? '上传私钥' : '新建密钥'}
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => changeCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="create-key-form"
              loading={createKey.isPending}
            >
              {mode === 'import' ? '上传' : '生成'}
            </Button>
          </>
        }
      >
        <form id="create-key-form" className="space-y-4" onSubmit={handleSubmit(create)}>
          <OptionCards
            aria-label="模式"
            value={mode}
            onChange={(next) => setValue('mode', next)}
            options={[
              { value: 'generate', icon: <Sparkle />, title: '生成 ed25519', description: '网关内生成，只回传公钥' },
              { value: 'import', icon: <UploadSimple />, title: '上传私钥', description: '选择文件或粘贴已有私钥' },
            ]}
          />
          <Field label="名称" required error={errors.name?.message}>
            {(id) => (
              <Input
                id={id}
                placeholder="例如 deploy-ed25519"
                maxLength={64}
                invalid={Boolean(errors.name)}
                {...register('name', {
                  validate: (value) => value.trim() !== '' || '请输入名称',
                })}
              />
            )}
          </Field>
          {/* 私钥区只在上传模式下挂载（不做高度动画） */}
          {mode === 'import' && (
            <>
              <div className="space-y-2">
                <KeyFileDrop file={file} onLoad={loadFile} onClear={clearFile} />
                {!file && (
                  <Button type="button" variant="link" size="sm" onClick={() => setPasteOpen((open) => !open)}>
                    <ClipboardText size={14} />
                    {pasteOpen ? '收起粘贴框' : '或者直接粘贴私钥内容'}
                  </Button>
                )}
              </div>
              {/* 文件模式下 textarea 隐藏但仍注册，提交值来自同一个字段 */}
              <div className={cn(!file && pasteOpen ? 'block' : 'hidden')}>
                <Field
                  label="私钥内容"
                  error={errors.private_key?.message}
                >
                  {(id) => (
                    <Textarea
                      id={id}
                      rows={7}
                      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                      invalid={Boolean(errors.private_key)}
                      {...register('private_key', {
                        validate: (value) => {
                          if (getValues('mode') !== 'import') return true
                          if (!value.trim()) return '请选择私钥文件或粘贴私钥内容'
                          return inspectKeyText(value).problem ?? true
                        },
                      })}
                    />
                  )}
                </Field>
              </div>
              {/* 粘贴框收起时它的 Field 不可见，错误改挂在投放区下方 */}
              {(file || !pasteOpen) && errors.private_key?.message && (
                <p className="-mt-2 text-xs text-danger">{errors.private_key.message}</p>
              )}
              <Field
                label={needsPassphrase ? '私钥口令（检测到口令保护）' : '私钥口令'}
                required={needsPassphrase}
                error={errors.passphrase?.message}
                hint="私钥受口令保护时填写；仅用于本次解密，不会保存"
              >
                {(id) => (
                  <Input
                    id={id}
                    type="password"
                    autoComplete="new-password"
                    prefix={<LockKey size={14} />}
                    invalid={Boolean(errors.passphrase)}
                    {...register('passphrase', {
                      validate: (value) =>
                        getValues('mode') !== 'import' ||
                        !inspectKeyText(getValues('private_key')).encrypted ||
                        value !== '' ||
                        '该私钥受口令保护，请填写口令',
                    })}
                  />
                )}
              </Field>
            </>
          )}
        </form>
      </Dialog>

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button variant="danger" size="sm" onClick={() => setBatchDeleting(true)}>
          删除
        </Button>
      </SelectionBar>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="删除密钥？"
        description={
          deleting && usageOf(deleting.id) > 0
            ? `${deleting.name} 正被 ${usageOf(deleting.id)} 台主机使用，删除后这些主机将无法连接。`
            : `${deleting?.name ?? ''} 删除后无法恢复，私钥不会留有备份。`
        }
        confirmText="删除"
        danger
        onConfirm={async () => {
          if (!deleting) return
          await deleteKey.mutateAsync(deleting.id)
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
        title={`批量删除 ${selected.size} 把密钥？`}
        description="所选密钥删除后无法恢复，正使用它们的主机将无法连接。"
        confirmText="删除"
        danger
        onConfirm={async () => {
          // 失败的留在选中态，方便对照着重试
          const { failedIds } = await deleteKeys.mutateAsync([...selected])
          setSelected(new Set(failedIds))
        }}
      />
    </>
  )
}
