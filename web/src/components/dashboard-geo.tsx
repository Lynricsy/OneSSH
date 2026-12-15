import { WarningCircle } from '@phosphor-icons/react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { CountryFlag } from '@/components/country-flag'
import { LatencyPill } from '@/components/location-cell'
import { WorldMap, type MapPoint } from '@/components/world-map'
import { EmptyState } from '@/components/ui/empty-state'
import { Panel, PanelGrid, PanelHeader } from '@/components/ui/panel'
import { Skeleton } from '@/components/ui/skeleton'
import { toneVar } from '@/lib/tone'
import { latencyTone, placeLabel, useServerLocations } from '@/lib/use-locations'

const linkClass = 'text-xs font-medium text-accent underline-offset-2 hover:underline'

/** 概览页的「主机分布 + 网关延迟」一行；单独成块以便和地图数据一起按需加载 */
export default function DashboardGeo() {
  const navigate = useNavigate()
  const data = useServerLocations()
  const points: MapPoint[] = data.locations.map((loc) => ({
    key: loc.key,
    lat: loc.lat,
    lon: loc.lon,
    color: loc.latency != null ? toneVar(latencyTone({ latency_ms: loc.latency }).tone) : 'var(--accent)',
    title: loc.hosts.length > 1 ? `${loc.city || loc.country} ×${loc.hosts.length}` : loc.hosts[0].host,
    subtitle: `${loc.city ? `${loc.city} · ` : ''}${loc.country}`,
    lines: loc.hosts.map((h) => h.host),
    count: loc.hosts.length,
  }))
  // 不可达的主机排最前：列表只显示前 7 台，按延迟升序截断会让宕机的服务器最先消失
  const ranked = [...data.all].sort((a, b) => {
    const ia = data.latencyById.get(a.host_id)
    const ib = data.latencyById.get(b.host_id)
    const downA = latencyTone(ia).level === 'down'
    const downB = latencyTone(ib).level === 'down'
    if (downA !== downB) return downA ? -1 : 1
    return (ia?.latency_ms ?? Number.MAX_SAFE_INTEGER) - (ib?.latency_ms ?? Number.MAX_SAFE_INTEGER)
  })
  const shown = ranked.slice(0, 7)

  return (
    <PanelGrid className="xl:grid-cols-3">
      <Panel flush className="flex flex-col xl:col-span-2">
        <PanelHeader
          title="主机分布"
          description={`${data.countries.length} 个国家/地区 · ${data.cityCount} 座城市 · ${data.located.length} 台已定位`}
          actions={
            <Link to="/map" className={linkClass}>
              打开地图
            </Link>
          }
        />
        {data.geo.isError ? (
          // 请求失败不能落到「暂无定位数据」，那等于说没有服务器
          <EmptyState
            className="flex-1"
            icon={<WarningCircle size={20} />}
            title="位置数据加载失败"
            description={(data.geo.error as Error).message}
            action={
              <Button size="sm" onClick={() => void data.geo.refetch()}>
                重试
              </Button>
            }
          />
        ) : (
          <div className="grid flex-1 gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_13rem]">
            {data.geo.isLoading ? (
              <Skeleton className="aspect-[960/500] w-full" />
            ) : (
              <WorldMap
                points={points}
                countries={data.countryStats}
                origin={data.origin ? { lat: data.origin.lat, lon: data.origin.lon, title: 'OneSSH 网关', subtitle: placeLabel(data.origin) } : undefined}
                interactive={false}
                onSelect={(key) => {
                  const loc = data.locations.find((l) => l.key === key)
                  if (loc) navigate(`/map?host=${loc.hosts[0].host_id}`)
                }}
              />
            )}
            <ul className="divide-y divide-border self-start">
              {data.countries.slice(0, 6).map((country) => (
                <li key={country.code || country.name} className="flex items-center gap-2 py-1.5 text-sm">
                  <CountryFlag code={country.code} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-text">{country.name}</span>
                    <span className="block truncate text-xs text-muted">{country.cities.join('、') || '—'}</span>
                  </span>
                  <span className="font-medium text-text">{country.hosts.length}</span>
                </li>
              ))}
              {!data.geo.isLoading && data.countries.length === 0 && (
                <li className="py-6 text-center text-xs text-muted">暂无定位数据</li>
              )}
              {data.unlocated.length > 0 && (
                <li className="py-1.5">
                  <Link to="/map" className={linkClass}>
                    {data.unlocated.length} 台未定位，去标注 →
                  </Link>
                </li>
              )}
              {!data.autoLookup && (
                <li className="py-1.5 text-xs text-faint">自动定位未启用（可在系统设置 → 运行配置中开启），可手动标注位置</li>
              )}
            </ul>
          </div>
        )}
      </Panel>

      <Panel flush className="flex flex-col">
        <PanelHeader
          title="网关延迟"
          description={data.avgLatency != null ? `平均 ${data.avgLatency} ms · 每分钟刷新` : '网关到 SSH 服务的响应时间'}
        />
        <ul className="divide-y divide-border px-4">
          {shown.map((h) => (
            <li key={h.host_id} className="flex items-center gap-2 py-2 text-sm">
              <CountryFlag code={h.country_code} />
              <span className="min-w-0 flex-1 truncate text-text">{h.host}</span>
              <LatencyPill item={data.latencyById.get(h.host_id)} />
            </li>
          ))}
          {ranked.length > shown.length && (
            <li className="py-2 text-center">
              <Link to="/map" className={linkClass}>
                另有 {ranked.length - shown.length} 台 →
              </Link>
            </li>
          )}
          {data.latency.isLoading &&
            Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="py-2">
                <Skeleton className="h-5" />
              </li>
            ))}
          {data.geo.isError ? (
            <li className="py-6 text-center text-xs text-danger">主机列表加载失败</li>
          ) : (
            !data.geo.isLoading &&
            !data.latency.isLoading &&
            ranked.length === 0 && <li className="py-6 text-center text-xs text-muted">暂无主机</li>
          )}
        </ul>
      </Panel>
    </PanelGrid>
  )
}
