import type { Page, Route } from '@playwright/test'
import type { AccountInfo, SystemInfo } from '../../src/api/account'
import type { FsEntry, FsListing, FsReadResult, Transfer } from '../../src/api/fs'
import type { RuntimeSettings } from '../../src/api/runtime-settings'
import type {
  Audit,
  CommandOutputChunk,
  CommandRun,
  GeoInfo,
  GeoLatency,
  GeoResponse,
  Host,
  JobStatus,
  MemoryBankStat,
  MemoryRow,
  Metric,
  OAuthAuthorizationInfo,
  SSHKey,
  Token,
  ToolGroup,
} from '../../src/api/types'
import type { SysInfo } from '../../src/components/host-profile'

/**
 * 截图巡检用的全量 API 夹具：所有 /api/ 请求都在浏览器里应答，不需要真实网关。
 * 时间单位：Metric.ts 与 Audit.Ts 为毫秒（后端 UnixMilli），其余时间戳为秒。
 */

const nowMs = Date.now()
const now = Math.floor(nowMs / 1000)
const DAY = 86_400

const hosts: Host[] = [
  { id: 1, name: 'hk-edge-01', addr: '203.0.113.10', port: 22, username: 'root', auth_type: 'key', key_id: 1, hostkey_fp: 'SHA256:3fJ1bq6m0a9VbEo2u7xkqZ1fPZpXo3m2s0c6E0r8Qdw', monitor_enabled: true, archived: false, tags: ['prod', 'edge'], created_at: now - 40 * DAY },
  { id: 2, name: 'tokyo-db-primary', addr: '198.51.100.24', port: 22, username: 'ubuntu', auth_type: 'key', key_id: 2, hostkey_fp: 'SHA256:Zk2s9q0Lr1d8PvYb4nQe7wHcT5uJm6aXo0fGi3kR2yE', monitor_enabled: true, archived: false, tags: ['prod', 'db'], created_at: now - 30 * DAY },
  { id: 3, name: 'fra-worker-07', addr: '192.0.2.77', port: 2222, username: 'deploy', auth_type: 'password', monitor_enabled: true, archived: false, tags: ['staging'], created_at: now - 20 * DAY },
  { id: 4, name: 'internal-builder', addr: '10.0.8.15', port: 22, username: 'ci', auth_type: 'key', key_id: 1, jump_host_id: 1, monitor_enabled: true, archived: false, tags: ['ci'], created_at: now - 12 * DAY },
  { id: 5, name: 'sjc-analytics-cluster-node-with-a-very-long-name-01', addr: '203.0.113.200', port: 22, username: 'root', auth_type: 'key', key_id: 3, monitor_enabled: false, archived: false, tags: [], created_at: now - 3 * DAY },
  { id: 6, name: 'legacy-mail', addr: '198.51.100.9', port: 22, username: 'root', auth_type: 'key', key_id: 2, hostkey_fp: 'SHA256:mL0dQ8pW3vZr6tYx1nB9kC4sF7gH2jA5eU0oI8yR3qT', monitor_enabled: false, archived: true, tags: ['legacy'], created_at: now - 200 * DAY },
]

const keys: SSHKey[] = [
  { id: 1, name: 'deploy-ed25519', public_key: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK8x1mQbP0fJ6zW2vY7nT4sE9cR3hA5uL0oG8iD2kXyV onessh', created_at: now - 50 * DAY },
  { id: 2, name: 'legacy-rsa', public_key: 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC7v9mXqP2wL4kR8tY1nZ6sB3cF0hJ5gD9aE2uO7iM4xW1yV8qT3rS6pN0lK5jH2gF9dC4bA7zX1wE8vU3tR6qP0oN5mL2kJ9iH4gF7eD0cB3aZ6yX legacy', created_at: now - 300 * DAY },
  { id: 3, name: 'analytics-ecdsa', public_key: 'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBF3k9mQ2wL7pR1tY8nZ4sB6cF0hJ3gD5aE9uO2iM7xW4yV1qT8rS3pN6lK0jH5gF2dC9bA4zX7wE1vU8tR3= analytics', created_at: now - 4 * DAY },
]

const tokens: Token[] = [
  { id: 1, name: 'claude-code-laptop', all_hosts: true, manage_hosts: true, disabled_tools: [], created_at: now - 25 * DAY },
  { id: 2, name: 'ci-readonly', all_hosts: false, manage_hosts: false, host_ids: [1, 4], disabled_tools: ['files', 'jobs'], created_at: now - 10 * DAY },
  { id: 3, name: 'ops-restricted', all_hosts: false, manage_hosts: false, host_ids: [2], disabled_tools: [], command_policy: { mode: 'deny', deny: ['^rm -rf', 'shutdown'], allow: [] }, created_at: now - 2 * DAY },
]

const toolGroups: ToolGroup[] = [
  { name: 'exec', tools: ['exec', 'exec_many'] },
  { name: 'files', tools: ['read_file', 'write_file', 'list_dir'] },
  { name: 'jobs', tools: ['job_start', 'job_status', 'job_logs', 'job_kill'] },
  { name: 'hosts', tools: ['host_list', 'host_add'] },
  { name: 'memory', tools: ['memory_recall', 'memory_store'] },
]

const jobs: JobStatus[] = [
  { job: { id: 'a3f1c2d4e5b6a7980011', host_id: 1, command: 'apt-get update && apt-get -y upgrade', cwd: '/root', status: 'running', exit_code: null, started_at: now - 180, finished_at: null }, log_bytes: 18_432 },
  { job: { id: 'b7e2d3c4f5a6b7c80022', host_id: 2, command: 'pg_dump -Fc app > /backup/app.dump', cwd: '/var/lib/postgresql', status: 'exited', exit_code: 0, started_at: now - 7200, finished_at: now - 6900 }, log_bytes: 2048 },
  { job: { id: 'c9a8b7c6d5e4f3a20033', host_id: 3, command: 'make release', cwd: '/srv/app', status: 'exited', exit_code: 100, started_at: now - 90_000, finished_at: now - 89_400 }, log_bytes: 640 },
]

const logChunk: CommandOutputChunk = {
  content: 'Hit:1 http://archive.ubuntu.com/ubuntu jammy InRelease\nGet:2 http://security.ubuntu.com/ubuntu jammy-security InRelease [110 kB]\nReading package lists... Done\n',
  offset_bytes: 0,
  next_offset_bytes: 180,
  total_bytes: 180,
  complete: true,
}

const auditTools = ['exec', 'exec_many', 'read_file', 'write_file', 'job_start', 'host_list']
const outcomes: Array<'ok' | 'failed' | 'denied'> = ['ok', 'ok', 'ok', 'failed', 'ok', 'denied']
const audits: Audit[] = Array.from({ length: 36 }, (_, i) => {
  const outcome = outcomes[i % outcomes.length]
  const tool = auditTools[i % auditTools.length]
  const host = hosts[i % 5]
  return {
    ID: 1000 - i,
    Ts: nowMs - i * 7 * 60_000,
    TokenID: { Int64: (i % 3) + 1, Valid: true },
    TokenName: { String: tokens[i % 3].name, Valid: true },
    Tool: tool,
    Host: { String: host.name, Valid: true },
    ParamsJSON: JSON.stringify(tool.startsWith('exec') ? { host: host.name, command: 'uptime && df -h' } : { host: host.name, path: '/etc/hosts' }),
    RunIDs: tool.startsWith('exec') ? [`run-${i}`] : undefined,
    OK: outcome === 'ok',
    Outcome: outcome,
    DenyReason: outcome === 'denied' ? '命中令牌命令策略：^rm -rf' : '',
    DurationMS: 120 + i * 37,
    BytesOut: 512 + i * 64,
  }
})

const commandRun = (id: string): CommandRun => ({
  seq: 1,
  id,
  token_id: 1,
  token_name: 'claude-code-laptop',
  tool: 'exec',
  host_id: 1,
  host: 'hk-edge-01',
  command: 'uptime && df -h',
  cwd: '/root',
  session: null,
  job_id: null,
  status: 'succeeded',
  exit_code: 0,
  stdout_preview: ' 10:21:04 up 41 days,  3:12,  1 user,  load average: 0.82, 0.71, 0.66\n',
  stderr_preview: '',
  stdout_bytes: 420,
  stderr_bytes: 0,
  output_available: true,
  output_expired: false,
  output_error: null,
  error: null,
  started_at: now - 600,
  finished_at: now - 599,
  duration_ms: 812,
})

const memories: MemoryRow[] = Array.from({ length: 14 }, (_, i) => {
  const host = i % 3 === 0 ? null : hosts[i % 2]
  return {
    id: 200 - i,
    host_id: host ? host.id : null,
    host_name: host ? host.name : null,
    content: ['Nginx 配置位于 /etc/nginx/conf.d，修改后用 nginx -t 校验再 reload。', 'PostgreSQL 数据目录在 /var/lib/postgresql/16/main，备份脚本每天 03:00 运行。', '这台机器的 Docker 使用 overlay2，磁盘紧张时先清理 /var/lib/docker/overlay2。', '部署用户 deploy 没有 sudo 权限，需要 root 操作时走跳板。'][i % 4],
    source: i % 2 ? 'agent' : 'user',
    importance: [0.9, 0.6, 0.35, 0.75][i % 4],
    veracity: ['stated', 'inferred', 'tool', 'unknown'][i % 4],
    created_at: now - i * 3600 * 5,
    updated_at: now - i * 3600 * 2,
    recall_count: (i * 3) % 11,
  }
})

const memoryStats: MemoryBankStat[] = [
  { host_id: null, host_name: null, count: 5, embedded: 5, last_written: now - 3600 },
  { host_id: 1, host_name: 'hk-edge-01', count: 5, embedded: 3, last_written: now - 7200 },
  { host_id: 2, host_name: 'tokyo-db-primary', count: 4, embedded: 0, last_written: now - 86_400 },
]

const geoBase = { archived: false, isp: 'Example Networks', org: 'Example Org', asn: 'AS64500', error: undefined, updated_at: now - 3600 }
const geoHosts: GeoInfo[] = [
  { ...geoBase, host_id: 1, host: 'hk-edge-01', addr: '203.0.113.10', ip: '203.0.113.10', country_code: 'HK', country: '香港', region: '香港', city: '香港', lat: 22.32, lon: 114.17, timezone: 'Asia/Hong_Kong', source: 'auto' },
  { ...geoBase, host_id: 2, host: 'tokyo-db-primary', addr: '198.51.100.24', ip: '198.51.100.24', country_code: 'JP', country: '日本', region: '东京都', city: '东京', lat: 35.68, lon: 139.69, timezone: 'Asia/Tokyo', source: 'auto' },
  { ...geoBase, host_id: 3, host: 'fra-worker-07', addr: '192.0.2.77', ip: '192.0.2.77', country_code: 'DE', country: '德国', region: '黑森州', city: '法兰克福', lat: 50.11, lon: 8.68, timezone: 'Europe/Berlin', source: 'auto' },
  { ...geoBase, host_id: 4, host: 'internal-builder', addr: '10.0.8.15', ip: '10.0.8.15', country_code: 'HK', country: '香港', region: '香港', city: '香港', lat: 22.3, lon: 114.2, timezone: 'Asia/Hong_Kong', source: 'manual' },
  { ...geoBase, host_id: 5, host: 'sjc-analytics-cluster-node-with-a-very-long-name-01', addr: '203.0.113.200', ip: '203.0.113.200', country_code: 'US', country: '美国', region: '加利福尼亚州', city: '圣何塞', lat: 37.34, lon: -121.89, timezone: 'America/Los_Angeles', source: 'auto' },
]
const geo: GeoResponse = {
  auto_lookup: true,
  origin: { ...geoBase, host_id: 0, host: 'gateway', addr: '', ip: '203.0.113.1', country_code: 'SG', country: '新加坡', region: '新加坡', city: '新加坡', lat: 1.35, lon: 103.82, timezone: 'Asia/Singapore', source: 'origin' },
  hosts: geoHosts,
}
const latency: GeoLatency[] = [
  { host_id: 1, latency_ms: 34, method: 'ssh', via_jump: false },
  { host_id: 2, latency_ms: 71, method: 'ssh', via_jump: false },
  { host_id: 3, latency_ms: 182, method: 'tcp', via_jump: false },
  { host_id: 4, latency_ms: 41, method: 'ssh', via_jump: true },
  { host_id: 5, latency_ms: null, via_jump: false, error: 'dial tcp: i/o timeout' },
]

/** 每台主机 96 个点，最后一个点取当前时间，否则概览会全部显示「采样中断」 */
function metricsFor(hostId: number): Metric[] {
  const base = [42, 58, 31, 77, 12][(hostId - 1) % 5]
  const disk = [86.2, 64, 48, 92, 30][(hostId - 1) % 5]
  return Array.from({ length: 96 }, (_, i) => {
    const wave = Math.sin((i + hostId * 7) / 6) * 9 + Math.cos(i / 3) * 4
    const cpu = Math.max(1, Math.min(99, base + wave))
    const memTotal = 16_384_000
    return {
      host_id: hostId,
      ts: nowMs - (95 - i) * 60_000,
      cpu_pct: Math.round(cpu * 10) / 10,
      mem_used_kb: Math.round(memTotal * (0.3 + ((base + i) % 20) / 100)),
      mem_total_kb: memTotal,
      load1: Math.round((cpu / 40) * 100) / 100,
      disks: [
        { mount: '/', used_kb: Math.round(100_000_000 * (disk / 100)), total_kb: 100_000_000 },
        { mount: '/data', used_kb: 120_000_000, total_kb: 500_000_000 },
      ],
    }
  })
}

const account: AccountInfo = {
  username: 'admin',
  password_source: 'custom',
  password_changed_at: now - 15 * DAY,
  store_enabled: true,
  sessions: [
    { id: 's1', current: true, created_at: now - 3600, last_seen: now - 30, expires_at: now + 30 * DAY, ip: '203.0.113.5', user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', remember: true },
    { id: 's2', current: false, created_at: now - 5 * DAY, last_seen: now - 2 * DAY, expires_at: now + 25 * DAY, ip: '198.51.100.77', user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile Safari/604.1', remember: false },
  ],
  logins: [
    { ts: now - 3600, ip: '203.0.113.5', user_agent: 'Mozilla/5.0 (Macintosh) Chrome/130.0', username: 'admin', ok: true, reason: '' },
    { ts: now - 7200, ip: '192.0.2.200', user_agent: 'curl/8.4.0', username: 'root', ok: false, reason: '密码错误' },
    { ts: now - 2 * DAY, ip: '198.51.100.77', user_agent: 'Mozilla/5.0 (iPhone) Mobile Safari', username: 'admin', ok: true, reason: '' },
  ],
  failed_24h: 1,
}

const system: SystemInfo = {
  version: 'dev',
  started_at: now - 3 * DAY,
  listen: ':8080',
  data_dir: '/data',
  master_key_source: 'env',
  go_version: 'go1.25.0',
  platform: 'linux/amd64',
  pid: 4242,
  db_bytes: 3_145_728,
  hosts: 6,
  keys: 3,
  tokens: 3,
  public_url: '',
}

const runtime: RuntimeSettings = {
  geoip: { value: true, locked: false },
  poll_interval: { value: 60, locked: true },
  embedding: { api_url: 'https://api.example.com/v1', model: 'text-embedding-3-small', api_key_set: true, locked: false },
  instance: {
    public_url: '',
    mcp_apps: true,
    search_helper: false,
    disabled_tools: null,
    command_policy: 'deny',
    command_deny: 3,
    command_allow: 0,
    command_env_keys: ['PATH'],
    path_policy: 'off',
    path_deny: 0,
  },
}

const transfers: Transfer[] = []

function fsEntry(dir: string, name: string, extra: Partial<FsEntry>): FsEntry {
  return { name, path: `${dir.replace(/\/$/, '')}/${name}`, size: 0, mode: '-rw-r--r--', perm: '0644', mtime: now - 3600, directory: false, symlink: false, uid: 1000, gid: 1000, ...extra }
}

function listing(path: string): FsListing {
  const dir = path || '/srv/app'
  return {
    path: dir,
    parent: dir === '/' ? '/' : dir.replace(/\/[^/]+\/?$/, '') || '/',
    home: '/root',
    truncated: false,
    entries: [
      fsEntry(dir, 'config', { directory: true, mode: 'drwxr-xr-x', perm: '0755', size: 4096 }),
      fsEntry(dir, 'logs', { directory: true, mode: 'drwxr-xr-x', perm: '0755', size: 4096 }),
      fsEntry(dir, 'current', { directory: true, symlink: true, symlink_target: '/srv/app/releases/42', mode: 'lrwxrwxrwx', perm: '0777' }),
      fsEntry(dir, '.env', { size: 412, perm: '0600', mode: '-rw-------' }),
      fsEntry(dir, 'release-2026.tar.gz', { size: 48_213_504 }),
      fsEntry(dir, 'screenshot.png', { size: 214_528 }),
      fsEntry(dir, 'docker-compose.yml', { size: 1_820 }),
      fsEntry(dir, 'main.go', { size: 6_412 }),
      fsEntry(dir, 'README.md', { size: 3_208 }),
      fsEntry(dir, 'deploy.pem', { size: 1_675, perm: '0600', mode: '-rw-------' }),
    ],
  }
}

const readResult = (path: string): FsReadResult => ({
  path,
  size: 64,
  mtime: now - 3600,
  perm: '0644',
  sha256: '0'.repeat(64),
  binary: false,
  content: 'services:\n  app:\n    image: onessh/app:latest\n',
})

const sysinfo = (hostId: number): SysInfo => ({
  host_id: hostId,
  hostname: hosts[hostId - 1]?.name ?? 'host',
  fqdn: `${hosts[hostId - 1]?.name ?? 'host'}.example.net`,
  os_name: 'Ubuntu 24.04.1 LTS',
  os_id: 'ubuntu',
  os_version: '24.04',
  os_codename: 'noble',
  kernel: '6.8.0-45-generic',
  kernel_build: '#45-Ubuntu SMP PREEMPT_DYNAMIC',
  arch: 'x86_64',
  cpu_model: 'AMD EPYC 7763 64-Core Processor',
  cpu_cores: 8,
  cpu_sockets: 1,
  cpu_mhz: 2445,
  mem_total_kb: 16_384_000,
  mem_available_kb: 9_800_000,
  swap_total_kb: 2_097_152,
  swap_free_kb: 1_900_000,
  uptime_seconds: 41 * DAY,
  boot_time: '2026-11-01 08:00:00',
  load: [0.82, 0.71, 0.66],
  virtualization: 'kvm',
  vendor: 'QEMU',
  product: 'Standard PC (Q35)',
  timezone: 'Asia/Hong_Kong',
  remote_time: '2026-12-15 10:21:04',
  users: 1,
  processes: 214,
  shell: '/bin/bash',
  identity: 'uid=0(root) gid=0(root)',
  disks: [
    { source: '/dev/vda1', fstype: 'ext4', total_kb: 100_000_000, used_kb: 86_200_000, mount: '/' },
    { source: '/dev/vdb', fstype: 'xfs', total_kb: 500_000_000, used_kb: 120_000_000, mount: '/data' },
  ],
  addrs: [
    { iface: 'eth0', addr: '203.0.113.10/24', v6: false },
    { iface: 'eth0', addr: '2001:db8::10/64', v6: true },
  ],
  gateway: '203.0.113.1',
  dns: ['1.1.1.1', '8.8.8.8'],
  ports: [
    { proto: 'tcp', addr: '0.0.0.0', port: '22', process: 'sshd' },
    { proto: 'tcp', addr: '0.0.0.0', port: '443', process: 'nginx' },
    { proto: 'tcp', addr: '127.0.0.1', port: '5432', process: 'postgres' },
  ],
  top: [
    { pid: '1123', user: 'postgres', cpu: 23.4, mem: 8.1, rss_kb: 1_320_000, comm: 'postgres' },
    { pid: '884', user: 'www-data', cpu: 9.8, mem: 1.2, rss_kb: 196_000, comm: 'nginx' },
    { pid: '1', user: 'root', cpu: 0.2, mem: 0.1, rss_kb: 12_000, comm: 'systemd' },
  ],
  services: 142,
  failed_units: ['certbot-renew.service'],
  containers: [
    { name: 'app', image: 'onessh/app:latest', status: 'Up 3 days' },
    { name: 'redis', image: 'redis:7-alpine', status: 'Up 3 days' },
  ],
  packages: 812,
  updates: 7,
  reboot_required: true,
  collected_at: now - 300,
  collect_ms: 640,
})

const oauthInfo: OAuthAuthorizationInfo = {
  client_name: 'Claude Desktop',
  client_uri: 'https://claude.ai',
  redirect_uri: 'http://127.0.0.1:33418/callback',
  requested_scopes: ['mcp'],
  hosts: hosts.filter((h) => !h.archived),
  tool_groups: toolGroups,
}

type Responder = (match: RegExpMatchArray, url: URL) => unknown

/** 只读接口表：键为去掉 /api/v1 的路径正则 */
const GET_ROUTES: Array<[RegExp, Responder]> = [
  [/^\/hosts$/, () => hosts],
  [/^\/keys$/, () => keys],
  [/^\/tokens$/, () => tokens],
  [/^\/tool-groups$/, () => toolGroups],
  [/^\/jobs$/, () => jobs],
  [/^\/jobs\/[^/]+\/logs$/, () => logChunk],
  [/^\/audit$/, () => audits],
  [/^\/audit\/tools$/, () => auditTools],
  [/^\/command-runs\/([^/]+)$/, (m) => commandRun(m[1])],
  [/^\/command-runs\/[^/]+\/output$/, () => logChunk],
  [/^\/metrics\/(\d+)$/, (m) => metricsFor(Number(m[1]))],
  [/^\/memories$/, () => memories],
  [/^\/memories\/stats$/, () => memoryStats],
  [/^\/geo$/, () => geo],
  [/^\/geo\/latency$/, () => latency],
  [/^\/account$/, () => account],
  [/^\/system$/, () => system],
  [/^\/settings\/runtime$/, () => runtime],
  [/^\/sftp\/transfers$/, () => transfers],
  [/^\/sftp\/\d+\/ls$/, (_m, url) => listing(url.searchParams.get('path') ?? '/srv/app')],
  [/^\/sftp\/\d+\/stat$/, (_m, url) => ({ exists: true, path: url.searchParams.get('path') ?? '/' })],
  [/^\/sftp\/\d+\/read$/, (_m, url) => readResult(url.searchParams.get('path') ?? '/')],
  [/^\/hosts\/(\d+)\/sysinfo$/, (m) => sysinfo(Number(m[1]))],
  [/^\/oauth\/authorization$/, () => oauthInfo],
]

export async function mockApi(page: Page): Promise<{ unmocked: string[] }> {
  const unmocked: string[] = []
  await page.route((url) => url.pathname.startsWith('/api/'), async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET') return route.fulfill({ json: {} })
    if (url.pathname === '/api/v1/events') return route.fulfill({ status: 204, body: '' })
    const path = url.pathname.replace(/^\/api\/v1/, '')
    for (const [pattern, respond] of GET_ROUTES) {
      const match = path.match(pattern)
      if (match) return route.fulfill({ json: respond(match, url) })
    }
    unmocked.push(`${request.method()} ${url.pathname}`)
    return route.fulfill({ status: 404, json: { error: 'not mocked' } })
  })
  return { unmocked }
}
