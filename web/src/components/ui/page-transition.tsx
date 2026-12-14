/** 旧页面根容器：给尚未迁移的页面保底留白（外壳已不带内边距）。Step 11 删除 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-5 md:px-6">{children}</div>
}
