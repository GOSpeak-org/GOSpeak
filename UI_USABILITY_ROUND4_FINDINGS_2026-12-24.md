# GOSpeak UI 可用性 · 第四轮探索发现（2026-12-24）

> 触发：`a4441f3 feat(web): 域工作区卡片化与成员卡、语音状态条视觉升级` 落地后，用户要求「继续探索」。
> 目标：对视觉重构做多视口回归 + 复核前三轮遗留项 + 补查此前未覆盖的状态（双人语音房、成员卡交互、布局编辑、弹层、暗色/英文）。
> 口径：无头 Chrome（`--use-fake-ui-for-media-stream` 虚拟麦克风）；账号 `admin`（5 个域）与 `tester01`（1 个域）；视口 1440×900 / 1024×768 / 820×1180 / 768×900 / 390×844 / 390×667 / 360×640；暗色、英文、双人同时在房。
> 产物：脚本与日志在 `.tmp/ui-round4-261224/`（`scripts/*.mjs`、`recon.log`、`measure.log`、`states.log`、`states-en.log`、`twouser.log`、`misc.log`），截图在 `.tmp/ui-round4-261224/shots/`。

## 一、结论摘要

| 编号 | 问题 | 级别 | 状态 |
|---|---|---|---|
| R4-1 | 平板 768–900px `/domain/:id` 四卡硬挤，右侧成员卡被裁切（820px 裁 95px、768px 裁 147px） | **P1（卡片化回归）** | 新增 |
| R4-2 | 文字频道顶栏频道名重复：「验收文字房 \| # 验收文字房」 | P2 | 新增 |
| R4-3 | 语音房内「共享屏幕」「断开连接」同屏各出现 2 次；移动端底部三层控制堆叠占 196px（小屏约 30% 视口高） | P2（代码注释标明为故意保留双入口，需产品取舍） | 新增 |
| R4-4 | 成员卡操作命中区过小：静音 14×14、音量 36×16、「更多操作」14×14 | P2（R2-10 延续） | 新增证据 |
| R4-5 | 英文界面 `1 conversations` 单复数 | P3 / 观察 | 新增 |
| R3-5 | 820px `/chat` 三栏硬挤（会话列表 331 + 主区约 160 + 成员 217） | P2 | 遗留未修 |
| R3-7 | 多域用户聊天页「成员」只看默认/last 域（admin 5 个域，成员栏仍是默认域 5 人，无域选择器） | P2 | 遗留未修 |
| R2-5 | 房间/成员口径不统一：房内顶栏「2 / 12 人」vs 右侧「成员 (5)」 | P1→沿用 | 遗留未修 |
| R2-7 | 设置/资料页：服务器排第一、快捷入口侧栏仍在、「修改密码」像分隔标题、资料页无 `h1` | P2 | 遗留未修 |
| R2-10 | 图标命中区偏小：通知 28×24、语言 54×24、主题 62×24、房间工具条 28×28、文字房表情 22×22、成员卡 14×14/36×16 | P2 | 遗留未修 |
| R3-9 | 注册弱密码策略仅长度 ≥ 8 | P2 | 仍待产品裁决 |

**本轮通过（无回归）**：卡片壳层与四卡布局在 1024/1280/1440 表现正常；暗色域工作区/语音房/聊天、英文域工作区/语音房/聊天（用户数据中文名属正常）；文字房间搜索/回复/表情/线程入口、布局编辑模式（新建分组/拖拽把手/保存布局）、域设置弹窗（owner 视角）、用户卡片菜单、通知中心弹窗、移动端 390 聊天单栏与文字房、`/discover` 请求去重（1 次 `my-domains`）均正常，无 console/page error 新增。

## 二、新发现详情

### R4-1（P1，视觉重构回归）平板 768–900px 域工作区四卡被裁切

**现象**：宽度 768–900px 打开 `/domain/:id`，左侧图标轨 + 房间列表卡 + 主区卡 + 成员卡沿用桌面四卡布局；列表卡按 `MIN_SPLIT_WIDTH = 333` 固定，成员卡 `w-52 shrink-0`（208），主区+成员外层需要 476px，总宽 915px，超出视口部分被 `CardDesktopLayout` 的 `overflow-hidden` 直接裁掉，页面本身无横向滚动条（`documentElement.scrollWidth === innerWidth`），用户只会看到成员卡被切掉半截、昵称截断。

**量测**（`measure.log`、`shots/tab-domain.png`）：

| 视口 | 容器 clientWidth | 内容 scrollWidth | 裁切量 | 主区+成员外层 rect | 成员卡 rect |
|---|---|---|---|---|---|
| 768 | 768 | 915 | 147px | 429..905（476） | 697..905（208） |
| 820 | 820 | 915 | 95px | 429..905（476） | 697..905（208） |
| 900 | 900 | 915 | 15px | 429..905（476） | 697..905（208） |
| 1024 | 1024 | 1024 | 0 | 正常 | 正常 |

- 820px 复现截图：`shots/tab-domain.png`（「成员 (5)」卡片右半在视口外，`acc_261224e…` 截断）。
- 1024px 正常：`shots/lap-domain.png`；1440px 正常：`shots/desk-domain.png`。
- `/chat` 同宽没有裁切（`measure.log` 768/820/900 chat 无 clipped），但主区被压到 ~160px，即 R3-5；域工作区主区最小内容宽更大，直接溢出。

**根因**：`layouts/common/domainWorkspace.tsx:196` 根容器 `flex h-full min-h-0 w-full flex-1 gap-2.5` 缺 `min-w-0`，子项成员卡 `w-52 shrink-0` 撑住最小内容宽；`splitLayout.ts` `MIN_SPLIT_WIDTH = 333` 固定；`CardDesktopLayout` 外层 `overflow-hidden` 把溢出裁掉而非暴露滚动。

**建议**：给 `domainWorkspace` 根容器补 `min-w-0`，并在 `< 1024px`（`lg` 以下）把右侧成员卡折叠为浮动抽屉或默认隐藏（沿用 `workspaceUiStore.membersOpen`，域工作区与左下成员按钮共用），与 R3-5 的平板收口同一刀做。不改变 `desktop`（≥1024）四卡布局。

### R4-2（P2）文字频道顶栏频道名重复

**现象**：桌面端进入文字频道「验收文字房」后，顶栏从左到右是 `# 图标 + 验收文字房 | # 验收文字房`，同一个名字出现两次，右侧还并排着搜索胶囊、聊天开关、成员、通知、设置。

**证据**：`shots/desk-textroom.png`（1440×900）；`recon.log` 桌面文字房因单击只选中未进入，本轮用双击复核进入；`domainWorkspace.tsx:175-190`：`headerName = textRoomName`，`headerMeta = "# " + textRoomName`，两段值相同。
现有单测 `layouts/common/domainWorkspace.test.tsx` 把该行为锁成预期（`toContain("general")` 且 `toContain("# general")`），属并发提交的回归测试，需要同步改。

**建议**：二选一——① `headerMeta` 换成所属域名称/分组名（像语音房第二段放人数那样放有信息量的元数据）；② 直接去掉文字频道的 `headerMeta`，顶栏只保留 `# 名称`。同时更新 `domainWorkspace.test.tsx` 的断言。

### R4-3（P2，设计取舍）房间内「共享屏幕 / 断开连接」双入口 + 移动端底部三层控制堆叠

**现象**：进入语音房后，同一屏有两套同名操作：
- 左下语音状态条：`共享屏幕` 32×32、`断开连接` 32×32（紧挨「共享画质 1080p」下拉，`VoiceStatusBar.tsx:159-168`）；
- 舞台底部悬浮胶囊：`共享屏幕` 40×40、`断开连接` 40×40（`StageControlBar.tsx:60-88`）。
`twouser.log` 按钮去重：`["共享屏幕", 2]`、`["断开连接", 2]`；`shots/desk-voiceroom-2users-admin.png`（1440）两套同时可见。

移动端（`shots/mob-voiceroom.png`、`misc.log`）两套再叠加用户条，底部形成三层堆叠，从舞台胶囊顶到屏底固定 196px：

| 视口 | 舞台胶囊顶 y | 占用高度 | 占视口比 |
|---|---|---|---|
| 390×844 | 648 | 196px | 23% |
| 390×667 | 471 | 196px | 29% |
| 360×640 | 444 | 196px | 31% |

最拥挤的 390×667 下舞台成员卡区域被压缩；且状态条里的 32×32 红色「断开连接」与「1080p」选择器仅隔 2px，误触即退出语音。

**说明**：`VoiceStatusBar.tsx` 注释写明「共享 / 断开在这条状态条里始终有入口（域房间舞台底部胶囊是额外的快捷入口）」——双入口是并发提交的显式设计，但在移动端形成真实负担，需产品裁决。

**建议（择一）**：① 手机端（`<sm` 或 `inMobile()`）隐藏舞台底部胶囊或隐藏状态条里的共享/断开，只保留一套主操作；② 语音房聚焦时状态条只保留状态+返回房间，共享/断开交给舞台胶囊；③ 若保留双入口，至少把状态条断开按钮命中区放大到 40×40 并与画质下拉拉开间距。

### R4-4（P2，R2-10 延续）成员卡操作命中区过小

**现象**：新成员卡（`memberCard.tsx` 底部信息行）把操作收进右下角：
- 喇叭一键静音按钮：`静音 14×14`（`volume` popover 触发也不是整块，`调整 tester01 的音量 36×16`）；
- 「更多操作」`…`：`更多操作：管理员 14×14`（tester01 视角）。
证据：`twouser.log` 的 `small` 列表与 `[geo] key buttons`：`{"name":"静音","rect":[1100,529,14,14]}`、`{"name":"调整 tester01 的音量","rect":[1116,528,36,16]}`；`shots/desk-member-volume-popover.png`（弹出面板本身正常）。
与 R2-10 同源，但为新卡引入的新命中区，建议把喇叭/百分比/`…` 合并或放大到 ≥32×32（整块胶囊作为触发区）。

### R4-5（P3 / 观察）英文界面单复数

`en-chat`（`shots/en-chat.png`、`states-en.log`）：会话列表角标显示「1 conversations」；建议按 `count === 1` 用单数 `1 conversation`。其余英文界面（域工作区、语音房、通知弹窗）未见残留硬编码中文；`默认域`、`开黑一号房`、`验收文字房`、`管理员` 属用户数据/昵称，不算 i18n 缺陷。

## 三、遗留项复核（本轮实测仍存在）

| 遗留项 | 本轮证据 | 现状 |
|---|---|---|
| R3-5 平板 `/chat` 三栏硬挤 | `shots/tab-chat.png`（820×1180）：会话 331px + 主区约 160px（空态文案折成 4 行）+ 成员 217px | 未修；建议与 R4-1 同刀处理 |
| R3-7 多域聊天成员只看 last 域 | `/discover` 我的域 5 个（`misc.log`：R3测试域6938、验收域897105、验收域000425、验收域934765、默认域）；`/chat` 成员 (5) 与默认域 5 人一致（admin、tester01、r3join086483、acc_261224e2e、accb_261224e2e），界面无域名标注/切换器（`shots/desk-chat.png`） | 未修 |
| R2-5 人数口径 | 双人语音房：顶栏「开黑一号房 \| 2 / 12 人」、成员卡 2 张、右侧「成员 (5)」在线 2 离线 3（`shots/desk-voiceroom-2users-admin.png`、`twouser.log`） | 未修（房内在线 vs 域成员） |
| R2-7 设置/资料页 | `shots/desk-settings.png`：首卡仍是「服务器 / 服务器地址」模拟登录页；左侧「快捷入口」仍在；「修改密码」为居中分隔线式标题；`shots/desk-profile.png` 与 `recon.log` 资料页 `h1=[]` | 未修 |
| R2-10 命中区 | 桌面 header：通知 28×24、语言 54×24、主题 62×24；房间工具条 28×28/30×28；文字房表情 22×22、回复/线程 28×28；成员卡见 R4-4（`recon.log`、`states.log`） | 未修 |
| R3-9 弱密码 | 未触碰 | 待产品裁决 |
| R2-2 桌面双击进房 | 本轮文字房/语音房仍双击进入，单击只选中；符合已确认的故意设计 | 保持不改 |

补充观察：移动端 `/discover` 底部用户条悬浮在内容之上（`shots/mob-discover.png`），会遮住「我的域」卡片下缘；属固定底栏遮挡，滚动到底应可露出（未单独验证 padding-bottom，记录待查）。

## 四、误报与口径修正

1. **设置页「nameless=15」是探测误报**：初版 `scanPage` 未排除折叠的 `<details:not([open])` 后代，展开后逐项核对（`states-en.log`）全部有可见文案（刷新设备、设备下拉、模式卡片、开始测试、恢复默认、检查更新、导出日志），补上 `el.closest("details:not([open])")` 过滤后为 0。已在 `.tmp/ui-round4-261224/scripts/_lib.mjs` 修正。
2. **`/discover` hero `scrollWidth = clientWidth + 64` 是装饰**：溢出元素为两个 `pointer-events-none` 的半透明装饰圆（`bg-primary-foreground/10`），被 `overflow-hidden` 裁切属预期，无可见内容被切。
3. **英文界面里的中文域名/房间名/昵称**是用户数据，不是 i18n 遗漏。
4. `en-voiceroom` 截图里同时出现「Connecting media…」是媒体连接中的瞬时态（等待时间偏短），随后连接成功；不作为缺陷。

## 五、建议的下一刀

1. **R4-1 + R3-5（同一刀）**：`<1024px` 右侧成员卡折叠为抽屉/默认收起，给 `domainWorkspace` 根容器补 `min-w-0`；820 平板恢复可读主区；顺带把 `/chat` 平板档的成员栏同样收起。
2. **R4-3（需裁决）**：移动端只保留一套「共享 / 断开」，或至少放大状态条断开按钮并拉开与画质下拉的间距。
3. **R4-2（小改）**：文字频道顶栏去掉重复的 `# 名称` 元数据（换成域名称或删除），同步改 `domainWorkspace.test.tsx`。
4. **R4-4 + R2-10**：成员卡操作命中区放大到 ≥32×32；后续统一做一轮 header 图标命中区。
5. **遗留**：R2-7 设置/资料页整理；R3-9 弱密码策略等产品结论。
## 六、修复状态（2026-12-24 后续）

| 项 | 状态 | 改动 / 证据 |
|---|---|---|
| R4-2 文字频道顶栏重复 | **已修复** | `domainWorkspace.tsx` 移除文字频道 `# 名称` 副标题（语音房保留人数元数据），同步更新 `domainWorkspace.test.tsx`；无头复核顶栏只剩 `# 验收文字房`（`shots/fix-r4-2-textroom-header.png`、`verify-fixes.log`） |
| R4-4 成员卡命中区过小 | **已修复** | `memberCard.tsx` 静音 / 音量 / 更多操作命中区由 14×14 / 36×16 / 14×14 放大到 32×32 / 40×32 / 32×32（共享缩略档 24×24 保窄列宽度）；无头实测 `verify-fixes.log`，截图 `shots/fix-r4-4-membercard-actions.png`；`roomDetail.test.tsx` 36 用例通过 |
| R4-5 英文单复数 | **已修复** | `conversationList.tsx` 会话数为 1 时用 `t("1 个会话")`，`en-US.json` 补 `"1 conversation"`、`zh-CN.json` 补 `"1 个会话"`；无头英文 `/chat` 显示「1 conversation」（`shots/fix-r4-5-en-chat-singular.png`） |
| R4-3 双入口 / 移动端三层控制 | **不处理（用户裁决）** | 保留现有双入口与状态条设计，不改 |
| R4-1 平板域工作区裁切 | **已修复** | `<1024px` 桌面紧凑模式把右侧成员卡收进右侧 Radix Dialog 抽屉（`MembersDrawer`，复用 `MemberSidebar fullWidth`），`useMembersPanel` 把宽屏持久化 `membersOpen` 与不持久化的 `membersDrawerOpen` 分离；`domainWorkspace` / `ChatPage` 根容器与 `Main` 补 `min-w-0`；`CardDesktopLayout` 列表列在 `<1024px` 收窄为 `clamp(240px, 32vw, splitWidth)` 并隐藏拖拽分隔条。820px `/domain/:id` 主卡 452px、无裁切（`shots-r4-1/domain-820.png`、`verify-r4-1.log`） |
| R3-5 平板 `/chat` 三栏过挤 | **已修复** | 同一刀：`ChatWindow` 空态与会话态顶栏补成员开关，`ChatPage` 紧凑模式渲染 `MembersDrawer`（点成员发起私聊前先关抽屉），宽屏保持常驻 `MemberSidebar`；820px `/chat` 主卡 452px（原 ~160px），抽屉右侧贴边 240px，Esc / 遮罩关闭并归还焦点（`shots-r4-1/chat-820.png`、`chat-820-drawer.png`） |
| R3-7 / R2-5 / R2-7 / R2-10 / R3-9 | 未动 | R2-7 设置相关文件曾被并发会话修改，本轮避开 |

验证：`tsc --noEmit`、`biome check`、`pnpm i18n:check` 通过；`domainWorkspace.test.tsx`(6) + `conversationList.test.tsx`(3) + `roomDetail.test.tsx`(36) + `memberActionsMenu.test.tsx` + 新增 `useMembersPanel.test.tsx`(3) / `membersDrawer.test.tsx`(2) / `chatWindow.test.tsx`(7) / `cardDesktopLayout.test.tsx`(1) 通过；无头 7 档视口（767/768/820/900/1023/1024/1440）× `/domain/:id` `/chat` 共 176 项断言全过（`verify-r4-1.log`：紧凑模式抽屉开合 / Esc / 遮罩 / 焦点归还 / 无溢出，≥1024px 列表 333px + 分隔条 + 常驻成员栏切换，767px 移动端无回归）。
