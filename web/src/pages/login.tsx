import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { LockKey, User } from '@phosphor-icons/react'
import { post, type ApiError } from '@/api/client'
import { LogoTile } from '@/components/brand/logo'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Code } from '@/components/ui/code'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Panel } from '@/components/ui/panel'
import { resetIdleActivity } from '@/lib/idle-lock'

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [error, setError] = useState('')
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ username: string; password: string; remember: boolean }>({
    defaultValues: {
      username: localStorage.getItem('onessh-last-user') || 'admin',
      password: '',
      remember: localStorage.getItem('onessh-login-remember') === '1',
    },
  })

  const submit = handleSubmit(async ({ username, password, remember }) => {
    setError('')
    try {
      await post('/login', { username: username.trim(), password, remember })
      localStorage.setItem('onessh-last-user', username.trim())
      // 新会话从现在开始计空闲：沿用上次留下的旧时间戳会在进入控制台的瞬间被自动锁定
      resetIdleActivity()
      // 换会话必须丢弃旧缓存，否则上一个身份的数据会闪现
      queryClient.clear()
      // from 已带查询串（OAuth 授权链接全靠它）；只认站内相对路径，"//host" 会被浏览器当协议相对 URL 跳走
      const from = (location.state as { from?: string } | null)?.from
      const back = from && from.startsWith('/') && !from.startsWith('//') ? from : '/'
      navigate(back, { replace: true })
    } catch (e) {
      // 后端 401 只会回 "Unauthorized"，直接透出对中文界面既突兀也没信息量
      const err = e as ApiError
      setError(
        err.status === 401
          ? '用户名或密码错误，请重新输入'
          : err.status === 429
            ? '登录失败次数过多，该 IP 已被临时锁定 15 分钟，请稍后再试'
            : err.message,
      )
    }
  })

  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <LogoTile className="size-10" />
          <p className="text-2xl font-semibold text-text">OneSSH</p>
          <p className="text-xs text-muted">面向 AI Agent 的 SSH 网关</p>
        </div>
        <Panel className="p-6">
          <h1 className="text-lg font-semibold text-text">登录控制台</h1>
          <p className="mt-1 text-sm text-muted">使用管理员账户登录 OneSSH 控制台</p>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <Field label="用户名" required error={errors.username?.message}>
              {(id) => (
                <Input
                  id={id}
                  autoComplete="username"
                  prefix={<User />}
                  invalid={!!errors.username}
                  {...register('username', { required: '请输入用户名' })}
                />
              )}
            </Field>
            <Field label="密码" required error={errors.password?.message}>
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoFocus
                  autoComplete="current-password"
                  placeholder="••••••••"
                  prefix={<LockKey />}
                  invalid={!!errors.password || !!error}
                  {...register('password', { required: '请输入管理员密码' })}
                />
              )}
            </Field>

            {/* 登录失败是提交结果而不是字段校验，贴在按钮上方比 toast 更容易被看到 */}
            {error && <Alert tone="danger">{error}</Alert>}

            <div className="flex items-center gap-2">
              <Controller
                control={control}
                name="remember"
                render={({ field }) => (
                  <Checkbox id="login-remember" checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                )}
              />
              <Label htmlFor="login-remember" className="font-normal text-muted">
                记住我 30 天
              </Label>
              <span className="ml-auto text-xs text-faint">公共电脑请勿勾选</span>
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting}>
              进入控制台
            </Button>
          </form>
        </Panel>
        <p className="mt-5 text-center text-xs text-faint">
          默认用户名 <Code>admin</Code>，初始密码来自启动配置 <Code>ONESSH_ADMIN_PASSWORD</Code>，可在「系统设置」中修改
        </p>
      </div>
    </main>
  )
}
