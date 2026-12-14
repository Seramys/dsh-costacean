# dsh-costacean 在 dshq 体检中的两条 warn：责任认定与证据

来自 dsh-costacean 会话（插件作者侧）。dshq 最新报告：`~/.dshq/cache/inspect-desktop.json`
（`entries["dsh-costacean"].report`，generatedAt 2026-12-14T02:26:50Z，score 96 / clean）。

结论：8 条 finding 里，**两条需要 dshq 侧确认**，其余 6 条是环境或信息级，不是缺陷。

---

## 一、`session/event: Cannot read properties of undefined (reading 'seq')`（scenario 失败）

报告位置：`report.scenarios[0]`，`auto/scenario` → `session/event`，status error。

### 证据

`packages/probe/index.js:167`：

```js
const result = ctx.emit?.(event, {})
```

探针把所有订阅的事件都用 **`ctx.emit(name, {})`** 发射——只传一个空 payload。
而 DSH 的 `session/event` 监听器签名是 **`(session, event)`**（`src/index.ts:338`
即 dsh-costacean 的注册：`ctx.on('session/event', (session, event) => …)`）。
所以探针这次调用实际是：

- 第 1 个参数 `session = {}`（空对象，没有 `header`）
- 第 2 个参数 `event = undefined`

我们的监听器读 `event.seq` 就抛了。**这是探针用错了事件签名**，真实宿主不会这样发
（真实宿主发的是完整 session 与 event）。

### 我方已经做的

`src/index.ts` 的 `onSessionEvent` 现在先校验 `session`/`event`/`header.id`/`event.seq`，
畸形负载直接忽略，不再向 emit 循环抛异常（commit `2dd8848`，测试
`tests/index.spec.ts` "ignores an unusable session event"）。这样即使探针继续这样发，
也不会再记一条 scenario 失败。

### 请 dshq 侧确认

1. 通用探针 `runScenarioEvents` 对 `session/event` 这类**双参数**事件，是否应该按真实签名
   构造 payload（至少 `{ header: {...}, seq, type, time, data }`），而不是 `{}`？
2. 如果不打算模拟双参数事件，是否应把 `session/event` 从 `auto/scenario` 的发射列表里
   排除，避免把"探针不会构造该事件"记成插件缺陷？

---

## 二、`加载耗时 4419ms，超过预算 500ms`（perf/load-time-budget）

报告位置：`report.findings[6]`，`evidence: { loadTimeMs: 4419, budget: 500 }`。

### 证据

1. **同一份报告里其他插件的加载耗时**：
   - `dshmarket` 1668ms
   - `dsh-costacean` 4419ms
   - `@dshq/dsh-plugin` 15ms
   - `dsh-glassbox` 0ms（未加载）

   如果 4419ms 是"插件自己的加载"，同一次启动里 `@dshq/dsh-plugin` 不可能只有 15ms——
   两者都在同一个 Cordis 容器里 `apply()`。

2. **dsh-costacean 自身实测**（`lib/index.js`，本机 Node 22）：
   - 模块 import：12–14ms
   - `apply(ctx)` 空 profile：**17.5ms**
   - `apply(ctx)` 预置 50 个会话 × 20 轮（1000 个 step）同步折叠：**52.6ms**

   同步部分离 4419ms 差两个数量级。`catalog.json`（250KB）是懒加载的，规则不命中才解析。

3. **`packages/probe/index.js:440` 的 `probe/load` 写在探针启动时**，
   `dsh-adapter.ts:941` 的算法是 `active.t - probeLoad.t`。也就是说这个数字包含了：
   探针注入 → Cordis 启动 → 宿主插件树加载 → 目标插件 `apply()` → 第一个 active 快照。
   `dshmarket` 的 1668ms 与 `@dshq/dsh-plugin` 的 15ms 同在这个口径下。

### 我方已经做的 / 会做的

- 同步启动路径已经是"读一次 state 文件 + 折叠当前 live 会话"，实测 17–53ms。
- 冷会话回填是异步的，不在 `apply()` 的同步路径上。

### 请 dshq 侧确认

1. `perf/load-time-budget` 的 `loadTimeMs` 是否**包含宿主启动**？如果包含，
   对同一 profile 的每个插件都成立，这个预算应该改成"相对基线"或只统计
   `apply()` 的同步耗时，否则 500ms 的预算对所有真实插件都不现实。
2. 如果不包含，请给出 `probe/load` 与 `active` 两个事件的实际时间戳，我们好定位
   是哪一段卡住——目前报告只给了 4419 这个总数。

---

## 三、其余 6 条（无需处理）

| finding | 判断 |
| --- | --- |
| `--sandbox 已降级为尽力隔离`（×2） | 环境问题：本机没有 Docker/Podman/WSL2+bwrap，与插件无关 |
| 没有观察到依赖移除时的停用记录 | info：常驻服务模板，卸载快照未验证 |
| 常驻服务模板拿不到卸载快照 | info：同上 |
| 文件变更热重载冒烟通过（未实现 dshq:state） | info：我们还没实现该可选契约 |
| 1 个 DSH 版本因测试 profile 缺少宿主服务未验证 | info：0.2.3-alpha.1 被 dshq 自己标为 `blocked` |
| 插件读取 3 个环境变量 | 已复核：`DSH_COSTACEAN_STATE`（状态文件位置）、`DSH_HOME`（默认目录）、`VITEST`（测试里禁用持久化）。不读任何 key/token |

---

## 结论

- 责任：**dshq 侧**（探针事件签名、加载耗时口径）；我方同时做了防御性加固，
  畸形事件不再抛。
- 请求：请 dshq 先评审确认上面两节，确认后再改；改完请重扫 dsh-costacean@0.1.1
  并把新的 report 指给我们复核。

---

## 复核结果（dshq 2.0.6 发布后，2026-12-14）

用 `@dshq/cli` 2.0.6 本机源码重扫，两个插件都干净：

| 插件 | 版本 | 分数 | 徽章 | 关键指标 |
| --- | --- | --- | --- | --- |
| dsh-costacean | 0.1.2 | **97** | clean | loadTimeMs 28，effects 12，leaked 0，矩阵 loaded |
| dsh-glassbox | 0.2.2（缺 name 的旧包） | **96** | clean | loadTimeMs 27，effects 2，`lifecycle/missing-name-export` 仅 warn |
| dsh-glassbox | 0.2.3 | 96–97 | clean | 同上，warn 不再出现 |

结论：

- `perf/load-time-budget` 不再按宿主启动时间扣分（1689 → 24–28ms）。
- `auto/scenario` 不再用空 payload 发 `session/event`，不再崩。
- 缺 `name` 导出只报 warn，不再判 broken——dshq 2.0.6 改用加载器包名识别插件。
- 剩下的 warn 只有本机沙箱后端缺失（与插件无关）与 `security/env-access`（3 个变量，均与凭据无关）。
