import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Code } from '@/components/ui/code'
import { EmptyState } from '@/components/ui/empty-state'

export function NotFoundPage() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  return (
    <div className="flex min-h-80 flex-1 flex-col items-center justify-center px-4 py-10">
      {/* 404 只是氛围字，真正要读的信息在下面两行，所以压到三级文字色 */}
      <p className="text-2xl font-semibold text-faint">404</p>
      <EmptyState
        className="pt-4"
        title="页面不存在"
        description={
          <span className="inline-flex flex-wrap items-center justify-center gap-1">
            <Code>{pathname}</Code>
            不在控制台的路由表里。
          </span>
        }
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            返回概览
          </Button>
        }
      />
    </div>
  )
}
