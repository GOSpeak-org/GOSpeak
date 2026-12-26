# GOSpeak UI 可用性 · 第三轮探索发现（2026-12-24）

> 方式：无头 Chrome（Playwright，`channel: 'chrome'`）实走本地全链路（Go :8998 / Vite :3000 / LiveKit :7880）。
> 账号：`admin / admin123`、`tester01 / Test12345`（默认域成员）、`plain089852 / Test12345`（0 域）；本轮新注册 `r3join086483 / Test12345`（邀请落地注册并加入默认域）、`r3weak2`（弱密码注册）。
> 视口：1440×900、820×1180（平板）、390×844（移动）；另跑 English locale 与暗色主题快照。
> 范围：认证/注册/忘记密码/邀请落地页/404、主页面与管理后台 13 个子页巡检、双端私聊+通知中心、移动端聊天/文字房/语音房、建域→建房（语音+文字）→布局编辑→邀请码（建/分享/禁用）→公告发布、平板与遗留项（R2-4…R2-10）。
> 证据：脚本、日志、截图在 `.tmp/ui-round3-261224/`（`scripts/*.mjs`、`*.log`、`r3-*.png` / `tab-*.png` / `en-*.png` / `dark-*.png`）。
> 并发说明：探索期间另一会话正在改聊天桌面布局等（client 未提交：`chatWindow.tsx`、`conversationList.tsx`、`optionSquare.tsx`、`memberSidebar.tsx`、`userBar.tsx`、`layouts/layout.tsx`、`chat.tsx`、`i18n` 两文件、新增 `chatDesktopLayout.tsx`/`splitLayout.ts` 等），涉及这些文件的观察只记**当下快照**，待其收口后复核。
> 本轮只探索、未改业务代码。第一轮 F1–F11 已验收、第二轮 R2-1/R2-3 已修复，均未回归。

---

## 〇、修复状态（2026-12-24 追加 · 回应「修一下」）

> 本节为第三轮探索之后的修复收口记录；以下结论取代正文中标注为「未修 / 未变」的旧快照。所有改动均在 `client/` 前端，未改服务端。

### 已修复

| 编号 | 修复内容 | 关键文件 |
|---|---|---|
| R3-1 | `zh-CN.json` 三条 value==key 改为真实中文（切换语言 / 返回首页 / 页面不存在…）；`NotFound` 补 `<h1>页面不存在</h1>` 与返回链接焦点环；新增 `check-i18n-values.mjs` 并挂进 `pnpm i18n:check`（ASCII key 值等于 key 即失败，中文 key 值等于 key 属正常） | `packages/i18n/src/locales/zh-CN.json`、`web/src/main.tsx`、`web/scripts/check-i18n-values.mjs`、`web/package.json` |
| R3-2 | 邀请落地页：已登录时先 `loadMyDomains()` 判 `joined`，已加入显示「进入域」（不再是「加入」），检查期间按钮 loading；「已有账号？登录」用 `storeRedirect` 带 `/invite/d/:code`，登录后回邀请页 | `web/src/pages/invite/d/$code.tsx`、`web/src/utils/redirect.ts` |
| R3-3 | `email verification is not configured` 等加入 `SERVER_MESSAGE_ZH`；`resetPassword` 支持 `skipErrorToast`；忘记密码弹窗发送验证码/重置密码失败改为弹窗内联中文错误（`role="alert"`），不再只弹英文 toast | `packages/api-client/src/errors/messages.ts`、`packages/api-client/src/auth.ts`、`web/src/pages/login/components/ForgotPasswordModal.tsx` |
| R3-4 | `directMessageStore` 新增 `selectTotalUnread`（会话未读合计）；桌面侧栏「聊天」走 `OptionSquare` 的 `badge`，移动底栏「聊天」图标加 `Badge`；`Layout` 挂载时预拉会话，任意页面收到私聊实时 +1 | `web/src/stores/directMessageStore.ts`、`web/src/layouts/common/sidebar.tsx`、`web/src/layouts/layout.tsx` |
| R3-6 | header 主题按钮文案 / aria-label / tooltip 与 sidebar 导航 label（首页 / 聊天 / 管理 / 设置 / 正在加载域 / 新建分组）全部走 `t()` | `web/src/layouts/common/header.tsx`、`web/src/layouts/common/sidebar.tsx` |
| R3-8 | 邀请码「禁用」先弹 `ConfirmModal`（说明「链接立即失效、界面无法重新启用」），确认后带 loading 执行；取消不改状态 | `web/src/components/domain/InviteCodeManager.tsx` |
| R3-10（更正） | **大部分是误报**：用 Playwright accessible name 实测，`/manage/roles` 权限矩阵 checkbox（`name=/创建域/` 等）、`/manage/announcements` 两个 switch、`/manage/domains/:id` 两个 switch、`/manage/storage` 两个 radio 都被 `<label>` 包裹，可访问名正常；**唯一真实缺口**是 `PlatformRolePanel`「新角色名」旁纯图标「+」按钮无 `aria-label`，已补 `aria-label={t("创建角色")}`（与 `DomainRolePanel` 一致） | `web/src/components/manage/PlatformRolePanel.tsx` |
| R2-8 | 域设置弹窗标题改为「域设置」，其下以次级文字显示域名与描述（成员 / owner 共用同一标题，与入口按钮名一致） | `web/src/components/domain/DomainMenu.tsx` |
| R2-9（前端可做部分） | `/manage/domains` 页头按 `domain:create` 权限显示「新建域」按钮（admin 可见、user 默认角色不可见——沿用既定裁决），复用 `CreateDomainModal`，创建后跳新域；`/manage/sfu` 卡片接入 `effectiveConfig`：DB 空但环境变量提供配置时显示「由环境变量提供」+「运行中」，不再同一张卡出现「未配置 + 运行中」，未生效时显示「未运行」 | `web/src/pages/(app)/manage/domains/index.tsx`、`web/src/pages/(app)/manage/sfu/index.tsx`、`web/src/pages/(app)/manage/sfu/components/ProviderCardGrid.tsx` |
| R2-4（移动端文字 tab） | 新增 `MobileTextStage`：移动端房间舞台「文字」tab 没选频道时列出当前域的文字频道（带密码锁标记，点击直接进房，有密码走 `PasswordModal`），空域提示「当前域还没有文字频道」；已选频道仍复用 `TextRoomPanel` | `web/src/components/textRoom/MobileTextStage.tsx`、`web/src/layouts/layout.tsx` |

### 暂缓（未改，原因）

- **R3-5（平板 `/chat` 三栏挤）、R3-7（多域聊天成员只看 last domain）**：另一会话正在重写聊天桌面布局（`chatDesktopLayout.tsx` / `splitLayout.ts` / chatWindow / conversationList / memberSidebar / userBar / chat.tsx / styles.css 未提交），等其收口后一并处理，避免与并发改动冲突。
- **R3-9（弱密码仅 ≥8）**：涉及注册安全基线与后端校验，需产品裁决密码策略，不在前端单方面收紧。
- **R2-5 / R2-6 / R2-7 / R2-10**：房间成员口径、语音控制条聚拢、设置/资料页重构、全局命中区与图标可发现性，属视觉/交互大改，本轮不动。
- **R3-11 观察项**：保留原判（非缺陷）。

### 验证

- `pnpm typecheck`（tsr generate + tsc）通过；`pnpm i18n:check` 通过（x18n + value==key 检查）；改动文件 `biome check` 通过。
- 单测：`inviteLanding.test.tsx`、`directMessageStore*.test.ts` 等 6 文件 28 用例通过。
- 无头复测（`.tmp/ui-round3-261224/scripts/verify-fixes.mjs`，日志 `verify-fixes.log`）：22/22 通过——中文 404 h1/文案、语言菜单标题、EN 主题按钮与无中文残留、忘记密码中文内联错误、已加入成员邀请页「进入域」、未登录登录后回邀请页、admin/tester01 新建域入口显隐、SFU 卡片「由环境变量提供 / 运行中」、角色「+」可访问名、邀请码禁用确认框、域设置弹窗标题（member/owner）、桌面侧栏与移动底栏私聊未读徽标、移动文字 tab 频道列表并可进房。

---

## 一、结论摘要

按建议修复顺序：

| 编号 | 问题 | 级别 | 一句话 |
|---|---|---|---|
| R3-1 | 中文界面显示原始 i18n key（404 页 + 语言菜单） | **P1** | `zh-CN.json` 的三个 key 值等于 key：404 页正文/返回链接显示 `notFound.description` / `notFound.backHome`；语言菜单标题显示 `language.switch`，语言按钮 aria-label 也是 `language.switch` |
| R3-2 | 邀请落地页两处状态错位 | **P1** | a) 已加入成员打开有效邀请链接仍显示「邀请你加入这个语音域」+「加入」；b) 未登录点「已有账号？登录」→ `/login` 未带 redirect，登录后落 `/discover`，邀请上下文丢失 |
| R3-3 | 未配置邮箱验证时「忘记密码」报原始英文后端错误 | **P1** | 登录页仍可点「忘记密码？」→ 填邮箱点发送 → toast `email verification is not configured`；而 `/manage/email` 自己写着「重置密码将被禁用」 |
| R3-4 | 私聊消息没有全局未读提示 | **P1** | 停在 `/discover` 收到私聊时，侧栏「聊天」（及移动底栏）无红点/数字；只有进 `/chat` 的会话列表才有未读 1。`OptionSquare` 已有 `badge` prop 但侧栏没传 |
| R3-5 | 平板（820px）`/chat` 仍按桌面三栏硬挤 | P2 | 会话 269 + 中心 ~287 + 成员 208；无横向溢出但正文窄、换行挤；767px 断点与桌面之间缺一档 |
| R3-6 | 英文界面残留中文 | P2 | 右上主题按钮仍是「浅色」、aria「切换到深色」/「切换到浅色」（`header.tsx` 硬编码）；侧栏图标按钮的 aria-label/tooltip 是字面量「首页/聊天/管理/设置」（`sidebar.tsx` 未走 `t()`） |
| R3-7 | 多域用户聊天页「成员」只看 last domain | P2 | admin 全新上下文直开 `/chat` 只显示「成员 (1)」（上次/首个域 验收域897105）；默认域 tester01 不可见，且无域切换入口（R2-1a 回退方案的残留局限，非回归） |
| R3-8 | 邀请码「禁用」无二次确认且 UI 不可恢复 | P2 | 点禁用立即生效，无确认弹窗；禁用后行内操作列消失，界面无法重新启用（需重建邀请码） |
| R3-9 | 注册弱密码策略仅长度 ≥ 8 | P2 | `12345678` 纯数字可注册成功并自动登录；注册页仅提示「密码至少 8 位」 |
| R3-10 | 管理后台 a11y：开关/复选/单选框无可访问名称 | P2 | `/manage/roles` 权限矩阵 35 个 `role=checkbox`（16×16）无名（卡片整体可点但 checkbox 本身无 label），「新角色名」旁纯图标「+」按钮 30×28 无名；`/manage/announcements` 置顶/立即发布、`/manage/domains/:id` 公开域/加入需审核、`/manage/storage` S3/本地 的 `role=switch`/`role=radio` 均无名 |
| R3-11 | 观察项（非缺陷） | — | `/manage` 无权限（tester01）静默重定向 `/discover` 无提示；`/manage/domains` 仍无「新建域」（R2-9 延续，新建域入口只在 `/discover` 且按权限显示，符合裁决）；移动端底栏「首页」「域」对零域用户落同一页属预期；R2-2 桌面双击进房保持故意设计 |

---

## 二、新发现详情

### R3-1（P1）中文界面显示原始 i18n key（404 页 + 语言菜单）

- 现象
  - 访问任意不存在路径（登录/未登录都复现）：页面居中显示 `GOSpeak / notFound.description / notFound.backHome`（链接），无 h1，仅 1 个 138×20 的链接（截图 `r3-404-loggedout.png`、`r3-404-loggedin.png`）。
  - 中文界面点右上语言按钮：下拉第一行菜单标题显示 `language.switch`（截图 `r3-lang-menu.png`）；该按钮在中文下的 aria-label 也是 `language.switch`（`recon.log` 的 small 列表：`language.switch 54x24`）。切到 English 后三者均正常（`Switch language` / `The page does not exist…` / `Back to home`）。
- 根因
  - `client/packages/i18n/src/locales/zh-CN.json:65-67` 三个值直接等于 key：`"language.switch": "language.switch"`、`"notFound.backHome": "notFound.backHome"`、`"notFound.description": "notFound.description"`；`en-US.json:65-67` 正常。
  - 使用处：`client/web/src/main.tsx:55,58`（NotFound 组件）；`client/web/src/components/common/languageSwitcher.tsx`（菜单标题 + 按钮 aria-label）。
  - `pnpm i18n:check` 只把 missing 当错误、unused 当 warning，**不检查 value 是否等于 key**，所以漏网。
- 影响：未匹配路由和语言切换是每个用户都会碰到的页面/控件；直接暴露开发 key，观感差且对读屏用户无效。
- 建议：补三条中文文案（如 404：「页面不存在。请检查地址或返回首页。」/「返回首页」；语言菜单：「切换语言」）；给 `i18n:check` 增加「value === key」报错规则防复发；顺手给 NotFound 页补一个 `<h1>`（当前无 h1）。
- 证据：`r3-404-loggedout.png`、`r3-404-loggedin.png`、`r3-lang-menu.png`、`auth.log`、`recon.log`。

### R3-2（P1）邀请落地页：已加入判定不生效 + 登录链接丢 redirect

**R3-2a 已加入成员打开有效邀请页仍显示「加入」**

- 现象：`tester01`（默认域成员）或本轮新加入的 `r3join086483`，登录状态直接访问 `/invite/d/<默认域有效码>`：页面显示「邀请你加入这个语音域」+「加入」按钮；点击后 toast「已加入「默认域」」再跳域页（截图 `r3-invite-member.png`、`r3-invite-member-direct.png`、`r3-invite-already-joined-again.png`）。未登录时页面正常（内嵌注册表单「注册后立即加入「默认域」」+「已有账号？登录」，截图 `r3-invite-valid-loggedout.png`）；无效/已禁用码页正常（「邀请链接无效、已过期或已停用」+ 重试/先去发现域，`r3-invite-invalid.png`、`r3-invite-disabled.png`）。
- 根因：`client/web/src/pages/invite/d/$code.tsx:59-61` 用 `joined = myDomainUUIDs.includes(preview.domain.uuid)` 决定文案/按钮（joined 时显示「你已在这个域里」+「进入域」，`:333-345` / `:375-381`）；但邀请页在 `(app)` 布局之外，**没有任何地方触发 `domainStore.loadMyDomains()`**（该调用只散落在 desktop sidebar、`DiscoverSideDomains`、`InviteCodeManager`、`useMemberRoster`），直达落地页时 `myDomainUUIDs` 恒为 `[]` → `joined=false`。点「加入」后 `joinByCode` 返回 `status:"joined"`，于是走 `applyResult` 的 `joined` 分支 toast「已加入「{{p0}}」」并跳转——对本来就是成员的人是误导性文案。
- 建议：落地页挂载时若已登录就 `await domainStore.loadMyDomains()`（加载完成前不渲染 CTA 或显示 skeleton），或让 `previewInvite` 返回 `already_member` 由服务端判定；`applyResult` 对「已是成员」与「刚加入」区分文案。
- 证据：`r3-invite-member.png`、`r3-invite-member-direct.png`、`r3-invite-already-joined-again.png`、`auth3.log`、`/tmp/invite-login.mjs` 输出。

**R3-2b「已有账号？登录」登录后丢失邀请上下文**

- 现象：未登录打开有效邀请链接 → 点「已有账号？登录」→ `/login`（URL 无 redirect 参数）→ 登录成功后落 `/discover`，不再回邀请页（`/tmp/invite-login.mjs` 输出：`after click = /login` → `after login = /discover`）。
- 根因：`pages/invite/d/$code.tsx:333` `<Link to="/login">` 未带 `search={{ redirect: ... }}`；登录页已有 `takeStoredRedirect()`（`pages/login.tsx`）可按 redirect 回跳，只是邀请页没传。
- 建议：改为 `to="/login" search={{ redirect: `/invite/d/${code}` }}`（或与 `utils/redirect.ts` 同约定）。
- 证据：同上。

### R3-3（P1）未配置邮箱验证时「忘记密码」报原始英文后端错误

- 现象：登录页「忘记密码？」弹窗输入 `tester01@example.com` 点「发送验证码」→ 弹窗保持 step=email，右下角红色 toast 直接显示 `email verification is not configured`（503），全英文、无处理建议（截图 `r3-forgot-send-code.png`）。
- 根因：`client/web/src/pages/login/components/ForgotPasswordModal.tsx:33-42` 的 `handleSendCode` 走 `toastActionError(error, t("验证码发送失败"))`，该工具直接展示后端 message；后端未配置 SMTP 时返回的 503 message 没有错误码映射。另一方面 `/manage/email` 页面自身文案写着「邮箱验证未就绪……重置密码将被禁用」，但登录页没有读取这一状态：既未隐藏/禁用「忘记密码？」，也没有前置提示。
- 影响：未配 SMTP 的自托管实例（默认状态）每个忘记密码的用户都会撞上一个看不懂的英文报错，且把「重试」当作唯一出路。
- 建议：后端给该场景稳定的错误码（如 `email_not_configured`），前端 `localizedApiMessage`/`toastActionError` 映射为中文（「服务器尚未配置邮箱服务，无法通过邮箱重置密码，请联系管理员」）；更彻底的做法是登录页查询邮件配置状态（或 `/api/config` 带 `email_enabled`），未启用时把「忘记密码？」替换为不可用提示/隐藏。
- 证据：`r3-forgot-send-code.png`、`auth.log`。

### R3-4（P1）私聊消息没有全局未读提示

- 现象：`admin` 给 `tester01` 发私聊，`tester01` 停在 `/discover` 时：左侧轨「聊天」图标无红点/数字（截图 `r3-dm-b-discover-unread.png`，`chat.log`：`unread digit on chat nav? false`）；进入 `/chat` 后会话列表才显示未读 1（`r3-dm-b-chat-list.png`）。移动端底栏同样没有 badge。私聊收发本身正常（实时、长消息无溢出、空白禁发、移动端单栏聊天可用）。
- 根因：`client/web/src/components/common/optionSquare.tsx` 已支持 `badge?: number`（`badge > 0` 渲染 `<Badge>` 角标），但 `layouts/common/sidebar.tsx:306-312` 的「聊天」`OptionSquare` 没有传 badge；`layouts/layout.tsx:71-135` 的 `MobileBottomNav` 也没有 badge 参数；`directMessageStore` 已有每条会话的 `unread_count`，缺一个「未读合计」选择器喂给导航。
- 建议：`directMessageStore` 暴露 `totalUnread`（或 selector），sidebar 聊天按钮与移动底栏聊天 tab 传入 `badge`；顺带确认通知铃铛未读角标已有（已验证：公告发布后 header 铃铛出现数字 1）。
- 证据：`r3-dm-b-discover-unread.png`、`r3-dm-b-chat-list.png`、`chat.log`。

### R3-5（P2）平板 820px `/chat` 仍按桌面三栏硬挤

- 现象：820×1180 下 `/chat` 仍是桌面三栏：会话列表 269px + 中间聊天区约 287px + 成员 208px；无横向溢出（`overflow=0`），但消息正文窄、长句频繁折行，成员昵称被截（截图 `tab-chat.png`）。同一视口 `/discover`、`/domain`、`/settings` 都正常（`tab-discover.png`、`tab-domain.png`）。
- 根因：移动布局判定 `matchMedia("(max-width: 767px)")`（`hooks/useMobileViewport.ts` / `layouts/layout.tsx`），768–1023px 全部走桌面布局；`chatDesktopLayout` 的最小三栏宽度没有在平板档位折叠。
- 建议：给 `/chat` 增加 768–1023 档：隐藏成员栏（可点按钮展开）或收窄会话列到 200px；或把移动单栏布局的断点抬到 1023px 仅对 `/chat` 生效（`mobileChat.tsx` 已是现成实现）。
- 证据：`tab-chat.png`、`tab-discover.png`、`tab-domain.png`、`recon.log`。

### R3-6（P2）英文界面残留中文

- 现象：English locale 下：
  - header 右上主题按钮仍显示「浅色」，aria-label 为「切换到深色」（`en-discover.png`、`recon.log` `EN residue /discover: 浅色,…`）；
  - 左侧轨四个导航按钮的 aria-label（也是悬停 tooltip）是字面量「首页 / 聊天 / 管理 / 设置」（`sidebar.tsx:299-332` 传的是中文常量，`optionSquare.tsx:115` `aria-label={label}`）；移动底栏已用 `t("首页")` 等，正常。
- 根因：`layouts/common/header.tsx:52-65` 硬编码 `isDark ? "深色" : "浅色"` 与 `"切换到浅色"/"切换到深色"`；`layouts/common/sidebar.tsx` 的 `label` 未包 `t()`。
- 建议：header 主题按钮与侧栏 label 改走 `t()`；补 `i18n:check` 后顺手清点同类硬编码。
- 证据：`en-discover.png`、`en-chat.png`、`en-settings.png`、`recon.log`。

### R3-7（P2）多域用户聊天页「成员」只看 last domain

- 现象：`admin`（在 5 个域里）全新浏览器上下文登录后直开 `/chat`：右侧只显示「成员 (1)」（首域 验收域897105，只有自己 + 你），默认域里的 tester01 看不到（截图 `r3-admin-chat-fresh-roster.png`）；先访问默认域再进 `/chat` 才是「成员 (5)」。页面没有任何域切换器来说明这是哪个域的成员。
- 根因：第二轮 R2-1a 的修复是 `domainUUID = currentDomainUUID ?? myDomainUUIDs[0] ?? null`（`hooks/useMemberRoster.ts`），只解决了「冷启动为空」，没有解决「多域用户选哪个域」。
- 建议：成员侧栏顶部加域下拉（当 `myDomainUUIDs.length > 1` 时显示），标题写明当前域；或聚合所有域的成员（按域分组）。
- 证据：`r3-admin-chat-fresh-roster.png`、`recon.log`。

### R3-8（P2）邀请码「禁用」无二次确认且 UI 不可恢复

- 现象：`/discover` →「分享链接」→ 新建邀请码「R3禁用测试」→ 关掉分享弹窗 → 行内点「禁用」：无任何确认弹窗立即生效，状态变「已禁用」，操作列只剩空白（`domain2.log`：`DISABLE confirm dialog count= 0` → `已禁用 |  |`）。禁用后该码访问 `/invite/d/<code>` 显示「邀请链接无效、已过期或已停用」（正常）；但界面没有「重新启用」入口，只能新建。
- 根因：`components/domain/InviteCodeTable.tsx` 的禁用按钮直接调用 `onDisable` → API，无确认；接口/表格均只有单向禁用动作。
- 建议：禁用前加确认弹窗（说明「已分发的邀请链接将失效」）；若后端支持，则提供「重新启用」按钮；否则至少确认框里说明不可恢复。
- 证据：`r3-invite-list-after-create.png`、`r3-invite-disable-click.png`、`domain2.log`。

### R3-9（P2）注册弱密码策略仅长度 ≥ 8

- 现象：注册页两次密码 `12345678` 被接受，注册成功并自动登录跳 `/discover`（`auth2.log`，账号 `r3weak2`）；其他校验正常：不一致→「两次输入的密码不一致」、`123`→「密码至少 8 位」、重复用户名→「用户名已存在」。注册页文案只写「至少 8 位」，邮箱选填（helper：「选填。若服务器开启邮箱验证，则邮箱与验证码必填」），不填邮箱可正常注册。
- 根因：客户端与服务端只做长度校验，没有弱密码/常见口令黑名单。
- 建议：属产品安全基线问题，是否加常见弱口令黑名单 / 纯数字限制请产品裁决；若维持现状，可把输入框 helper 写清楚要求（当前只在 placeholder）。
- 证据：`auth2.log`、`auth3.log`。

### R3-10（P2）管理后台 a11y：开关/复选/单选框无可访问名称

用「排除关闭的 `<details>`、`aria-hidden`、无尺寸元素」的口径逐页复核（`/tmp/inspect-nameless.mjs`、`/tmp/inspect-roles.mjs`、`/tmp/inspect-more.mjs`）：

| 页面 | 无可访问名称的控件 |
|---|---|
| `/manage/roles` | 权限矩阵 35 个 `button[role=checkbox]`（16×16，无 aria-label；父卡片有文字但未关联），「新角色名」输入框旁纯图标「+」按钮（30×28，无文字/aria-label） |
| `/manage/announcements` | `role=switch` 36×20 ×2（置顶 / 立即发布） |
| `/manage/domains/:id` | `role=switch` 36×20 ×2（公开域 / 加入需审核） |
| `/manage/storage` | `role=radio` 16×16 ×2（S3 兼容存储 / 本地存储） |
| `/settings`、`/manage/users`、`/manage/domains`、`/manage/sfu`、`/manage/email`、`/domain/:id` | 0（见第三节误报澄清） |

- 根因：这些开关/勾选组件是裸 `button[role=switch|checkbox|radio]`，视觉标签在旁边但不构成可访问名称（无 `aria-label`/`aria-labelledby`/`<label>` 包裹）。
- **修复轮更正**：Playwright accessible name 实测（`getByRole('checkbox', { name: /创建域/ })`、switch/radio 按名查询均命中）表明这些开关/单选/复选实际被 `<label>` 包裹，可访问名正常，本项大部分为误报；唯一真实缺口是 `PlatformRolePanel` 的「+」图标按钮，已补 `aria-label`（见第〇节）。
- 建议：给组件加 `aria-label`（或 `aria-labelledby` 指向相邻文案）；权限矩阵复选框的命中区也偏小（16×16，建议整张卡片作为 `<label>` / 命中区 ≥ 32px），属于 R2-10 同类。
- 证据：`r3-manage-roles.png`、`r3-manage-domains.png`、上述脚本输出。

### R3-11（观察项，非缺陷）

- `/manage` 对无管理权限的 `tester01` 直接重定向 `/discover`，无「无权限」提示（侧栏本来不显示管理入口，需手输 URL 才触发）。
- `/manage/domains` 仍没有「新建域」按钮；新建域入口只在 `/discover`（「我的域」区），且仅对有 `domain:create` 的角色显示——符合既定裁决，仅记录 R2-9 未做。**（修复轮已补：`/manage/domains` 按 `domain:create` 显示「新建域」）**
- `/manage/sfu` LiveKit 卡片仍同时显示「未配置」与「运行中」两个状态（R2-9 残留）。**（修复轮已改：环境变量提供配置时显示「由环境变量提供 / 运行中」）**
- 移动端底栏「首页」固定去 `/discover` 且 `/discover` 时高亮；「域」有 last domain 去域页、无则回 `/discover`——零域用户两个 tab 落同一页，属预期，不记缺陷。
- 移动端 390 `/domain` 视口下 `/manage` 入口按权限显示（admin 有、tester01 无），与桌面一致。

---

## 三、前两轮遗留项核对（第三轮实测）

| 项 | 第三轮现状 | 证据 |
|---|---|---|
| R2-4 移动端房间「文字」tab 死胡同 | **未修**：390 房内「文字」tab 仍显示桌面文案「从左侧选择一个文字频道开始聊天」，无频道入口，stage 顶部占位「文字房」；正文区空白 | `r3-mobile-voice-tab-text.png` |
| R2-5 房间/成员口径不统一 | **未变**：桌面语音房头部「开黑一号房 1 / 12 人」vs 右侧「成员 (5)」；移动端头部「1 人」vs 成员 tab (5) | `r3-voice-room-desktop.png`、`r3-mobile-voice-stage.png` |
| R2-6 房间控制分散（房间 UI 已被他人提交，非当前并发文件） | **未变（快照）**：桌面左下用户卡（麦/听筒）、中下共享 + 红色挂断、左下「语音已连接 开黑一号房 / 默认域 1080p」条；移动端悬浮胶囊（共享 + 红色挂断）+ 底部「语音已连接/1080p/用户卡」；无麦克风时权限 toast 会压住底栏 | `r3-voice-room-desktop.png`、`r3-mobile-voice-stage.png` |
| R2-7 设置/资料页 | **未变**：设置页顶部仍是「服务器 / 服务器地址」；「快速入口」侧栏仍在；「修改密码」区标题像居中按钮；profile 无 h1 | `admin-settings.png`、`recon.log` |
| R2-8 域设置弹窗名不副实（普通成员） | **未变**：tester01 点域页「域设置」= 弹窗标题是「默认域」，内容仅 系统默认语音域 / 离开域 / 关闭；owner 视角同一弹窗为 域名 + 邀请码 + 分享邀请 + 域管理 + 删除域 | `r3-domain-menu-member.png`、`r3-domain-menu-owner2.png` |
| R2-9 管理后台 | **未变**：`/manage/domains` 无新建域；`/manage/sfu` 未配置+运行中并存；a11y 见 R3-10；`/manage/monitor` 正常（在线 0/活跃房间 0，指标全出） | `r3-manage-domains.png`、`recon.log` |
| R2-10 图标可发现性 & 触摸目标 | **未变**：桌面 header 可点控件普遍 24–28px 高（通知 28×24、语言 54×24、主题 62×24、实时连接 64×24）；域页工具条 28×28（新建房间/刷新/布局/域设置，均有 aria-label）；文字房 emoji 反应 22×22（hover 才出）；登录页「显示密码」28×28 | `recon.log` 各页 small 列表 |
| R2-2 桌面双击进房 | **保持故意设计**（不重提） | `r3-domain-menu-owner2.png` 等 |
| 第二轮修复回归 | `/chat` 移动单栏、会话打开/发送/返回、`/discover` 零域 CTA、有域「随机加入房间」均正常；私聊实时收发正常；本轮未跑 `verify-r2-fixes.mjs`（未改业务代码） | `chat.log`、`r3-mobile-chat-list.png`、`r3-mobile-dm-open.png` |

---

## 四、已核实为误报 / 非缺陷（避免误修）

1. **`/settings` 等页「16 个无名按钮」是探测误报**：第一遍扫描把折叠的 `<details>` 内部节点也算进去了（这些节点 `getBoundingClientRect()` 非零但 `innerText` 为空）。用排除 `details:not([open])`、`[aria-hidden="true"]`、`[inert]` 的口径复核后，`/settings`、`/manage/users`、`/manage/domains`、`/manage/sfu`、`/manage/email`、`/domain/:id` 均为 0；真实的无名控件只剩 R3-10 列出的那些。
2. **新建域页点「域设置」弹窗未出现 + React 控制台报错**：`explore3-domain.mjs` 跑 `admin-domain` 流程时出现过 `ReactDOMClient.createRoot() on a container that has already been passed to createRoot()`、`useVoiceSessionContext must be used within VoiceSessionProvider`、`NotFoundError: removeChild/insertBefore`，当时弹窗没弹。**干净上下文复跑**（`explore3-domain2.mjs`）：域设置弹窗正常打开（含 邀请码 / 分享邀请 / 域管理 / 删除域），分享邀请 modal 正常，控制台错误 0；`/tmp` 同样复现路径（discover → manage/domains → 新域 → 开/关新建房间 modal → 默认域双击进房）错误 0。结论：当时是另一会话并发编辑触发的 HMR 干扰，**不是缺陷**。
3. **新建文字房脚本超时**：是脚本点击原生 `<select>` option 的方式问题；改用 `selectOption('text')` 后：创建「R3文字房」成功（域内出现 `# R3文字房`），布局编辑模式正常进入（新建分组 / 未分组 2 / 保存布局），截图 `r3-create-textroom-modal.png`、`r3-domain-two-rooms.png`、`r3-layout-edit-mode.png`。
4. **user 角色在域页仍看到「新建房间」**：不是权限越界。服务端 `room:create` 对成员默认放行（`server/internal/signal/hub_room_join.go:34` 注释：*room:create falls back to membership only*）；「新建域」入口只在有 `domain:create` 时出现，符合第一轮裁决。
5. **默认域邀请码与新建邀请码**：新建后自动弹「分享邀请」显示完整 URL + 复制；关闭后列表正确；禁用码访问落地页提示正常。
6. **公告链路正常**：admin 在 `/manage/announcements` 发布「R3 测试公告」→ 列表显示已发布（`r3-announcement-created.png`）→ tester01 通知中心出现 1 条未读（铃铛角标 1）+ 列表/详情/空态/Esc 关闭均正常（`r3-notif-announcement.png`、`r3-notif-empty.png`）。
7. **登录/注册基础校验正常**：空提交「用户名 是必填项 / 密码 是必填项」、错密码「用户名或密码错误」、登录后保持 redirect（`/chat` → `/login` → 回 `/chat`）、注册后自动登录跳 `/discover`、重复用户名/密码不一致/长度不足提示均正常。
8. **键盘焦点**：登录页 Tab 前 3 个可聚焦控件（语言/服务端等）有浏览器默认 `outline:auto/1px`，后续 2 个按钮 `outline:none` 且无 ring（未逐一核对全部页面，留作下轮细分项；视觉焦点环整体可用）。

---

## 五、建议的下一刀

**第一批（小改动，高感知；全在 `client/web`）**

1. **R3-1**：补 `zh-CN.json` 三条文案 + NotFound 补 `<h1>` + `i18n:check` 增加「value === key」报错。
2. **R3-3**：后端错误码 + 前端中文映射；登录页「忘记密码？」按邮箱配置状态降级（可留到后端配合时一起做，先把英文报错本地化）。
3. **R3-2**：邀请落地页挂载时 `loadMyDomains()` 判 `joined`；「已有账号？登录」带 `redirect` 回邀请页；`joined` 分支区分「已是成员」文案。
4. **R3-4**：`directMessageStore` 未读合计 → sidebar「聊天」与移动底栏 badge（`OptionSquare` 已支持 `badge`，纯前端半日量）。
5. **R3-6**：header 主题按钮 + sidebar `label` 走 `t()`。

**第二批（等聊天布局并发收口后一起做）**

6. **R3-5**：`/chat` 平板档（768–1023）折叠成员栏或收窄/单栏化。
7. **R3-7**：chat 成员侧栏多域下拉（或按域聚合）。
8. **R3-8**：邀请码禁用确认框 +（若后端支持）重新启用。
9. **R2-4 / R2-5 / R2-6**：移动「文字」tab 入口、房内成员口径、控制条聚拢（原第二批）。
10. **R3-10 / R2-10**：开关/复选/单选补可访问名 + 命中区 ≥ 32px；图标可发现性（可见标签或常驻 tooltip）。
11. **R2-7 / R2-8 / R2-9**：设置页排序、域设置弹窗按权限分名、后台 SFU 文案与域管理新建域入口。
12. **R3-9**：弱密码策略走产品裁决。

---

## 附录 · 复跑与现场快照

- 前置：本地全链路在跑（Go :8998、Vite :3000、LiveKit :7880）。
- 脚本：`.tmp/ui-round3-261224/scripts/`
  - `_lib.mjs`：公共工具（`BASE`、`OUT`、`DOMAIN`、`newCtx`、`login`、`scanPage`、`fmtScan`）
  - `explore3-auth.mjs` / `explore3-auth2.mjs` / `explore3-auth3.mjs`：登录/注册/弱密码/忘记密码/邀请落地/404/语言菜单
  - `explore3-recon.mjs`：1440 三角色主页面 + 管理后台 13 子页巡检、820 平板、English、暗色
  - `explore3-chat.mjs`：双端私聊实时、未读、通知、用户菜单、移动聊天、桌面/移动文字房
  - `explore3-domain.mjs`：建域→建房→域设置→邀请码→公告→成员域设置→桌面/移动语音房与文字 tab
  - `explore3-domain2.mjs`：新域域设置/分享邀请/文字房/布局编辑、邀请码新建+禁用、控制台错误复现检查、settings/登录焦点
  - `verify-fixes.mjs`：修复轮验收（22 项，结果见 `verify-fixes.log`，截图为 `fix-*.png`）；派生 `fix-*` 截图同目录
  - 临时：`/tmp/invite-login.mjs`、`/tmp/inspect-settings*.mjs`、`/tmp/inspect-nameless.mjs`、`/tmp/inspect-roles.mjs`、`/tmp/inspect-more.mjs`
- 本轮新建数据（临时库 `/tmp/gospeak-run/db/app.db`）：
  - 用户：`r3join086483 / Test12345`（默认域成员）、`r3weak2`（弱密码）
  - 域：`R3测试域6938`（`oqxt4noqzqv9c7xscjbiol21`，admin owner，非公开），房间 `R3语音房`（0/12）+ `R3文字房`（文字）
  - 邀请码：`R3自动化` = `ZH37KPJAAAAA4AAAAAAAAAHMM6D4PQGKEYRS`（生效中）；`R3禁用测试` = `ZH37KPJAAAAA6AAAAAAAAAB46GY59757LTLS`（已禁用）；默认域 `ZH37KPJAAAAA2AAAAAAAAAB5P5MNCTCVHW3S`（生效中）
  - 公告：「R3 测试公告」（全站，已发布）
- 复跑提示：`explore3-auth2.mjs` 在弱密码注册成功后因登录态访问 `/register` 会被重定向，后续步骤已拆到 `explore3-auth3.mjs`；管理后台无名控件复核请用带 `<details>`/`aria-hidden` 过滤的口径，避免 `scanPage` 的误报。