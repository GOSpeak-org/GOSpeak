# 文字房 IM 架构重构实施计划

> **状态（2026-12-14 核查）**：本文件是历史计划，已不再作为待办清单使用。
> 计划的主要目标已在实际提交中完成——`client/web/src/stores/chatStore.ts` 已删除，
> 文字房状态容器收敛到 `stores/textRoomState.ts`，协议同步与跨端未读游标已按后续提交落地。
> 文中 `TEXTROOM_IM_REFACTOR_DESIGN_2026-12-01.md` 从未入库，Spec 链接不可达；
> 保留本文仅作决策记录，勾选框状态不代表当前进度。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把文字房 IM 从「巨型 store + 双通道协议 + 本机未读」重构为分层可维护、可跨端、支持增量补拉的分阶段架构。

**Architecture:** 分四阶段渐进。阶段一纯前端拆 `chatStore.ts`（1061 行）为四个职责模块并**全量迁移 16 个调用点后删除门面**；阶段二统一身份与 ACK 语义；阶段三新增服务端「时间游标增量」与「跨端未读游标」；阶段四修性能项。每阶段独立 commit、独立验证、独立可回滚。

**Tech Stack:** React 19 + zustand + TypeScript + vitest（前端）；Go + Gin + GORM + 原生 WebSocket（后端）。

**Spec:** `TEXTROOM_IM_REFACTOR_DESIGN_2026-12-01.md`（未入库，已失效）

## Global Constraints

- **submodule 不可平铺**：改前端进 `client/`，改后端进 `server/`；根仓只提交指针。禁止把子仓文件搬进根仓。
- **兼容门面迁移完即删**（用户决策 1）：阶段一结束时 `client/web/src/stores/chatStore.ts` 必须**删除**，不留 re-export。
- **断线重放按时间游标拉增量**（用户决策 2）：新增服务端接口，语义为 `since`（排他）而非复用 `before` 分页。
- **未读跨端同步**（用户决策 3）：服务端持久化「用户 × 房间」已读游标，前端以服务端为准 + 本地乐观更新。
- **身份口径统一 `user_uuid`**：新代码禁止用 `identity` / `user_id` 作为用户唯一标识。
- **协议单一事实源**：事件名只用 `protocol.EventXxx`；改 `internal/protocol` 后必须 `go run ./cmd/gen-protocol -update-golden`，再由 `node client/scripts/check-protocol-sync.mjs` 同步前端。
- **不手改生成物**：`routeTree.gen.ts`、`client/web/src/protocol/generated/`。
- **新增表必须注册**：新 model 要加进 `db_migrations.go` 的 `migrationModels()`，否则不建表。
- **service 层不感知 HTTP**：禁止 import `gin`；错误一律返回 `*pkg.AppError`。
- **测试门禁实跑后才可宣称完成**：前端 `pnpm typecheck` + `pnpm test`；后端 `go build ./... && go vet ./... && go test ./...`。

> **注**：server 子模块根无 go.mod，Go module 根在 `server/server/`，所有后端命令须在该目录执行。
> 在子模块根直接跑 `go build ./...` 会报 `directory prefix . does not contain main module`（exit=1）。
>
> 本条同样修正了各 Step 5 提交块里的 `git add`：git 的 pathspec 与 `go` 一样**相对当前工作目录**解析，
> 在子模块根 `server/` 下 `git add internal/...` 会因路径不存在而报 `did not match any files`（exit=128），
> 改到 `server/server/` 后 `internal/...` 正确命中 `server/internal/...`，`server/gin.go` 正确命中 `server/server/gin.go`。
>
> 从 `server/server` 返回 client 需用 `cd ../../client`（只退一层会落到不存在的 `server/client`）。

## Review Focus

1. **并发切房**：用户快速在 A→B→A 房间间切换时，迟到广播/迟到增量响应不得串进当前房间列表——任何跨房间写入都必须校验 `room_uuid` 与本地 `generation`。
2. **ACK 丢失**：服务端已落库但 ACK 未送达（断网瞬间），重连后补拉必须把该消息补进来且不重复（按 `uuid` + `client_nonce` 双键幂等）。
3. **跨端未读漂移**：设备 A 已读后，设备 B 的本地未读必须被服务端游标纠正，不得只增不减。
4. **空/异常入参**：`since` 传空串、传非法时间、传未来时间；`room_uuid` 不存在；未加入房间直接拉增量——都必须返回明确 AppError 而非 panic 或空 200。
5. **超长历史**：单房间消息数极大时，增量补拉与未读游标查询不得退化为全表扫描（必须有可用索引）。

---

## 阶段一：前端 chatStore 解耦（无 wire 变更）

**阶段目标**：把 1061 行 `chatStore.ts` 拆为 4 个模块 + 1 个纯状态机，全量迁移 16 个调用点，删除门面。
**阶段验证**：`cd client/web && pnpm typecheck && pnpm test`。

### Task 1: 建立发送状态机 `messageSendMachine.ts`

**Files:**
- Create: `client/web/src/stores/messageSendMachine.ts`
- Test: `client/web/src/stores/messageSendMachine.test.ts`

**Interfaces:**
- Produces: `createSendMachine(): SendMachine`，`SendMachine` 含 `track(nonce: string): void`、`settle(nonce: string): void`、`fail(nonce: string): void`、`has(nonce: string): boolean`、`get(nonce: string): SendStatus | undefined`、`clearAll(): void`、`generation(): number`、`bumpGeneration(): number`；`type SendStatus = "pending" | "sent" | "failed"`。

- [ ] **Step 1: 写失败测试**

```ts
// client/web/src/stores/messageSendMachine.test.ts
import { describe, expect, it } from "vitest";
import { createSendMachine } from "./messageSendMachine";

describe("createSendMachine", () => {
  it("track 后 has 为真、状态为 pending", () => {
    const m = createSendMachine();
    m.track("n1");
    expect(m.has("n1")).toBe(true);
    expect(m.get("n1")).toBe("pending");
  });

  it("settle 后状态为 sent 且仍被 has 命中", () => {
    const m = createSendMachine();
    m.track("n1");
    m.settle("n1");
    expect(m.get("n1")).toBe("sent");
  });

  it("fail 后状态为 failed", () => {
    const m = createSendMachine();
    m.track("n1");
    m.fail("n1");
    expect(m.get("n1")).toBe("failed");
  });

  it("bumpGeneration 后旧 nonce 不再被 has 命中", () => {
    const m = createSendMachine();
    m.track("n1");
    const g0 = m.generation();
    const g1 = m.bumpGeneration();
    expect(g1).toBe(g0 + 1);
    expect(m.has("n1")).toBe(false);
    expect(m.get("n1")).toBeUndefined();
  });

  it("clearAll 清空所有 nonce 且 generation 递增", () => {
    const m = createSendMachine();
    m.track("n1");
    m.track("n2");
    const g0 = m.generation();
    m.clearAll();
    expect(m.has("n1")).toBe(false);
    expect(m.has("n2")).toBe(false);
    expect(m.generation()).toBe(g0 + 1);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/stores/messageSendMachine.test.ts`
Expected: FAIL，报错 `Failed to resolve import "./messageSendMachine"`。

- [ ] **Step 3: 实现 `client/web/src/stores/messageSendMachine.ts`**

用闭包持有 `Map<string, SendStatus>` 与 `generation` 计数；`bumpGeneration`/`clearAll` 同时清空 Map 并自增 generation。对外只暴露接口对象，不导出内部 Map。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/messageSendMachine.test.ts`
Expected: PASS，5 个用例全绿。

- [ ] **Step 5: 提交**

```bash
cd client && git add web/src/stores/messageSendMachine.ts web/src/stores/messageSendMachine.test.ts
git commit -m "refactor(chat): 抽出可实例化的消息发送状态机"
```

---

### Task 2: 抽出未读模块 `unreadStore.ts`

**Files:**
- Create: `client/web/src/stores/unreadStore.ts`
- Test: `client/web/src/stores/unreadStore.test.ts`
- Modify: `client/web/src/stores/chatStore.ts:69-95`（`UNREAD_STORAGE_KEY`/`loadUnread`/`persistUnread` 迁出）

**Interfaces:**
- Consumes: 无（本任务自包含）
- Produces: `useUnreadStore`（zustand hook，state: `unreadByRoom: Record<string, number>`，actions: `increment(roomUUID: string): void`、`markRead(roomUUID: string): void`、`hydrate(map: Record<string, number>): void`）；`unreadStore` 门面含 `unreadByRoom(): Record<string, number>`、`increment`、`markRead`；常量 `UNREAD_STORAGE_KEY = "gospeak_text_unread"`。

- [ ] **Step 1: 写失败测试**

```ts
// client/web/src/stores/unreadStore.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { UNREAD_STORAGE_KEY, useUnreadStore } from "./unreadStore";

describe("unreadStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useUnreadStore.setState({ unreadByRoom: {} });
  });

  it("increment 累加并持久化到 localStorage", () => {
    useUnreadStore.getState().increment("room-1");
    useUnreadStore.getState().increment("room-1");
    expect(useUnreadStore.getState().unreadByRoom["room-1"]).toBe(2);
    const raw = localStorage.getItem(UNREAD_STORAGE_KEY);
    expect(JSON.parse(raw as string)["room-1"]).toBe(2);
  });

  it("markRead 删除该房间计数并同步持久化", () => {
    useUnreadStore.getState().increment("room-1");
    useUnreadStore.getState().markRead("room-1");
    expect(useUnreadStore.getState().unreadByRoom["room-1"]).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(UNREAD_STORAGE_KEY) as string)).toEqual({});
  });

  it("hydrate 用服务端游标整体覆盖本地", () => {
    useUnreadStore.getState().increment("room-1");
    useUnreadStore.getState().hydrate({ "room-2": 5 });
    expect(useUnreadStore.getState().unreadByRoom).toEqual({ "room-2": 5 });
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/stores/unreadStore.test.ts`
Expected: FAIL，`Failed to resolve import "./unreadStore"`。

- [ ] **Step 3: 实现 `client/web/src/stores/unreadStore.ts`**

迁移 `loadUnread` / `persistUnread` 原逻辑（含隐私模式下 try/catch 兜底），用 `create<UnreadState>` 初始化 `unreadByRoom: loadUnread()`；`increment` 与 `markRead` 在 `setState` 内构造新对象并调用 `persistUnread`；`hydrate` 直接覆盖并持久化。导出双形态 hook + 门面。

- [ ] **Step 4: 从 chatStore 移除旧实现并改调用**

删除 `chatStore.ts` 的 `UNREAD_STORAGE_KEY` / `loadUnread` / `persistUnread` / `incrementUnread` / `markRoomRead`，改为从 `unreadStore` 导入；`ChatState` 暂保留 `unreadByRoom` 字段并在阶段一结束前由门面转发（Task 8 统一删除）。

- [ ] **Step 5: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/unreadStore.test.ts && pnpm typecheck`
Expected: 3 用例 PASS，typecheck 无错。

- [ ] **Step 6: 提交**

```bash
cd client && git add web/src/stores/unreadStore.ts web/src/stores/unreadStore.test.ts web/src/stores/chatStore.ts
git commit -m "refactor(chat): 未读计数独立为 unreadStore"
```

---

### Task 3: 抽出私聊模块 `directMessageStore.ts`

**Files:**
- Create: `client/web/src/stores/directMessageStore.ts`
- Test: `client/web/src/stores/directMessageStore.test.ts`
- Modify: `client/web/src/stores/chatStore.ts:598-1003`（私聊相关函数迁出）

**Interfaces:**
- Consumes: `mergePrivateMessages`、`remapConversationList`、`remapPrivateMessages`、`remapRecordKey`（来自 `@/utils/chat-merge`）；`conversation` API。
- Produces: `useDirectMessageStore`（state: `conversations`、`activeConversationID`、`pmMessages`、`pmHasMore`、`pmNextCursor`、`loadingList`、`loadingMessages`）；`directMessageStore` 门面含 `loadConversations`、`selectConversation`、`loadMoreMessages`、`sendDirect`、`startConversation`、`markRead`、`handlePrivateNew`。

- [ ] **Step 1: 写失败测试**

```ts
// client/web/src/stores/directMessageStore.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDirectMessageStore } from "./directMessageStore";

vi.mock("@/api/conversation", () => ({
  listConversations: vi.fn(async () => []),
  getConversationMessages: vi.fn(async () => ({ items: [], has_more: false, next_cursor: "" })),
  markConversationRead: vi.fn(async () => undefined),
  sendDirectMessage: vi.fn(),
}));

describe("directMessageStore", () => {
  beforeEach(() => {
    useDirectMessageStore.setState({
      conversations: [], activeConversationID: null, pmMessages: {},
      pmHasMore: {}, pmNextCursor: {}, loadingList: false, loadingMessages: {},
    });
  });

  it("loadConversations 成功后复位 loadingList", async () => {
    await useDirectMessageStore.getState().loadConversations();
    expect(useDirectMessageStore.getState().loadingList).toBe(false);
    expect(useDirectMessageStore.getState().conversations).toEqual([]);
  });

  it("loadConversations 失败时吞错并复位 loadingList", async () => {
    const { listConversations } = await import("@/api/conversation");
    (listConversations as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("boom"));
    await expect(useDirectMessageStore.getState().loadConversations()).resolves.toBeUndefined();
    expect(useDirectMessageStore.getState().loadingList).toBe(false);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/stores/directMessageStore.test.ts`
Expected: FAIL，`Failed to resolve import "./directMessageStore"`。

- [ ] **Step 3: 实现 `directMessageStore.ts`**

搬迁 `loadConversations` / `selectConversation` / `loadMoreMessages` / `sendDirect` / `startConversation` / `markRead` / `handlePrivateNew` 及其私有辅助函数（`tempConversationID` / `isLocalConversationID` / `replaceConversationID` / `resolvePrivateConversationID` / `upsertPrivateConversation` / `appendPrivateMessage` / `acceptPrivateMessage`）。`loadConversations` 必须带 **generation 保护**（自增 token，仅最新一次复位 `loadingList` 与写 state）且 **try/catch 吞错**（Review Focus 3 与全栈 review :727/:744）。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/directMessageStore.test.ts`
Expected: 2 用例 PASS。

- [ ] **Step 5: 提交**

```bash
cd client && git add web/src/stores/directMessageStore.ts web/src/stores/directMessageStore.test.ts web/src/stores/chatStore.ts
git commit -m "refactor(chat): 私聊独立为 directMessageStore 并修并发与吞错"
```

---

### Task 4: 抽出文字房模块 `textRoomStore.ts`

**Files:**
- Create: `client/web/src/stores/textRoomStore.ts`
- Test: `client/web/src/stores/textRoomStore.test.ts`
- Modify: `client/web/src/stores/chatStore.ts:43-67,120-600`

**Interfaces:**
- Consumes: `messageSendMachine`（Task 1）、`unreadStore`（Task 2）、`socketStore`、`listMessages`。
- Produces: `useTextRoomStore`（state: `textRoom`、`textRoomName`、`textRoomDomainUUID`、`textRoomPassword`、`textRoomError`、`textRoomNeedsPassword`、`messages`、`hasMore`、`nextBefore`、`isAtBottom`、`loading`、`reactions`）；`textRoomStore` 门面含 `joinTextRoom`、`leaveTextRoom`、`retryTextRoomWithPassword`、`loadInitial`、`loadMore`、`send`、`retryMessage`、`applyCreated`、`applyUpdated`、`applyDeleted`、`applyReaction`、`deleteMessage`、`setIsAtBottom`。

- [ ] **Step 1: 写失败测试**

```ts
// client/web/src/stores/textRoomStore.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTextRoomStore } from "./textRoomStore";

vi.mock("@/api/message", () => ({
  listMessages: vi.fn(async () => ({ items: [], has_more: false, next_before: "" })),
}));

const baseDto = {
  uuid: "m1", room_uuid: "room-1", author_id: "alice", author_uuid: "u-alice",
  author_name: "Alice", author_avatar: "", content: "hi", deleted: false,
  created_at: "2026-12-01T00:00:00Z",
};

describe("textRoomStore", () => {
  beforeEach(() => {
    useTextRoomStore.setState({
      textRoom: "room-1", textRoomName: "room", textRoomDomainUUID: null,
      messages: [], hasMore: false, nextBefore: null, loading: false, reactions: {},
    });
  });

  it("applyCreated 收到其它房间的消息时丢弃", () => {
    useTextRoomStore.getState().applyCreated({ ...baseDto, room_uuid: "room-2" } as never);
    expect(useTextRoomStore.getState().messages).toHaveLength(0);
  });

  it("applyCreated 收到本房间消息时插入", () => {
    useTextRoomStore.getState().applyCreated(baseDto as never);
    expect(useTextRoomStore.getState().messages).toHaveLength(1);
  });

  it("applyDeleted 标记 deleted 而非移除", () => {
    useTextRoomStore.getState().applyCreated(baseDto as never);
    useTextRoomStore.getState().applyDeleted({ uuid: "m1" });
    expect(useTextRoomStore.getState().messages[0].deleted).toBe(true);
  });

  it("applyReaction added 去重追加", () => {
    useTextRoomStore.getState().applyReaction({ action: "added", message_uuid: "m1", user_id: "u1", emoji: "👍" });
    useTextRoomStore.getState().applyReaction({ action: "added", message_uuid: "m1", user_id: "u1", emoji: "👍" });
    expect(useTextRoomStore.getState().reactions["m1"]["👍"]).toEqual(["u1"]);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/stores/textRoomStore.test.ts`
Expected: FAIL，`Failed to resolve import "./textRoomStore"`。

- [ ] **Step 3: 实现 `textRoomStore.ts`**

搬迁文字房全部 state 与函数；`pendingNonces` 改用 Task 1 的 `createSendMachine()`；`socketCleanups` 收进模块内部并随 `joinTextRoom`/`leaveTextRoom` 绑定解绑；`applyCreated` 保留「房间不匹配即丢弃」（Review Focus 1）与 nonce 幂等替换。`incrementUnread`/`markRoomRead` 改调 `unreadStore`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/textRoomStore.test.ts`
Expected: 4 用例 PASS。

- [ ] **Step 5: 提交**

```bash
cd client && git add web/src/stores/textRoomStore.ts web/src/stores/textRoomStore.test.ts web/src/stores/chatStore.ts
git commit -m "refactor(chat): 文字房独立为 textRoomStore 并内聚发送状态机"
```

---

### Task 5: 修正未读身份口径为 `author_uuid`

**Files:**
- Modify: `client/web/src/stores/textRoomStore.ts`（`incrementUnread` 内）
- Test: `client/web/src/stores/textRoomStore.test.ts`

**Interfaces:**
- Consumes: Task 2 `unreadStore.increment`、Task 4 `textRoomStore`。
- Produces: 无新接口；行为变更：自己发的消息不计未读。

- [ ] **Step 1: 写失败测试**

```ts
it("自己发的消息按 author_uuid 判重，不计未读", () => {
  const me = { uuid: "u-me", name: "alice", display_name: "Alice" };
  // 昵称已改，author_id 仍是旧名，旧实现会误计未读
  useTextRoomStore.setState({ textRoom: null });
  useTextRoomStore.getState().applyIncoming({ ...baseDto, room_uuid: "room-9", author_id: "old-name", author_uuid: "u-me" } as never);
  expect(useUnreadStore.getState().unreadByRoom["room-9"]).toBeUndefined();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/stores/textRoomStore.test.ts -t "author_uuid"`
Expected: FAIL，未读数被错误累加为 1。

- [ ] **Step 3: 改为按 `author_uuid` 判重**

把 `incrementUnread` 中的 `dto.author_id === me.name || dto.author_id === me.display_name` 替换为 `dto.author_uuid === me.uuid`；`me` 取 `useUserStore.getState().user`。`author_uuid` 为空时**保守计未读**（宁可多提示不漏提示），并在代码注释写明该取舍。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/textRoomStore.test.ts`
Expected: 全部用例 PASS。

- [ ] **Step 5: 提交**

```bash
cd client && git add web/src/stores/textRoomStore.ts web/src/stores/textRoomStore.test.ts
git commit -m "fix(chat): 未读判重改用 author_uuid，避免改昵称后误计"
```

---

### Task 6: 迁移全部 16 个调用点

**Files:**
- Modify: `client/web/src/layouts/layout.tsx`、`layouts/common/domainWorkspace.tsx`、`layouts/common/channelHeader.tsx`、`pages/(app)/chat.tsx`、`stores/textRoomUiStore.ts`、`components/textRoom/{TextRoomPanel,MessageList,MessageInput,MessageItem,TypingIndicator,MessageInput.test}.tsx`、`components/room/VoiceSessionProvider.tsx`、`components/chat/{conversationList,chatWindow}.tsx`、`components/room/components/{passwordModal,roomItem}.tsx`

**Interfaces:**
- Consumes: Task 2/3/4 导出的 `useTextRoomStore`、`textRoomStore`、`useDirectMessageStore`、`directMessageStore`、`useUnreadStore`。
- Produces: 全仓不再有 `@/stores/chatStore` 导入。

- [ ] **Step 1: 写守卫测试**

```ts
// client/web/src/stores/chatStoreMigration.test.ts
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("chatStore 迁移完整性", () => {
  it("src 下不再有 @/stores/chatStore 导入", () => {
    const offenders = walk("src").filter((f) =>
      readFileSync(f, "utf8").includes("@/stores/chatStore"),
    );
    expect(offenders).toEqual([]);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/stores/chatStoreMigration.test.ts`
Expected: FAIL，列出 16 个仍引用 `@/stores/chatStore` 的文件。

- [ ] **Step 3: 逐文件改写导入**

- 只用 `useChatStore` 读文字房字段的（`layout.tsx`、`channelHeader.tsx`、`textRoomUiStore.ts`、`TextRoomPanel`、`TypingIndicator`、`VoiceSessionProvider`）→ 改 `useTextRoomStore`。
- 用 `chatStore.send/joinTextRoom/leaveTextRoom/loadMore/retryMessage/deleteMessage` → 改 `textRoomStore` 同名方法。
- 用 `chatStore.markRoomRead` / `unreadByRoom` → 改 `unreadStore`。
- 用私聊方法（`conversationList`、`chatWindow`、`pages/(app)/chat.tsx`）→ 改 `directMessageStore` / `useDirectMessageStore`。
- `MessageInput.test.tsx` 的 store 打桩同步替换。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/chatStoreMigration.test.ts && pnpm typecheck`
Expected: 守卫测试 PASS，typecheck 无错。

- [ ] **Step 5: 提交**

```bash
cd client && git add -A web/src
git commit -m "refactor(chat): 全量迁移 chatStore 调用点至分域 store"
```

---

### Task 7: 删除兼容门面 `chatStore.ts`

**Files:**
- Delete: `client/web/src/stores/chatStore.ts`
- Modify: `client/web/docs/design/AGENTS-stores.md`（更新 store 清单）

**Interfaces:**
- Consumes: Task 6 完成后的无引用状态。
- Produces: 无；净删除。

- [ ] **Step 1: 删除文件并更新文档**

```bash
cd client && rm web/src/stores/chatStore.ts
```

在 `web/docs/design/AGENTS-stores.md` 的 Stores 表中，把 `chatStore.ts` 一行替换为 `textRoomStore.ts` / `directMessageStore.ts` / `unreadStore.ts` / `messageSendMachine.ts` 四行并各自写明职责。

- [ ] **Step 2: 全量验证**

Run: `cd client/web && pnpm typecheck && pnpm test -- --no-file-parallelism --maxWorkers=1`
Expected: typecheck 无错；测试全绿（含 Task 6 守卫测试）。

- [ ] **Step 3: 提交**

```bash
cd client && git add -A web/src web/docs
git commit -m "refactor(chat): 删除 chatStore 兼容门面，完成解耦"
```

---

## 阶段二：身份口径与 ACK 语义一致性

**阶段目标**：钉死 ACK 语义、对齐 typing 常量。wire 报文不变。
**阶段验证**：`cd server/server && go test ./internal/protocol/...`；前端 typing 相关测试。

### Task 8: 钉死 ACK 与 `message:created` 语义

**Files:**
- Modify: `server/server/internal/protocol/events.go`（注释）、`server/server/internal/protocol/message_payloads.go`
- Test: `server/server/internal/protocol/catalog_test.go`

**Interfaces:**
- Produces: 无新符号；在 `EventMessageSend` 条目注释中写明「ACK = 已受理，`message:created` = 唯一落库事实」。

- [ ] **Step 1: 写失败测试**

```go
// catalog_test.go 追加
func TestMessageSendAckSemanticsDocumented(t *testing.T) {
	entry, ok := catalogEntry(EventMessageSend)
	if !ok {
		t.Fatalf("message:send missing from catalog")
	}
	if !entry.Ack {
		t.Fatalf("message:send must require ACK")
	}
	if entry.AckData != "" {
		t.Fatalf("message:send ACK must carry no data, got %q", entry.AckData)
	}
}
```

（若 `catalogEntry` 助手不存在，按 `catalog_test.go` 既有遍历方式实现同名查询。）

- [ ] **Step 2: 跑测试确认失败或确认为真**

Run: `cd server/server && go test ./internal/protocol/ -run TestMessageSendAckSemanticsDocumented -v`
Expected: 若断言已成立则 PASS（该步用于**锁定**既有契约，防回归）；若 `AckData` 非空则 FAIL，需先修正目录条目。

- [ ] **Step 3: 补文档注释**

在 `events.go` 的 `EventMessageSend` 常量上方与 `Catalog` 对应条目处写明：成功 ACK 无 data，仅表示「服务端已受理」；消息落库事实**只能**由 `message:created` 表达；客户端不得以 ACK 成功作为消息已送达依据。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd server/server && go test ./internal/protocol/... && go run ./cmd/gen-protocol -update-golden`
Expected: 测试 PASS；golden 无 diff（纯注释变更不产出 wire 变化）。

- [ ] **Step 5: 提交**

```bash
cd server/server && git add internal/protocol && git commit -m "docs(protocol): 钉死 message:send ACK 与 message:created 语义边界"
```

---

### Task 9: 对齐 typing TTL 常量

**Files:**
- Modify: `server/server/internal/signal/hub_typing.go:12-14`（注释）、`client/web/src/stores/typingStore.ts:10`
- Test: `client/web/src/stores/typingStore.test.ts`

**Interfaces:**
- Produces: 前端 `TYPING_TTL_MS` 与后端注释一致为 `6000`（6s）。

- [ ] **Step 1: 写失败测试**

```ts
it("TYPING_TTL_MS 为 6000 且大于后端 2s 心跳间隔", () => {
  expect(TYPING_TTL_MS).toBe(6000);
  expect(TYPING_TTL_MS).toBeGreaterThan(2000);
});
```

- [ ] **Step 2: 跑测试确认当前状态**

Run: `cd client/web && pnpm vitest run src/stores/typingStore.test.ts -t "TYPING_TTL_MS"`
Expected: PASS（前端已是 6000）；本步确认事实基线。

- [ ] **Step 3: 修正后端注释**

把 `hub_typing.go` 中「前端收到后会刷新本地 5s TTL」改为「前端 `TYPING_TTL_MS` 为 6s，2s 心跳足以维持不闪烁」；`typingStaleAfter` 注释保持不变。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/typingStore.test.ts` 与 `cd server/server && go build ./...`
Expected: 测试 PASS，构建通过。

- [ ] **Step 5: 提交**

```bash
cd server/server && git add internal/signal/hub_typing.go && git commit -m "docs(signal): 修正 typing TTL 注释与前端常量一致"
cd ../../client && git add web/src/stores/typingStore.test.ts && git commit -m "test(chat): 锁定 typing TTL 常量"
```

---

## 阶段三：服务端增量补拉与跨端未读

**阶段目标**：新增「时间游标增量」接口与「用户×房间未读游标」持久化。
**阶段验证**：`cd server/server && go build ./... && go vet ./... && go test ./...`；前端对应 API 单测。

### Task 10: 新增未读游标模型与迁移

**Files:**
- Create: `server/server/internal/model/room_read_cursor.go`
- Modify: `server/server/internal/repository/db_migrations.go:302-338`（`migrationModels()` 追加）
- Test: `server/server/internal/repository/room_read_cursor_repo_test.go`

**Interfaces:**
- Produces: `model.RoomReadCursor{ID uint; UserUUID string; RoomUUID string; LastReadMessageUUID string; LastReadAt time.Time; CreatedAt; UpdatedAt}`，表名 `room_read_cursors`，唯一索引 `(user_uuid, room_uuid)`。

- [ ] **Step 1: 写失败测试**

```go
func TestRoomReadCursorAutoMigrate(t *testing.T) {
	db := newTestDB(t) // 沿用仓库既有测试建库助手
	if !db.Migrator().HasTable(&model.RoomReadCursor{}) {
		t.Fatal("room_read_cursors table not created")
	}
	if !db.Migrator().HasIndex(&model.RoomReadCursor{}, "idx_room_read_cursor_user_room") {
		t.Fatal("unique index missing")
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd server/server && go test ./internal/repository/ -run TestRoomReadCursorAutoMigrate -v`
Expected: FAIL，表不存在。

- [ ] **Step 3: 建模型并注册迁移**

新建 `model/room_read_cursor.go`：`UserUUID` 与 `RoomUUID` 均 `size:36;not null`，复合唯一索引 `uniqueIndex:idx_room_read_cursor_user_room`（priority 1/2）；`LastReadMessageUUID size:36`；`LastReadAt time.Time`。在 `migrationModels()` 末尾追加 `&model.RoomReadCursor{}`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd server/server && go test ./internal/repository/ -run TestRoomReadCursorAutoMigrate -v`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
cd server/server && git add internal/model/room_read_cursor.go internal/repository/db_migrations.go internal/repository/room_read_cursor_repo_test.go
git commit -m "feat(unread): 新增 room_read_cursors 表与唯一索引"
```

---

### Task 11: 未读游标仓储与 service

> **契约提示（t40 补）**：本任务的 `Test:` 文件属于 **inScope**，不是参考清单。
> 派发任务时必须把下面 Test 行里的文件同时写进 inScope，否则会出现「acceptance 要求补测试
> 但测试文件不在 inScope」的契约缺口（t10 已实际踩中）。Task 13 / Task 14 同理。

**Files:**
- Create: `server/server/internal/repository/room_read_cursor_repo.go`
- Modify: `server/server/internal/service/message_service.go`（注入 repo）、`server/server/gin.go`（装配）
- Test: `server/server/internal/repository/room_read_cursor_repo_test.go`

**Interfaces:**
- Produces: `(*RoomReadCursorRepository) Upsert(userUUID, roomUUID, messageUUID string, at time.Time) error`、`Get(userUUID, roomUUID string) (*model.RoomReadCursor, error)`、`ListByUser(userUUID string) ([]model.RoomReadCursor, error)`；`(*MessageService) MarkRoomRead(userUUID, roomUUID, messageUUID string) error`、`(*MessageService) ListUnreadCursors(userUUID string) ([]model.RoomReadCursor, error)`。

- [ ] **Step 1: 写失败测试**

```go
func TestRoomReadCursorUpsertIsIdempotent(t *testing.T) {
	repo := repository.NewRoomReadCursorRepository(newTestDB(t))
	if err := repo.Upsert("u1", "r1", "m1", time.Now()); err != nil { t.Fatal(err) }
	if err := repo.Upsert("u1", "r1", "m2", time.Now()); err != nil { t.Fatal(err) }
	got, err := repo.Get("u1", "r1")
	if err != nil { t.Fatal(err) }
	if got.LastReadMessageUUID != "m2" { t.Fatalf("got %q", got.LastReadMessageUUID) }
	var n int64
	repo.db.Model(&model.RoomReadCursor{}).Where("user_uuid = ? AND room_uuid = ?", "u1", "r1").Count(&n)
	if n != 1 { t.Fatalf("rows = %d, want 1", n) }
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd server/server && go test ./internal/repository/ -run TestRoomReadCursorUpsertIsIdempotent -v`
Expected: FAIL，`undefined: repository.NewRoomReadCursorRepository`。

- [ ] **Step 3: 实现仓储与 service**

`Upsert` 用 `clause.OnConflict{Columns: [user_uuid, room_uuid], DoUpdates: [last_read_message_uuid, last_read_at, updated_at]}` 单语句覆盖（避免先删后插的并发唯一键冲突，参考 `mute_repo` 同类教训）。service 方法只做参数校验与转发，错误包 `pkg.NewAppError`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd server/server && go test ./internal/repository/ -run TestRoomReadCursorUpsertIsIdempotent -v`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
cd server/server && git add internal/repository/room_read_cursor_repo.go internal/service/message_service.go server/gin.go
git commit -m "feat(unread): 未读游标仓储与 service，Upsert 幂等"
```

---

### Task 12: 未读游标 HTTP 接口

**Files:**
- Create: `server/server/internal/router/routes/message/unread.go`（或并入既有 `routes.go`）
- Modify: `server/server/internal/handler/message_handler.go`（新增两方法）、`routes/message/routes.go`
- Test: `server/server/internal/router/routes/message/routes_test.go`

**Interfaces:**
- Produces: `POST /api/v1/room/messages/mark-read`（body `{room_uuid, message_uuid}`）、`POST /api/v1/room/messages/unread`（body `{}`，返回 `{items: [{room_uuid, last_read_message_uuid, last_read_at}]}`）。

- [ ] **Step 1: 写失败测试**

```go
{name: "mark-read", path: "/message/messages/mark-read", payload: map[string]string{"room_uuid": room.UUID, "message_uuid": "m1"}},
{name: "unread", path: "/message/messages/unread", payload: map[string]string{}},
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd server/server && go test ./internal/router/routes/message/ -v`
Expected: FAIL，404 或路由缺失。

- [ ] **Step 3: 实现 handler 与路由**

`MarkRead` 校验 `room_uuid` 非空与房间存在（复用 `h.roomOf`）、校验 `PermMessageRead`，再调 `msgSvc.MarkRoomRead(currentUserUUID(c), ...)`；`Unread` 调 `ListUnreadCursors` 并以 `pkg.Success(c, gin.H{"items": ...})` 返回。两接口均走既有鉴权中间件。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd server/server && go test ./internal/router/routes/message/ -v && go build ./...`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
cd server/server && git add internal/handler/message_handler.go internal/router/routes/message
git commit -m "feat(unread): 未读游标 mark-read / unread 接口"
```

---

### Task 13: 时间游标增量拉取

> **契约提示（t40 补）**：本任务的 `Test:` 文件（`message_repo_test.go`）属于 **inScope**。
> 派发时请一并写入 inScope（t12 已实际踩中该缺口）。

**Files:**
- Modify: `server/server/internal/repository/message_repo.go`（新增 `ListSince`）、`service/message_history.go`（新增 `ListSinceHistory`）、`handler/message_handler.go`、`routes/message/routes.go`
- Test: `server/server/internal/repository/message_repo_test.go`

**Interfaces:**
- Produces: `(*MessageRepository) ListSince(roomUUID string, since time.Time, limit int) ([]model.Message, bool, error)`（`created_at > since`，ASC）；`(*MessageService) ListSinceHistory(roomUUID string, actor MessageActor, sinceRFC3339 string, limit int, password string) ([]MessageDTO, bool, error)`；`POST /api/v1/room/messages/since`（body `{room_uuid, since, limit, password}`）。

- [ ] **Step 1: 写失败测试**

```go
func TestMessageRepoListSinceExcludesBoundary(t *testing.T) {
	repo, db := newMessageRepoWithDB(t)
	t0 := time.Now().Add(-time.Hour)
	seed := func(uuid string, at time.Time) {
		if err := db.Create(&model.Message{UUID: uuid, RoomUUID: "r1", AuthorID: "a", Content: "c", CreatedAt: at}).Error; err != nil { t.Fatal(err) }
	}
	seed("m1", t0)
	seed("m2", t0.Add(time.Minute))
	rows, _, err := repo.ListSince("r1", t0, 100)
	if err != nil { t.Fatal(err) }
	if len(rows) != 1 || rows[0].UUID != "m2" {
		t.Fatalf("rows = %+v, want only m2 (boundary excluded)", rows)
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd server/server && go test ./internal/repository/ -run TestMessageRepoListSinceExcludesBoundary -v`
Expected: FAIL，`repo.ListSince undefined`。

- [ ] **Step 3: 实现 ListSince 与 service/handler**

`ListSince` 用 `q.Where("created_at > ?", since).Order("created_at ASC").Order("id ASC").Limit(limit+1)`，复用 `idx_msg_room_created`（Review Focus 5）；`limit` 钳制 `[1,200]`，默认 100。service 校验 `since` 可解析为 RFC3339 且不晚于当前时间（Review Focus 4），非法值返回 `pkg.NewAppError(pkg.INVALID_PARAMS, "invalid since")`。handler 复用 `PermMessageRead` 校验。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd server/server && go test ./internal/repository/ -run TestMessageRepoListSince -v && go build ./...`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
cd server/server && git add internal/repository/message_repo.go internal/service/message_history.go internal/handler/message_handler.go internal/router/routes/message
git commit -m "feat(message): 按时间游标增量拉取 ListSince"
```

---

### Task 14: 前端接入增量补拉与跨端未读

> **契约提示（t40 补）**：本任务的 `Test:` 文件（`unreadStore.test.ts`、`message.test.ts`）
> 属于 **inScope**。派发时请一并写入，避免同类契约缺口重复出现。

**Files:**
- Create: `client/web/src/api/unread.ts`
- Modify: `client/web/src/api/message.ts`（新增 `listMessagesSince`）、`client/web/src/stores/textRoomStore.ts`（重连补拉）、`client/web/src/stores/unreadStore.ts`（`hydrate` 接服务端）
- Test: `client/web/src/stores/unreadStore.test.ts`、`client/web/src/api/message.test.ts`

**Interfaces:**
- Produces: `listMessagesSince(room_uuid, since, limit?, password?): Promise<MessageListResult>`；`markRoomReadRemote(room_uuid, message_uuid): Promise<void>`；`listUnreadCursors(): Promise<UnreadCursor[]>`；`textRoomStore.replaySinceLastMessage(): Promise<void>`。

- [ ] **Step 1: 写失败测试**

```ts
it("replaySinceLastMessage 用本地最后一条消息时间作为 since", async () => {
  const { listMessagesSince } = await import("@/api/message");
  useTextRoomStore.setState({
    textRoom: "room-1", textRoomName: "room",
    messages: [{ ...baseDto, created_at: "2026-12-01T00:00:00Z" } as never],
  });
  await useTextRoomStore.getState().replaySinceLastMessage();
  expect(listMessagesSince).toHaveBeenCalledWith("room-1", "2026-12-01T00:00:00Z", 200, undefined);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/stores/textRoomStore.test.ts -t "replaySinceLastMessage"`
Expected: FAIL，方法不存在。

- [ ] **Step 3: 实现前端接入**

`listMessagesSince` 走 `POST /api/v1/room/messages/since`，`skipErrorToast: true`；`replaySinceLastMessage` 取本地最后一条消息的 `created_at` 作为 `since`，结果用 `mergeMessages` 合并（按 uuid 去重，Review Focus 2）；无消息时直接返回。`markRoomReadRemote` 在 `markRead` 内**乐观更新本地后**调用，失败仅记日志不回滚（未读不是强一致数据）。应用启动/重连时调 `listUnreadCursors()` → `unreadStore.hydrate()`（Review Focus 3）。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/stores/unreadStore.test.ts src/stores/textRoomStore.test.ts && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
cd client && git add web/src/api web/src/stores
git commit -m "feat(chat): 接入时间游标增量补拉与跨端未读同步"
```

---

## 阶段四：性能与扩展性

### Task 15: 修正虚拟列表 key

**Files:**
- Modify: `client/web/src/components/textRoom/MessageList.tsx:205`
- Test: `client/web/src/components/textRoom/MessageList.test.tsx`

**Interfaces:**
- Produces: `useVirtualizer` 传入 `getItemKey: (i) => rows[i]?.key ?? i`，渲染用 `key={row.key}`。

- [ ] **Step 1: 写失败测试**

```tsx
it("虚拟列表使用稳定 row.key 而非索引", () => {
  render(<MessageList />);
  const items = screen.getAllByTestId("message-row");
  expect(items[0].getAttribute("data-key")).not.toBe("0");
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd client/web && pnpm vitest run src/components/textRoom/MessageList.test.tsx`
Expected: FAIL，key 为索引。

- [ ] **Step 3: 改 getItemKey 与 key**

给 `useVirtualizer` 加 `getItemKey`，渲染处 `key={row.key}`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd client/web && pnpm vitest run src/components/textRoom/MessageList.test.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
cd client && git add web/src/components/textRoom/MessageList.tsx web/src/components/textRoom/MessageList.test.tsx
git commit -m "perf(textroom): 虚拟列表改用稳定 key，避免复用错位"
```

---

### Task 16: 广播扇出改为非阻塞

**Files:**
- Modify: `server/server/internal/ws/fanout.go:163`
- Test: `server/server/internal/ws/fanout_test.go`

**Interfaces:**
- Produces: `sendAll` 改为非阻塞入队；队列满时丢弃并累加 `dropped` 计数（暴露为 metrics 或返回值），不再 `wg.Wait` 阻塞 deliver worker。

- [ ] **Step 1: 写失败测试**

```go
func TestFanoutSendAllDoesNotBlockOnSlowClient(t *testing.T) {
	// 构造 1 个永不消费的慢客户端 + N 个正常客户端
	// 断言 sendAll 在 1s 内返回，且 dropped > 0
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd server/server && go test ./internal/ws/ -run TestFanoutSendAllDoesNotBlockOnSlowClient -v`
Expected: FAIL，超时或阻塞。

- [ ] **Step 3: 实现非阻塞入队**

`select { case jobs <- target: default: dropped++ }`，移除对慢客户端的同步 `wg.Wait`；总时限用 `context.WithTimeout` 裁剪剩余 targets。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd server/server && go test ./internal/ws/ -v && go build ./...`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
cd server/server && git add internal/ws/fanout.go internal/ws/fanout_test.go
git commit -m "perf(ws): 广播扇出改非阻塞入队，慢客户端不拖垮 deliver"
```

---

## 收口验证（全部任务完成后）

- [ ] `cd client/web && pnpm typecheck && pnpm test -- --no-file-parallelism --maxWorkers=1`
- [ ] `cd server/server && go build ./... && go vet ./... && go test ./...`
- [ ] `cd server/server && go run ./cmd/gen-protocol -update-golden && git diff --exit-code internal/genprotocol/testdata/golden`
- [ ] `node client/scripts/check-protocol-sync.mjs`
- [ ] `git submodule status`（根仓三条指针均无 `+` 前缀）
