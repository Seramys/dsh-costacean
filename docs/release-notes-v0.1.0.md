# dsh-costacean v0.1.0

第一个正式版本。DSH 里每个 step 都在烧 token，但「这个月花了多少、花在哪、缓存省了多少、离预算还有多远」通常只能事后在账单里猜。这一版把这些问题收进一个面板，并挂在三个地方：侧边栏全页面板、输入框上方的像素鲸鱼、设置里的成本一节。

全部计算在本地完成——**零网络请求**，内置模型目录是随包快照，不联网拉价格。

```bash
dsh plugin --profile desktop add dsh-costacean
```

装完重启 DSH，侧边栏栏位里会出现鲸鱼图标。

---

## 这一版有什么

### 六视图面板

| 页面 | 回答的问题 |
| --- | --- |
| **概览** | 这个月花了多少？预算环、趋势、六种切分排行 |
| **分析** | 钱花在哪些日子和模型上？区间、每日热力、峰谷拆分、缓存账本、子代理占比 |
| **会话** | 哪个会话最贵？逐 step 明细：模型、来源、四个 token 桶、工具归因、长上下文档位 |
| **工具** | 哪个工具最烧 token？份额排行、每日趋势、逐次调用账本 |
| **预算** | 我离上限还有多远？四作用域 × 日/月、进度条、剩余额度 |
| **价格·口径** | 这条价格是怎么算出来的？生效规则、缺价模型与建议、显示汇率、数据口径 |

六种切分：**工作区 / 预设 / 模型 / 工具 / 来源 / 会话**。任意一行都能钻取。

### 三层计价

1. **规则** —— 随包 4 条 DeepSeek 规则（含峰谷窗口），加上你配置的规则。你配的永远赢。
2. **内置目录** —— models.dev 离线快照，**2224 个模型 id**，带长上下文档位与别名表。按模型名匹配而不是 provider，因为 DSH 的路由 id 与 models.dev 的 provider id 从不重合。
3. **未定价** —— 都不命中的路由照样计入 token，金额记 0；面板点名缺价的模型，并可一键按目录建议补一条规则。

### 峰谷与缓存，按真实方向记账

- 规则用 `offPeak.kind` 声明窗口是**加价**（`peak`）还是**折扣**（`discount`）。内置 DeepSeek 规则是高峰加价 2×（UTC 01:00–04:00、06:00–10:00，周一至周五），分析页就按「高峰加价时段 / 其余时段」展示，**不会**把 2× 的高峰价说成「低谷折扣」。
- 缓存命中价与未命中价分开记；分析页给出「相比全价省了多少」。
- 长上下文达到档位阈值时，整次调用按该档费率计，并在会话明细里标出档位。

### 预算

四种作用域（`global` / `workspace` / `preset` / `session`）× 两种周期（日 / 月）：

- 优先级 `session > workspace > preset > global`，同作用域取最紧的额度；同额度时由**日规则**胜出，不依赖数组顺序。
- **80% 琥珀、100% 红**，边界用整数交叉相乘判定，临界点不抖动。
- 面板、预算页、鲸鱼调用**同一个评估函数**，三处不会给出三种答案。

### 设置与持久化

- 价格表、预算规则：宿主侧**原子写**状态文件，重启不丢；坏文件只打警告并回退内置表，不会让宿主启动失败。
- 显示汇率、默认维度、鲸鱼开关与动画、语言、主题：`localStorage`，刷新不丢。
- 状态文件位置：`$DSH_COSTACEAN_STATE` → `$DSH_HOME/dsh-costacean.json` → `~/.dsh/dsh-costacean.json`，也可用 profile 的 `stateFile` 指定或关闭。
- 中英双语，默认跟随浏览器语言。

### 像素鲸鱼

输入框上方一只 128×96 的像素鲸，40+ 个动作，随预算变色；尊重 `prefers-reduced-motion`，动画强度可调（完整 / 轻微 / 关闭）。它评的是与面板同一份预算结论，用所在会话的 cwd 与 id 作为 focus，所以 workspace / session 规则同样生效。

---

## 兼容性

- DSH `>=0.2.2-rc.3 <0.3.0`
- Node `>=20`（宿主侧）
- React 18（peer 依赖，走宿主模块表，不打进包里）
- 没有原生侧边栏面板的主机会退化为**底部按钮 + 浮层面板**，鲸鱼与设置一节仍然存在

客户端产物除 React 外不从宿主模块表 import 任何东西：`@deepseek-ai/*` 的 API 通过注入的 `slots` 服务结构化消费。

---

## 隐私与安全

- **零网络请求**：面板只读本机路由，目录是随包快照。
- **不上传任何数据**：用量、价格、预算都在本机。
- **写操作只限回环**：LAN 客户端伪造 `Host` 也写不进规则；写体上限 64 KiB，每次写入前后各一条审计日志。
- **畸形 URL 编码返回 404**，不会让请求悬挂。
- **无第三方运行时依赖**。

---

## HTTP 接口

读路由走 Host/Origin 校验，写路由额外要求回环：

```text
GET  /dsh-costacean/api/summary?period=day|month|all
GET  /dsh-costacean/api/analysis?from=&to=
GET  /dsh-costacean/api/sessions            GET /dsh-costacean/api/sessions/:id
GET  /dsh-costacean/api/tools               GET /dsh-costacean/api/tools/:name
GET  /dsh-costacean/api/meta
GET  /dsh-costacean/api/prices              PUT /dsh-costacean/api/prices
GET  /dsh-costacean/api/budgets             PUT /dsh-costacean/api/budgets
```

---

## 安装方式

**npm / 插件市场**

```bash
dsh plugin --profile desktop add dsh-costacean
```

**从 tarball**

```bash
npm install --legacy-peer-deps
npm run build && npm run build:types
npm pack
dsh plugin --profile desktop add ./dsh-costacean-0.1.0.tgz
```

**一次做完并校验**

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install.ps1
```

---

## 验证

- `npm test` —— 22 个测试文件 / **308 个测试**通过
- `npm run typecheck` —— 干净
- `npm run build` —— `lib/index.js`（宿主）+ `lib/client.js`（浏览器，包在 `window.__ModuleLoader__.load` 里）
- `node scripts/release.mjs` —— 元数据、tag、tarball 内容与 bundle 包装全部校验通过

---

## 已知限制

- **不建模中国法定节假日**：落在高峰窗口内的节假日按高峰价计。
- 早于最早一条带日期规则的用量用该规则计价，并标记为估算。
- 分析区间最长 400 天，超出时取最近 400 天（KPI 与图表使用同一窗口）。
- 会话内记录上限默认 20,000 条，超出按整轮淘汰（面板会标「部分」）。
- 鲸鱼的「本次会话」依赖宿主提供的会话列表；拿不到时显示「需要会话上下文」而不是编一个数。

---

## 后续

- 鲸鱼气泡接入更多宿主来源的会话花费
- 时间线接口瘦身（热力图与鲸鱼只要 `byDay`）
- 节假日日历、跨会话总量上限、报表导出

---

**完整文档**：[README](https://github.com/Seramys/dsh-costacean#readme) · [English](https://github.com/Seramys/dsh-costacean/blob/main/README.en.md) · [计价口径](https://github.com/Seramys/dsh-costacean/blob/main/src/prices/README.md)
