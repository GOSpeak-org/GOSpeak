# GOSpeak UI 可用性 · 第五轮探索发现（2026-12-24）

> 触发：`50af8d2 perf(deploy): 跳过 SSE 压缩并同步性能修复子模块指针` 落地后，用户要求「再做一轮无头探索回归」。
> 目标：回归性能修复（client `41e080c` / server `797d807`）与第四轮视觉修复（client `a83aac8` / `106bc46` / `2bc2d79`），补查双人语音房、多域聊天、暗色 / 英文与移动端进房。
> 口径：无头 Chromium（Playwright，`--use-fake-ui-for-media-stream` 虚拟麦克风）；账号 `admin`（2 个域）、`tester01`、`tester02`；视口 1440×900 / 1024×768 / 1023×768 / 900×900 / 820×1180 / 768×900 / 767×900 / 390×844 / 390×667 / 360×640。
> 产物：脚本与日志在 `.tmp/ui-round5-261224/`（`recon.log`、`viewports.log`、`states.log`、`twouser.log`、`debug-voice.log`、`debug-mob-voice.log`），截图在 `.tmp/ui-round5-261224/shots/`。

## 一、结论摘要

| 编号 | 问题 | 级别 | 状态 |
|---|---|---|---|
| R5-1 | 同账号快速跨会话重进同一语音房失败，舞台与 toast 暴露英文 `room connection has been cancelled` | **P1（PRD F2/F10 文案回潮）** | 新增 · 稳定复现 |
| R5-2 | 移动端顶栏连接状态 22×14、聊天空态「去成员列表发起私聊」108×16，命中区偏小 | P2（R2-10 延续） | 新增 |
| R3-7 | 多域用户 `/chat` 成员栏只看 last 域，无域名标注 / 切换器 | P2 | 遗留未修 |
| R2-5 | 房内「2 / 12 人」vs 右侧「成员 (3)」（在线 2 离线 1），右侧未标「域成员」 | P1 → 沿用 | 遗留未修 |
| R2-7 | 设置页「服务器」仍排第一、左侧「快捷入口」仍在、资料页无 `h1` | P2 | 遗留未修（`2bc2d79` 仅改善卡片视觉） |
| R2-10 | `/manage/roles` 权限矩阵 checkbox 16×16、header 图标命中区偏小 | P2 | 遗留未修 |
| R3-9 | 注册弱密码策略仅长度 ≥ 8 | P2 | 待产品裁决 |
| R4-3 | 房内「共享屏幕 / 断开连接」双入口（桌面同名按钮各 2 个） | P2 | 用户已裁决不处理 |

**本轮通过（无回归）**：10 档视口 × `/domain/:id` `/chat` `/settings` 共 30 组，0 裁切、0 横向溢出、0 console/page error、0 无名图标按钮；暗色与英文界面、820px 成员抽屉 / 通知弹窗、双人语音房媒体连接、文字房顶栏去重、英文单复数、`/discover` 单次 `my-domains` 请求、`/manage/domains` 权限入口均正常。

## 二、新发现详情

### R5-1（P1）同账号快速跨会话重进语音房失败 + 英文术语暴露

**复现**（2/2 稳定）：同一账号 `tester01` 登录 → 移动端 390×667 单击进入 `R5语音房` → 语音已连接（1 人）→ 直接关闭浏览器 context（不点「断开连接」）→ 新 context 重新登录并进入同一房间。

**现象**：舞台显示 `room connection has been cancelled`、`连接失败`、`0 人`，下方 toast `加入房间失败：room connection has been cancelled`；console error：`[RoomDetail] createSFUClient / joinRoom failed: ConnectionError: room connection has been cancelled`。证据：`shots/mob-voice.png`、`debug-mob-voice.log`。

**证据链**：

1. 前端 `client/web/src/components/room/hooks/useVoiceSession.ts:550` 将 `err.message` 原样写入 `session.error` 与 `toast.error`，未按 PRD F2/F10 做错误码 / 文案映射，英文开发者术语直接暴露。
2. LiveKit 日志显示同账号重进时触发 `RoomService.RemoveParticipant` 与 webhook `participant_connection_aborted`，导致 `room.connect()` 被取消。
3. 服务端 `server/server/internal/signal/hub_disconnect.go:91` 与 `hub_disconnect_grace.go:12` 有 15s 断连宽限（`DefaultDisconnectGracePeriod`），宽限期内同 identity 重进应 `cancelPendingCleanup`；该竞态与 SFU 同身份清理的时序需单独走调试流程确认。

**影响**：PRD F2「失败文案去术语」与 F10 质量门槛回潮；真实场景对应「网络切换后重进 / 关闭页面马上重开」。本轮只记录与取证，不提修复方案。

### R5-2（P2）移动端小命中区

`viewports.log` 中 `< 24px` 命中区（所有视口其余页面为 0）：

| 元素 | 视口 | 命中区 |
|---|---|---|
| `实时连接：已连接` | 390 / 360 | 22×14 |
| `去成员列表发起私聊` | 767 / 390 / 360 | 108×16 |

## 三、遗留项复核

| 遗留项 | 本轮证据 | 现状 |
|---|---|---|
| R3-7 多域聊天成员 | admin 2 域（默认域 3 人、R5第二域 1 人）；`/chat` 右侧「成员 (1)」仅显示「管理员」，无域名标注 / 域选择器（`shots/multi-domain-chat.png`） | 未修，比单域时更明显 |
| R2-5 人数口径 | 双人语音房顶栏「R5语音房 \| 2 / 12 人」、舞台 2 张成员卡，右侧「成员 (3)」（在线 2 离线 1）无「域成员」标注（`shots/twouser-voice.png`、`twouser.log`） | 未修 |
| R2-7 设置 / 资料页 | `shots/desk-settings.png` / `vp-390-settings.png`：卡片分区与标题排版已改善，但「服务器」仍第一位、左侧「快捷入口」仍在；`/profile` 无 `h1`（`recon.log`） | 部分视觉改善，结构未修 |
| R2-10 命中区 | `/manage/roles` 权限矩阵 `role=checkbox` 为 16×16（`recon.log`），可访问名由 `<label>` 提供；桌面 header 图标仍偏小 | 未修 |
| R3-9 弱密码 | 未触碰 | 待产品裁决 |
| R4-3 双入口 | 语音房 `geo.dup`：`共享屏幕` 2、`断开连接` 2、`通知` 2、`设置` 2（`twouser.log`） | 按裁决保持 |

## 四、误报与口径修正

1. **首次语音房纯白截图是 Vite 依赖预构建瞬时态**：首轮 `states.mjs` 双击进房后 3.5s 截图全白、`textLen=0`、0 console error；同期 `debug-voice.log` 记录 Vite `prune /node_modules/.vite/deps/livekit-client.js`。预构建完成后重跑 `states.mjs` 与 `debug-voice.mjs` 均正常（语音已连接、文字 155），非应用缺陷。
2. **文字频道顶栏重复为文本串误读**：`innerText` 中两次 `R5文字房` 分别来自房间列表项与顶栏主标题；`shots/st-textroom.png` 确认顶栏仅 `# R5文字房`，R4-2 修复保持。
3. **`/discover` hero 装饰圆溢出**与 **英文界面中文昵称 / 域名**沿用前轮口径，不计缺陷。
4. **房间控制分区（R2-6 / PRD F8）不是缺陷，属故意设计**：`client/web/src/components/room/VoiceStatusBar.tsx:36-41` 明确「麦克风 / 扬声器仍由左下用户栏控制，共享 / 断开在这条状态条里始终有入口，域房间舞台底部胶囊是额外的快捷入口」，`StageControlBar.tsx:26-31` 说明胶囊在观看共享时提供就近入口；R4-3 已裁决保留现有双入口与状态条设计。R2-6 源自第二轮并发改房间 UI 期间的现状快照（当时标注「仅记现状，需等收口后复核」），不得再列为未修问题。

## 五、复跑方式

```bash
# 后端（临时库）/ LiveKit / 前端，见 PRD 附录 A
# 数据准备与走查脚本
node .tmp/ui-round5-261224/scripts/setup.mjs
node .tmp/ui-round5-261224/scripts/setup2.mjs
node .tmp/ui-round5-261224/scripts/recon.mjs
node .tmp/ui-round5-261224/scripts/viewports.mjs
node .tmp/ui-round5-261224/scripts/states.mjs
node .tmp/ui-round5-261224/scripts/twouser.mjs
node .tmp/ui-round5-261224/scripts/debug-mob-voice.mjs
```

- 环境注意：拉取最新子模块后需 `cd client && pnpm install --frozen-lockfile` 重建 `@gospeak/i18n` 软链，否则 Vite 报模块解析失败。
- 本地 Playwright 缓存为 `chromium_headless_shell-1248`，脚本通过 `executablePath` 指向该二进制。

## 六、修复状态（2026-12-24 后续）

| 项 | 状态 | 改动 / 证据 |
|---|---|---|
| R3-7 多域聊天成员只看 last 域 | **已修复** | `memberSidebar.tsx` 在 `chat` 模式且账号有多个域时，头部改为「域成员 (n)」并渲染域下拉（`选择成员所属域`）；切换调用 `domainStore.setCurrentDomain`，成员与在线状态随新域重载。域列表来自 `myDomainDetails`；单域与房间模式不显示下拉。i18n 补 `zh-CN` / `en-US` 两条词条 |
| R2-7 设置 / 资料页结构与文案 | **已修复（真实成立部分）** | `profile.tsx` 主标题 `<h2>` → `<h1>`；移动端设置页将低频高风险的「服务器」卡从第一位移到「账号」卡之后；移动端「退出登录」提到「账号」卡顶部（身份行右侧），首屏可见。桌面设置正常路径走 `SettingModal`（tab 顺序：音频 / 语音 / 外观 / 账号 / 关于），不存在服务器排第一与快捷入口侧栏；「编辑资料」已是带边框按钮 |
| R2-10 / R5-2 图标可发现性与命中区 | **已修复（真实成立部分）** | 顶栏四控件（连接状态 / 通知 / 语言 / 主题）统一 `min-h-8 min-w-8`，实测均 ≥32px 高；`conversationList.tsx` 空态「去成员列表发起私聊」改为 `min-h-8` 按钮（实测 158×32，胶囊描边按钮 + 图标、hover 主色浅底，去掉下划线）。`/manage/roles` 权限矩阵每项由 `<label>` 包裹整卡可点（R3-10 已核实），16×16 只是复选框本体的视觉尺寸，不计缺陷 |
| R2-6 / R4-3 房间控制分区与双入口 | 不处理（故意设计） | 见第四节第 4 条，用户已确认 |

验证：`pnpm typecheck` 通过；`pnpm i18n:check` 通过（仅存量 unused-key 警告）；改动 14 文件 `biome check` 通过；单测 `connectionIndicator` / `header` / `conversationList` / `memberSidebar` / `-settings` / `-profile` 共 6 文件 23 用例通过；无头 `scripts/verify-fixes.mjs` 11/11 通过（1440 中英文聊天域切换与顶栏命中区、390 设置页顺序与退出登录首屏可见、资料页 h1、移动端 32px 命中区），截图 `shots/fix-r2-7-settings.png`、`shots/fix-r3-7-chat.png`、`shots/fix-r3-7-chat-en.png`、`shots/fix-r5-2-chat.png`。
