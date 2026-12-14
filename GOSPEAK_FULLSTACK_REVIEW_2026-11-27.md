# GOSpeak 全链路代码审查报告

> 生成时间：2026-11-27 · 分支 `release` @ `8db3395e` · 工作区干净（无未提交改动）

> **后续更正（2026-12-14）**：本报告中的「最终门禁全绿」仅指当时在子仓本地实跑的
> build/vet/test 命令；根仓 CI 当时六 job 全为 echo 占位，不构成真实门禁（本报告 🔵 节
> 自己记录了这一点）。根仓 CI 已于后续提交改为真实检查，`scripts/release/check-version.mjs`
> 也已从「仅告警」改为严格失败。当时被「用户要求不动」排除的两处数据库迁移
> （SFU 配置丢数据、CUID2 引用悬空）已于 2026-12-14 修复并为多表迁移补了 sqlite 测试。
> 本报告保留原文，作为历史记录阅读。

## 修复进展（2026-11-27 晚 · 三批 AgentTeams 执行完毕）

> 用户约束：**旧的数据库迁移相关一律不动**（`db_migrations.go` 及 CUID2/SFU 配置/禁言回填/dropLegacyColumns 全部排除）。

| 级别 | 总数 | 已修复 | 排除（用户要求） | 延期/待决策 |
|---|---:|---:|---:|---:|
| 🔴 必须修复 | 14 | 12 | 2（数据层两处破坏性迁移） | 0 |
| 🟡 建议修复 | 44 | 40 | 2（禁言回填、列改名） | 2（唯一索引、会话列表索引，需 DDL 决策） |
| 🔵 仅供参考 | 15 | 14 | 0 | 1（register redirectTo 未校验） |
| ❓ 待确认 | 5 | 0 | — | 5（见下节「待你决策」） |

**三批执行结果**

| 批次 | 范围 | 任务 | 验证 |
|---|---|---|---|
| 第一批 P0 | 安全/崩溃/越权/发版中断 | t1–t6 + 修正 t8–t11 | t7 pass |
| 第二批 🟡 | 实时链路、数据层、UI、a11y | t12–t16 | t17 pass |
| 第三批 🔵 | 路由守卫、后端 nit、仓库卫生、测试债 | t18–t21 + t23 | t22 pass |

**最终门禁（队长侧实跑）**：`go build ./...` ✅ · `go vet ./...` ✅ · `go test ./...` 全包 ok ✅ · `pnpm typecheck` ✅ · `pnpm test` 135 文件 / 763 用例 ✅。改动规模：server 86 文件 +2752/−680，client 31 文件 +1304/−214（另新增 40 个测试/源码文件）。

**明确未处理项**：数据层两处破坏性迁移（用户排除）、`migrateMuteUserUUID` 回填（排除）、`message_reaction.UserID` 列改名（排除）、`domain_members` 唯一索引与会话列表表达式索引（需 DDL 决策）、Swagger 生产鉴权与 ACK 协议单一事实源（需产品决策）。

---



## 一、审查范围与方法

12 个 cavecrew-reviewer 并行分头审查，覆盖「前端 → API → 服务 → 数据 → 实时 → 基础设施」全链路。每条发现均逐文件打开核对行号静态取证，按 caveman-review 单行格式输出，本报告已统一为中文并去重。

| 审查线 | 覆盖模块 | 🔴 | 🟡 | 🔵 | ❓ |
|---|---|---:|---:|---:|---:|
| 后端配置、部署、可观测性与测试 | `rev-ops-be` | 2 | 4 | 2 | 0 |
| 前端路由与页面架构 | `rev-router-fe` | 1 | 4 | 1 | 1 |
| 前端构建、依赖与测试 | `rev-fe-build` | 1 | 1 | 0 | 1 |
| 前端状态管理与数据流 | `rev-state-fe` | 1 | 4 | 1 | 0 |
| 前端 API 客户端与实时通信 | `rev-api-fe` | 1 | 3 | 2 | 0 |
| 后端业务服务与一致性 | `rev-svc-be` | 3 | 5 | 1 | 0 |
| 后端数据层、迁移与 GORM | `rev-data-be` | 2 | 7 | 1 | 0 |
| 前端 UI、可访问性与安全渲染 | `rev-ui-fe` | 0 | 3 | 0 | 0 |
| 桌面端与移动端桥接 | `rev-native` | 2 | 3 | 0 | 0 |
| 后端鉴权、权限与安全边界 | `rev-auth-be` | 0 | 3 | 2 | 1 |
| 后端路由、Handler 与中间件 | `rev-api-be` | 1 | 3 | 4 | 1 |
| 后端实时链路（WS/信令/SFU/总线） | `rev-rt-be` | 0 | 4 | 1 | 1 |
| **合计** | 12 线 | **14** | **44** | **15** | **5** |

总计 **78 条发现**。

## 二、🔴 必须修复（14 条）

按主题分组。这些是会导致崩溃、数据丢失、越权/安全事件或发版中断的问题。

### 前端 Web

- client/web/src/api/apiClient.ts:203: 🔴 bug: refresh 因断网/5xx 失败（code 非 1017）时也 redirectToLogin 并清会话，与 userStore 明确的「网络/5xx 不算会话失效」策略冲突，会把在线用户误踢下线。改为仅当 isAuthFailure(e) 为真才跳登录，其余错误保留会话直接 reject。
- client/web/src/pages/(app)/plugins/$pluginId/$:20: 🔴 bug: sandbox 缺 allow-same-origin 使同源插件 iframe 的 origin 变成 "null"，与第 32 行 event.origin===window.location.origin 校验及第 80 行 postMessage 的 targetOrigin 失配，宿主与插件的 theme/ready/browser-call 双向通信全部失效。保持沙箱并把 origin 校验改为 "null"、targetOrigin 改为 "*"（仍靠 source 与类型白名单把关），或经安全评估后加 allow-same-origin。
- client/web/src/stores/textRoomUiStore.ts:51: 🔴 bug: 搜索进行中改关键词时命中 if (get().query.trim() !== q) return，searching 永久停在 true；clearSearch 与空查询提前返回同样不复位，加载态卡死。在丢弃过期结果分支、clearSearch 及空查询返回处统一 set({ searching: false })。

### 桌面端 / 移动端

- client/desktop/overlay_avatar.go:55: 🔴 bug: 头像来自页面 Overlay.PushState（overlay.go:377），绝对 http(s) URL 原样放行后由宿主 c.client.Get 拉取（:134），恶意服务器可让原生进程请求内网/元数据地址形成 SSRF。按 proxyrules 白名单校验 host 并拒绝环回与私网，统一走后端代理取图。

### 前端共享包 / 构建 / CI

- client/.github/workflows/build-mobile.yml:132: 🔴 bug: 移动正式发版调用的 scripts/check-version.mjs 在 client/scripts 下不存在（仅 server/scripts 有），实测 MODULE_NOT_FOUND 退出 1，正式发版必中断。修复：把 check-version.mjs 补进 client/scripts，或将命令改为调用实际存在的脚本路径。
- client/packages/mobile-capabilities/src/capabilities/deeplink.ts:14: 🔴 bug: 深链接仅判断 gospeak:// 前缀，对以 / 开头输入原样返回，gospeak://invite/d/ABC123 这类非法邀请码与 //evil.com 协议相对 URL 都会变成前端导航路径，而桌面端用 36 位正则拦截（deeplink_test.go:20-21）。改用与桌面端一致的 /invite/d/[A-HJ-NP-Z2-9]{36} 正则并拒绝 // 开头。

### 后端 · 路由 / Handler / 中间件

- server/server/internal/handler/invite_handler.go:95: 🔴 bug: Disable 仅校验 body 中 domain_uuid 的权限却按 invite_id 停码，Redemptions(119) 同样按 invite_id 跨域读取，A 域管理员可停用/查询 B 域邀请码。修复：将 DomainUUID 下传 service，按 id+domain_uuid 联合校验归属后再操作。

### 后端 · 业务 / 任务 / 通知 / 审计

- server/server/internal/audit/audit.go:176: 🔴 bug: Log 在锁外读取 closed 后执行 select 发送，Stop 关闭 queue 时并发调用会触发 send on closed channel panic，可致进程崩溃。将非阻塞发送放入 s.mu 临界区并让 Stop 持同锁关闭，或改用独立 stopCh 而不关闭队列。
- server/server/internal/notify/notify.go:43: 🔴 bug: NotifyUser 投递到 __user:<uuid>，但 Hub 个人房间按 JWT 用户名加入（hub.go:299），域公告的在线推送全部落空。让 Hub.OnConnect/OnDisconnect 额外按 Claims().UserUUID 加入/离开 __user 房间，保留 identity 房间供私聊使用。
- server/server/internal/service/email_verification_service.go:163: 🔴 bug: 验证码校验失败时 _ = s.repo.Update(record) 吞掉累加错误，且读改写不原子，错误次数可被并发或 DB 故障绕过形成无限爆破。检查 Update 错误上抛 INTERNAL_ERROR，并用条件更新原子自增 attempt_count。

### 后端 · 数据层与迁移

- server/server/internal/repository/db_migrations.go:119: 🔴 bug: migrateOldSFUConfig 检测到旧主键即以 DropTable 删除 sfu_configs，未迁移 LiveKit host/key/secret，用户升级后 SFU 配置永久丢失。修复: 删表前读取旧配置，AutoMigrate 后按 provider 回填新表再删旧表。
- server/server/internal/repository/db_migrations.go:211: 🔴 bug: migrateDomainCUID2 改写 domains.uuid 仅同步 domain_members/room，domain_roles、domain_role_permissions、domain_room_groups、user_domain_layout_items、domain_join_requests、domain_invites、announcements.scope_id 仍指向旧 UUID，存量库升级后权限/布局/邀请全悬空，且逐条 Update 无事务、中途失败无法回滚。修复: 单事务内按旧 UUID 批量更新所有引用表并补多表迁移测试。

### 后端 · 配置 / 日志 / 部署 / 测试

- server/server/internal/config/config_validate.go:133: 🔴 bug: 生产校验只拒绝 default-secret，但 .env.example:83/118-119 的 JWT_KEY=please-change-me、LIVEKIT_KEY/SECRET=change-me 均可通过，照样例部署即公开签名密钥，可伪造管理员 JWT 和房间 token。修复：加入占位值黑名单并校验最小长度，LiveKit 密钥同样拒绝空值与 change-me。
- server/server/internal/logger/gin.go:35: 🔴 bug: 访问日志把完整 RawQuery 拼进 path，而 LiveKit 客户端以 /livekit/rtc/validate?access_token=... 连接（见 livekitproxy/proxy_test.go:88），每次语音连接的 JWT 会明文落盘并被 Promtail 采集。修复：记录前用脱敏函数过滤 access_token、token、code、password 等参数，只放行白名单 query。

## 三、🟡 建议修复（44 条）

能运行但脆弱：竞态、吞错、资源泄漏、不可靠校验、可观测性缺口。

### 前端 Web

- client/web/src/api/apiClient.ts:258: 🟡 bug: 网关返回 200+HTML/纯文本时 res.data 是字符串，res.data.code 为 undefined !== 0 被误判为业务失败并抛出 msg 为 undefined 的空 Error，且 __toastShown 为 false 会诱导下游重复弹空 toast。先判断 res.data 为对象且 code 为 number 再判失败，否则按成功 resolve 原值。
- client/web/src/api/apiClient.ts:56: 🟡 risk: statusFallback 无 429 分支，后端确有 HTTP 429/业务码 1017 限流，前端统一退化成「请求失败」，silentError 后台请求更是全程静默且无退避。为 429/1017 增加专门文案与退避重试，避免用户与后台对限流无感。
- client/web/src/components/invite/InviteRegisterForm.tsx:36: 🟡 risk: 密码错误只在空值时提示，但第 43 行按少于 8 位拦截，输入 1–7 位提交后静默失败，emailRequired 缺邮箱/验证码同样无反馈。修复：把 passwordError 改为 password.length < 8 时提示"密码至少 8 位"，在 blur/change 更新 touched，并为邮箱与验证码渲染错误。
- client/web/src/components/textRoom/MessageList.tsx:205: 🟡 risk: key={item.key} 实际是 TanStack Virtual 默认索引（defaultKeyExtractor = index），buildRows 生成的稳定 row.key 被浪费；加载更早消息或删消息后索引错位会复用错误节点、丢失 MessageItem 内部状态与焦点。修复：给 useVirtualizer 传 getItemKey: (i) => rows[i]?.key ?? i，并改用 key={row.key}。
- client/web/src/components/userBar.tsx:82: 🟡 risk: 用户卡片用 div role="button" 全屏遮罩关闭，无 aria-label、不响应 Esc，打开后也不把焦点移入卡片，键盘用户无法感知或便捷退出。修复：改用 Radix Popover/Dialog，或给遮罩加 aria-label、监听 Escape 关闭、打开时聚焦卡片并在关闭后还原焦点。
- client/web/src/hooks/useDeepLinkNavigation.ts:35: 🟡 risk: getInitialDeepLink() 与移动端 initial() 的 .then 无 disposed 守卫，effect 清理后晚到的启动链接仍触发路由跳转。用 let disposed = false 包裹 then 回调并在 cleanup 置位。
- client/web/src/hooks/useMobileAudioRoute.ts:26: 🟡 risk: 同一 effect 内 list().then 有 alive 检查，refresh().then(() => setCurrent(...)) 却没有，卸载后仍写 state。给该 .then 加 if (!alive) return。
- client/web/src/pages/(app)/domain.$domainUUID.tsx:14: 🟡 risk: beforeLoad 未校验 params.domainUUID 就调用 activateDomain，非法或超长参数直接进入 store 并触发成员/权限请求。先做 UUID 格式校验，失败则重定向并提示。
- client/web/src/pages/(app)/manage/route.tsx:9: 🟡 risk: beforeLoad 仅凭本地缓存 permissions 判权，会话在服务端失效/封禁/降权而缓存未清前仍可进入管理后台（(app)/route.tsx:18 同样只凭缓存 user 放行外壳），须等后台校验或 401 兜底。进入 /manage 前加一次轻量服务端会话/权限校验。
- client/web/src/pages/(app)/plugins/$pluginId/$:154: 🟡 risk: entry_url.startsWith("/") 未排除 // 协议相对 URL，服务端下发 //evil.com 时会把外部站点塞进带 allow-scripts 的 iframe。改用 new URL(entry_url, location.origin).origin === location.origin 严格校验。
- client/web/src/pages/login.tsx:154: 🟡 risk: 用 window.history.replaceState 清 ?banned=1/?oauth_error 不通知 TanStack Router，router 内部 location 与地址栏失配，影响后续守卫和导航判断（第 161 行同）。改用 router.navigate({ to: "/login", replace: true })。
- client/web/src/stores/backgroundStore.ts:159: 🟡 risk: refreshActiveBlob 无 generation 保护，快速换图/删图时先发的 getBackground() 后返回会覆盖新背景，甚至复活已删除图片。加自增 token，仅最新一次调用写 state 与 DOM。
- client/web/src/stores/chatStore.ts:744: 🟡 risk: listConversations() 失败无 catch，而 acceptPrivateMessage 等多处以 void loadConversations() 调用，产生未处理 Promise 拒绝并污染全局错误上报。给函数加 try/catch 吞错并保留缓存列表，仅由 finally 复位 loadingList。

### 桌面端 / 移动端

- client/desktop/preload_clientlog.js:26: 🟡 risk: flush 失败时把条目 unshift 回队列后直接 break 并结束本轮，未安排重试，此后若无新日志该条目永远滞留丢失。失败后 setTimeout 重新调度 flush。
- client/desktop/preload_clientlog.js:41: 🟡 risk: preload 把 __gospeakHostLog/__gospeakReportFatal（:44）装进页面主世界，页面脚本可伪造宿主日志或反复触发原生崩溃窗；且 window.mygo 让全部 13 个绑定方法（剪贴板、改服务器地址、安装更新）对页面脚本敞开。用 contextBridge 白名单仅暴露必要方法并移除全局 fatal 钩子。
- client/mobile/android/app/src/main/java/dev/gospeak/mobile/LocalProxyServer.java:503: 🟡 risk: 代理响应用 readAll 全量读入 byte[] 且无大小上限，上游返回超大 body 会 OOM，而入站请求在 :336 已限 32MB。按 MAX_BODY 限制上游响应并在超限时返回 502。

### 前端共享包 / 构建 / CI

- client/.github/workflows/version-bump.yml:94: 🟡 risk: grep -qE 把 tag 当正则且未转义元字符，而 release-naming.mjs:25 允许 semver 含 +，带 build metadata 的版本会被误判 tag 状态导致重复打 tag 或漏发版。修复：改用 grep -qF 固定串匹配，tag^{} 另行精确匹配。
- client/packages/sfu-client/src/livekit-client.ts:270: 🟡 risk: leaveRoom 的停麦/停摄像头/disconnect 连续 await 无 try/catch，设备被拔或权限撤销时前一步抛错会中断清理，track 未 stop、SFU 连接残留且错误被上层 catch(()=>{}) 吞掉。用 try/finally 包住 270-278，保证 track.stop() 与 room.disconnect() 始终执行。

### 后端 · 路由 / Handler / 中间件

- server/server/internal/handler/audit_handler.go:71: 🟡 risk: page 无上限，超大值使 (page-1)*pageSize 整数溢出为负 OFFSET，请求报错或错返首页。修复：限制 page 上限并用 int64 计算 offset。
- server/server/internal/handler/oauth_handler.go:150: 🟡 risk: code 为空的判断早于 error 参数分支，provider 返回 access_denied 时误报"code is required"，且 state Cookie 未清除。修复：将 error 分支前移，并在所有终止分支清理 state Cookie。
- server/server/internal/middleware/ratelimit.go:41: 🟡 risk: 桶表仅在超 10000 项时清理且每次最多删 500 个过期项，持续伪造不同 IP 会使 buckets 无界增长。修复：改为定时全量清扫或带容量上限的 LRU。

### 后端 · 鉴权与安全

- server/server/internal/authstate/jwt_key.go:104: 🟡 risk: RotateSigningKey 用 _ = b.AddHistoryKey(old) 吞掉错误，历史键写入失败时旧签名键缺失、过渡期 token 全部验签失败并踢掉在线会话；修复：检查该错误，失败则中止轮换并保留 active key。
- server/server/internal/livekitproxy/proxy.go:121: 🟡 risk: ServerURLForRequest 无条件采信 X-Forwarded-Host/X-Forwarded-Proto，与 gin.go:168 的可信代理配置脱节，直连端口的攻击者可注入恶意 Host 使客户端把 LiveKit JWT 发往外部主机；修复：仅对可信代理读取转发头并校验 host 白名单。
- server/server/internal/livekitproxy/proxy.go:49: 🟡 risk: allowedPath 仅对原始路径做前缀匹配，direct 剥离 /livekit 后未做 path.Clean 二次校验，编码的 .. 可绕过白名单把请求转发到 LiveKit 管理面；修复：对规范化后路径重新执行 allowedPath 并拒绝含 .. 的请求。

### 后端 · 业务 / 任务 / 通知 / 审计

- server/server/internal/jobs/mute_expiry.go:26: 🟡 bug: scan() 无 recover，单次 panic 会杀死 ticker goroutine，使过期禁言从此不再清理。在 scan() 外包 defer recover 记录日志并让循环继续。
- server/server/internal/service/invite_join_service.go:184: 🟡 bug: 失败兑换记录写在会返回错误的主事务里必然回滚，且 _ = 吞掉写入错误，审计永不落库（291 行同样）。参照 invite_service.go:162 改为独立事务写入并检查错误。
- server/server/internal/service/mute_service.go:150: 🟡 bug: IsMutedBatch 契约是按 user_uuid 查询，但唯一调用方 hub_queries.go:267 传入 identity 用户名，成员列表会把禁言用户显示成未禁言。在函数内先用 userRepo 将 identity 解析为 UUID 再查 mutes，或新增按 identity 的批量接口并让 Hub 改调。
- server/server/internal/service/mute_service.go:304: 🟡 bug: ListExpired 与 DeleteExpired 各自调用 time.Now()，两次之间到期的禁言会被删除却不在 expired 列表中，EventMuteExpired 漏发导致客户端残留静音。用同一时间快照查询并按这些 UUID 精确删除，或让删除返回被删记录后统一通知。
- server/server/internal/service/oauth_service.go:181: 🟡 bug: s.accountRepo.Update(oauthAccount) 返回值未检查，token 写库失败仍返回登录成功，后续刷新会失败。检查错误并返回 INTERNAL_ERROR。

### 后端 · 数据层与迁移

- server/server/internal/model/domain.go:38: 🟡 risk: DomainMember 的(domain_uuid,user_uuid)仅普通复合索引，AddMember 直接 Create 且 service 先查后插，并发入域会写入重复成员。修复: 改 uniqueIndex:idx_domain_member 并加幂等去重迁移。
- server/server/internal/model/message_reaction.go:8: 🟡 risk: 列名 UserID 实际存 actor.Identity(user UUID)，与全局 user_uuid 约定混用，联表与迁移易错（message_mention.go:6 同）。修复: 字段与列名改为 UserUUID 并提供迁移。
- server/server/internal/repository/conversation_repo.go:39: 🟡 risk: 会话列表按 COALESCE(last_message_at,created_at) 排序，迁移却只建 (identity_a,identity_b) 索引，会话多时全表扫描排序。修复: 建覆盖表达式/生成列的复合索引。
- server/server/internal/repository/db_migrations.go:246: 🟡 risk: migrateMuteUserUUID 用子查询回填 user_uuid，users 无对应行时写 NULL 触犯 not null 约束、重复映射触犯唯一索引，均会让启动迁移失败。修复: 回填前过滤去重，失败则跳过后续 dropLegacyColumns。
- server/server/internal/repository/db.go:100: 🟡 risk: InitDB 签名返回 error，连接/ping 失败却直接 panic，调用方无法降级或记录上下文。修复: 改为 return nil, fmt.Errorf。
- server/server/internal/repository/domain_repo.go:61: 🟡 risk: List 的 Count(&total) 未检查 Error，DB 异常时 total 静默为 0 却返回成功（user_repo.go:96、room_repo.go:87 同）。修复: 判 err 并随结果返回。
- server/server/internal/repository/mute_repo.go:94: 🟡 risk: Upsert 同一事务先删后插，并发两次禁言同一用户时第二个事务插相同 user_uuid 撞唯一索引报错。修复: 改用 ON CONFLICT (user_uuid) DO UPDATE 单语句覆盖。

### 后端 · 实时链路

- server/server/internal/bus/nats_publish.go:86: 🟡 risk: flushPending 在 NATS ReconnectHandler 回调里同步重放，每条失败 sleep 200ms×3（92 行），pending 上限 1024（nats_bus.go:14），最坏阻塞重连回调数分钟并压住订阅处理。把重放移到独立 goroutine 并设总时限，或对单轮重放限流。
- server/server/internal/signal/hub_disconnect_grace.go:54: 🟡 risk: runPendingCleanup 在 cleanupMu 内 delete key 后才做 roomHasLiveIdentity 检查并 dispatch，检查与执行分离；若重连在检查后完成 phase2 成员写入，其 cancelPendingCleanup 因 key 已删而失效，会误删刚重连的 participant。把 live 检查与 dispatch 决定纳入与 join 写入互斥的临界区，或维护 in-flight 集合让重连能取消已 pop 的清理。
- server/server/internal/signal/hub_room_join.go:81: 🟡 risk: OnRoomCreate/OnRoomJoin 在 h.mu 全局写锁内执行 bcrypt.DefaultCost（约 60–100ms），阻塞整机信令；同文件 401 行 OnRoomJoinSFU 却特意把 bcrypt 放到锁外。把 HashPassword 移到 h.mu.Lock() 之前，只把 hash 结果带入锁内。
- server/server/internal/ws/fanout.go:163: 🟡 risk: sendAll 用无缓冲 jobs + 同步 wg.Wait，慢客户端每个 sendRaw 占满 500ms（sendQueueTimeout），8 worker 串行放大；大房间/namespace 广播可阻塞 bus deliver worker 数十秒并压满 deliverCh 触发丢事件。广播路径改非阻塞入队（满即丢弃并计数），或按总时限裁剪 targets。

### 后端 · 配置 / 日志 / 部署 / 测试

- server/deploy/docker-compose.standard.yml:137: 🟡 risk: Postgres/RustFS/Grafana 默认口令为 gospeak、rustfsadmin、admin 且端口映射到宿主，启用 profile 即可弱口令登录。修复：移除默认值改为必填，由 init.sh 生成随机强口令写入 .env。
- server/deploy/docker-compose.yml:65: 🟡 risk: 精简档把 LiveKit 信令 7880 与 TURN 3478 直接发布公网，而标准档 :88 仅绑回环，两档攻击面不一致。修复：精简档同步改为 127.0.0.1:7880:7880。
- server/server/internal/config/config_test.go:258: 🟡 risk: clearConfigEnv 未清理 METRICS_TOKEN，若环境预设该值则 TestLoadRejectsProductionWithoutMetricsToken 静默失效，生产必填校验缺测。修复：把 METRICS_TOKEN 加入清理列表并补占位值拒绝断言。
- server/server/internal/logger/logger.go:297: 🟡 risk: 日志文件以 0644 创建，同机任意用户可读其中 token、IP、user_uuid。修复：权限改为 0600。

## 四、🔵 仅供参考（15 条）


### 前端 Web

- client/web/src/api/pushRegistration.ts:30: 🔵 nit: 推送 token 上报失败仅 console.info 且无重试/错误上报，token 注册永久丢失且用户无感知。改用 reportError 上报并加有限次退避重试。
- client/web/src/api/sfu.ts:157: 🔵 nit: resolveSFUProvider 无条件返回 livekit，忽略服务端下发的 token.provider，既绕开 isSFUProvider 运行时校验也让未来新 provider 无法生效。用 isSFUProvider(response.provider) 校验后再返回，未知值回退 DEFAULT_SFU_PROVIDER。
- client/web/src/pages/register.tsx:28: 🔵 nit: redirectTo.startsWith("/") 会把 //host 当站内路径（login.tsx:46 同因）。用 new URL(redirectTo, location.origin).origin === location.origin 校验后再 navigate。
- client/web/src/stores/chatStore.ts:727: 🔵 nit: loadConversations 无并发保护，多个 void loadConversations() 并发时首个完成的就把 loadingList 置 false，列表仍 shows 加载中。加请求 generation，仅最新请求复位该标志。

### 后端 · 路由 / Handler / 中间件

- server/server/internal/handler/storage_handler.go:63: 🔵 nit: 绑定错误原文 err.Error() 直接回传，泄露 Go 结构体字段与 tag 名。修复：统一返回固定"invalid params"文案。
- server/server/internal/handler/user_handler.go:123: 🔵 nit: 直接丢弃 ShouldBindJSON 错误，畸形 JSON 被静默当作空请求。修复：body 非空时校验错误并返回 INVALID_PARAMS（announcement/auth/plugin 同类一并处理）。
- server/server/internal/middleware/auth.go:247: 🔵 nit: strings.TrimPrefix 只识别大小写与空格完全一致的 "Bearer "，bearer xxx 会被当裸 token 判 TOKEN_WRONG；修复：改用 strings.Fields + EqualFold 解析 scheme。
- server/server/internal/middleware/domain.go:50: 🔵 nit: requestDomainUUID 的 required 参数从未使用。修复：删除该参数并简化调用点。
- server/server/internal/middleware/password_change.go:55: 🔵 nit: 默认口令门禁用字面量 "admin" 而 domain.go:47 用 model.RoleAdmin，角色改名会漏改；修复：统一引用 model.RoleAdmin。
- server/server/internal/middleware/request_id.go:13: 🔵 nit: 原样回显客户端 X-Request-ID，超长或含控制字符会污染响应头与日志。修复：校验字符集并截断到固定长度。

### 后端 · 业务 / 任务 / 通知 / 审计

- server/server/internal/service/conversation_service.go:315: 🔵 nit: 私聊直接拼 "__user:" 字面量，违反 notify 模块 UserRoomPrefix 单一来源约束（318 行同样）。改用 notify.UserRoomPrefix 拼接。

### 后端 · 数据层与迁移

- server/server/internal/repository/message_repo.go:73: 🔵 nit: listBefore 的 pivot 用 r.db 查询而非传入的 q，脱离调用方事务与条件上下文。修复: 改用 q.Where(...).First(&pivot)。

### 后端 · 实时链路

- server/server/internal/signal/hub_room_join.go:635: 🔵 nit: 两处空 if 块（old.stream、req.Stream，见 635-636 与 658-659）是删代码后的死语句。删除这两个空块。

### 后端 · 配置 / 日志 / 部署 / 测试

- .github/workflows/ci.yml:13: 🔵 nit: 根仓 CI 六个 job 全为 echo 占位，push release 不触发任何真实检查，仅靠子模块 CI 形成假绿。修复：移除空 job 或改为 workflow_call 调用子模块 CI。
- server/server/Dockerfile:1: 🔵 nit: 残留占位 Dockerfile 用 ubuntu:latest 且默认 root 跑 top，与正式 server/Dockerfile 的 USER app 加固冲突，易被误用构建出 root 镜像。修复：删除该文件。

## 五、❓ 待确认（5 条）


### 前端 Web

- client/web/src/pages/(app)/plugins/$pluginId/$:22: ❓ q: 插件页只挂在 (app) 下校验登录，无插件级/管理权限守卫，任意登录用户凭 URL 即可打开任意插件页面。确认后端 /api/v1/plugin/browser/* 已逐插件鉴权，否则在 beforeLoad 加权限校验。

### 前端共享包 / 构建 / CI

- client/.github/workflows/ci.yml:22: ❓ q: 同一仓库 checkout 在 ci.yml/release.yml 为 v4、version-bump.yml:48 与 build-mobile.yml:52 为 v7，setup-node 亦 v4/v6 并存，是否刻意混用不同大版本？

### 后端 · 路由 / Handler / 中间件

- server/server/internal/middleware/auth.go:136: ❓ q: 黑名单查询报错时 verifyToken 返回 INTERNAL_ERROR 拒绝全部请求，NATS KV 抖动会放大成全站 500，是否已有降级预案与告警？
- server/server/internal/router/routes/swagger/routes.go:38: ❓ q: Swagger 当前全局公开，生产环境是否确认无需鉴权？若不需要，应按环境注册或加 RequireRole("admin")。

### 后端 · 实时链路

- server/server/internal/protocol/events.go:76: ❓ q: Catalog 的 Payload 只描述请求体，ACK 结果结构未纳入单一事实源——room 类把 error 塞进成功 ACK 的 data.error，message 类走 SendErrorACK 的 msg.error，生成侧 AckResult 恒为 unknown（generate.go:479-486），前端靠双通道运行时检查。是否应把 ACK 结果/错误结构也纳入 Catalog 并生成 TS，消除两套约定？

## 六、跨线共性根因

1. **身份标识混用**：`user_id` / `user_uuid` / `identity` 在多处混用（mute_service IsMutedBatch、message_reaction.UserID、notify 房间命名、domain CUID2 迁移悬空），导致禁言显示错误、通知落空、升级后数据悬空。建议全局审计并以 `user_uuid` 为唯一标识。
2. **错误被吞 / 返回未检查**：`_ =` 丢弃写库错误、`ShouldBindJSON` 错误直接丢弃、`Count(&total)` 不检查、`Update` 返回值忽略——造成审计永不落库、畸形请求静默通过、登录假成功。
3. **锁内做耗时操作 / 临界区过宽**：bcrypt 在全局信令写锁内执行、日志锁外读 closed 后发送（panic）、cleanup 检查与执行分离。
4. **URL / 路径前缀校验可绕过**：`startsWith("/")` 未排除 `//` 协议相对、`//evil.com`；LiveKit 代理 `path.Clean` 缺失导致编码 `..` 绕过白名单；深链接正则不一致。
5. **异步竞态与生命周期清理缺失**：前端 effect 无 disposed/alive 守卫、后端 goroutine 无 recover、后台刷新无 generation 保护、fanout 同步等待放大背压。
6. **凭据与密钥 hygiene 缺口**：访问日志记录完整 JWT query、占位密钥通过生产校验、compose 默认弱口令、日志文件 0644。
7. **CI / 迁移可靠性**：移动发版调用不存在的脚本、tag 当正则、破坏性迁移丢配置且无事务。

## 七、修复优先级建议

- **P0（发布前必做）**：JWT/日志明文泄露、占位密钥过生产校验、数据层两处破坏性迁移（CUID2 悬空 + SFU 配置丢失）、audit 并发 send-on-closed panic、notify 房间命名错配、邀请码跨域越权、bcrypt 锁内阻塞、插件 iframe origin 失配、移动发版脚本缺失、原生层深链接与头像 SSRF。
- **P1（本迭代）**：其余 🟡 中涉及错误吞掉、原子性、并发与资源泄漏的项（验证码爆破、OAuth token 落库、mute 到期漏发、livekitproxy Host 注入、apiClient refresh 误踢、leaveRoom 清理、WS fanout 背压等）。
- **P2（技术债）**：🔵 nit 与 ❓ 待确认项，含 ACK 结果纳入协议单一事实源、Swagger 生产是否鉴权、CI action 版本统一、命名与文案规范化。

## 八、方法与局限

静态审查，未执行全量构建/回归；实时链路线额外跑了 `go test ./internal/genprotocol/ ./internal/protocol/`（通过，golden 新鲜）并核对前端 ACK 分流。子模块（`server/` `client/` `docs/`）为聚合壳内的 submodule，报告中路径均相对仓库根。
