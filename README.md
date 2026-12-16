<div align="center">

<img src="assets/readme/hero.png" alt="dsh-costacean — DSH 的成本表：看得见每一分花在哪" width="100%" />

# dsh-costacean

**DSH 的成本表** · 按模型计价 · 六种切分 · 缓存与峰谷单独算账 · 预算临界变色

[![CI](https://github.com/Seramys/dsh-costacean/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Seramys/dsh-costacean/actions/workflows/ci.yml) [![Release](https://github.com/Seramys/dsh-costacean/actions/workflows/release.yml/badge.svg)](https://github.com/Seramys/dsh-costacean/actions/workflows/release.yml) [![npm](https://img.shields.io/npm/v/dsh-costacean?color=2557D6&label=npm)](https://www.npmjs.com/package/dsh-costacean) [![License: MIT](https://img.shields.io/badge/License-MIT-2557D6?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-2F6F4F?style=flat-square)](package.json) [![DSH](https://img.shields.io/badge/DSH-%E2%89%A50.2.0--rc.1-4F46E5?style=flat-square)](#兼容性) [![Local only](https://img.shields.io/badge/network-zero-B0740F?style=flat-square)](#隐私与安全)

> 「模型按 token 收钱，插件得告诉你 token 变成了多少钱。」

**把 DSH 的会话用量变成可解释的钱。** 按模型定价，按工作区 / 预设 / 模型 / 工具 / 来源 / 会话切开，缓存命中与峰谷窗口单独记账，预算到 80% 变琥珀、100% 变红。全部在本地算，一次网络请求都不发。

首页还藏着一片**鱼塘**：长按拖动摆鲸鱼，`+` 号养多只，Ctrl+C / Ctrl+V 拼出徽章墙，每只独立换皮肤。

[看效果](#看效果) · [三步上手](#quickstart) · [六个视图](#views) · [计价口径](#pricing) · [预算](#budget) · [设置与持久化](#settings) · [HTTP 接口](#api) · [开发与测试](#dev) · [English](README.en.md)

</div>

---

## 为什么需要它

DSH 里每个 step 都在烧 token，但你通常只能事后在账单里看到总数。三个问题一直没答案：

- **这个月到底花了多少，花在哪个工作区？**
- **缓存到底帮我省了多少，峰谷差价我踩到没有？**
- **哪个工具最烧钱？换个模型能省多少？**

dsh-costacean 把这些问题收进一个面板，并把它挂在两个地方：侧边栏的全页面板、输入框上方的像素鲸鱼。面板自己的 **设置** 页管理外观、语言和数据；宿主 Settings 对话框不再多出一个成本一节。鲸鱼随预算变色——不用打开面板就知道「钱快花完了」。

> **定位边界**：它作用于**草稿与账本层**（本地会话事件），不是网关。它不拦截、不修改发往模型的请求，也不承诺出网侧的价格保护。需要出网侧拦截时，它和网关型插件**可以同时安装**，层次不同、互不冲突。

---

## 是什么 / 不是什么

| 是 | 不是 |
| --- | --- |
| 本机会话用量的计价账本 | 云端账单对账工具 |
| 六种切分的花费面板 | 又一个通用 APM |
| 本地确定性的峰谷与缓存计算 | 网关侧拦截或改写请求 |
| 可离线工作的 DSH bundle | 需要联网拉价格的 SaaS |

---

## 看效果

<table>
  <tr>
    <td width="50%"><img src="assets/readme/panel-overview.png" alt="概览：本月总花费、预算环、趋势、六种切分排行" /></td>
    <td width="50%"><img src="assets/readme/panel-analysis.png" alt="分析：区间、每日热力、高峰低谷拆分、缓存账本" /></td>
  </tr>
  <tr>
    <td align="center"><sub>概览 —— 本月总额、预算环、趋势与排行，一行点进去就能钻取</sub></td>
    <td align="center"><sub>分析 —— 自定义区间、每日热力、峰谷拆分、缓存省下的钱</sub></td>
  </tr>
  <tr>
    <td><img src="assets/readme/panel-sessions.png" alt="会话：按花费排序，点开看逐 step 明细" /></td>
    <td><img src="assets/readme/panel-prices.png" alt="价格·口径：生效规则、内置目录、未定价模型一键补价" /></td>
  </tr>
  <tr>
    <td align="center"><sub>会话 —— 谁最贵；逐 step 的模型、来源、四个 token 桶与工具归因</sub></td>
    <td align="center"><sub>价格·口径 —— 生效中的规则、缺价模型与建议、显示汇率</sub></td>
  </tr>
</table>

<img src="assets/readme/six-views.png" alt="六个视图，回答六个问题：概览/分析/会话/工具/预算/价格口径" width="100%" />

> 截图来自仓库内的本地预览 harness（`.preview/harness`，用固定 fixture 数据），不是线上数据。

---

<a id="quickstart"></a>

## 三步上手

### 1. 安装

在 DSH 桌面版里点 **插件 → 添加插件**，输入包名：

```text
dsh-costacean
```

或者用命令行：

```bash
dsh plugin --profile desktop add dsh-costacean
```

> 包内自带 `dsh.bundle` 清单，装完会自动挂到 profile 的 `dsh.profile.bundles` 里，不需要手改 `cordis.patch.yml`。

**从 tarball 安装**（本地开发或离线环境）：

```bash
npm install --legacy-peer-deps
npm run build && npm run build:types
npm pack
dsh plugin --profile desktop add ./dsh-costacean-0.1.2.tgz
```

或者一次跑完并校验结果：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install.ps1
# 换 profile / 用全局 CLI：
powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Profile web -Dsh dsh
```

### 2. 重启 DSH

插件在 profile 启动时挂载。重启 DSH（或 `dsh web`）之后，侧边栏栏位里会出现鲸鱼图标。

### 3. 打开面板

点侧边栏的鲸鱼图标，或者输入框上方那只小鲸鱼。你会看到：

- 本月总花费、预算环与趋势
- 六种切分的工作区 / 预设 / 模型 / 工具 / 来源 / 会话排行
- 点工具行钻取到工具明细，点会话行钻取到会话明细

> 装完没看到入口？先确认 profile 的 `dsh.profile.bundles` 里有 `dsh-costacean`，再看 [故障排查](#faq)。

卸载：

```bash
dsh plugin --profile desktop remove dsh-costacean
```

---

<a id="views"></a>

## 六个视图，回答六个问题

| 页面 | 回答的问题 | 内容 |
| --- | --- | --- |
| **概览** | 这个月花了多少？ | 本月总额、预算环、趋势线、六种切分排行、异常提示（未定价、时区回退、估算） |
| **分析** | 钱花在哪些日子和模型上？ | 今日/本周/本月/自定义区间、每日热力、高峰/低谷拆分、缓存账本、子代理占比、模型与工作区排名 |
| **会话** | 哪个会话最贵？ | 按花费/时间/步骤排序；逐 step 明细：模型、来源、四个 token 桶、工具归因、长上下文档位 |
| **工具** | 哪个工具最烧 token？ | 工具份额排行、每日趋势、逐次调用账本（contributed input、返回字符数） |
| **预算** | 我离上限还有多远？ | 四种作用域 × 日/月周期、进度条、剩余额度、一键新建与两步删除 |
| **价格·口径** | 这条价格是怎么算出来的？ | 生效中的规则、内置目录、缺价模型与一键补价、显示汇率（估算）、数据口径说明 |

### 钻取路径

概览 → 会话 / 工具 → 会话明细 / 工具明细，每一层都保留上一层的筛选条件。会话明细里点工具 chip 会跳到工具明细，工具明细里点会话 id 会跳回会话明细。

---

<a id="pricing"></a>

## 计价口径

<img src="assets/readme/pricing-layers.png" alt="三层计价：规则 → models.dev 目录 → 未定价" width="100%" />

### 三层，先命中先用

1. **规则** —— 随包 4 条 DeepSeek 规则（`src/prices/deepseek.json`），加上你在设置里配置的规则。规则永远赢。
2. **内置目录** —— `src/prices/catalog.json`，一个 models.dev 的离线快照，覆盖 2224 个模型 id，带长上下文档位与别名表。按**模型名**匹配而不是 provider：DSH 的路由 id（`deepseek-official`、`magpie`、`group/...`）和 models.dev 的 provider id 从不重合。
3. **未定价** —— 都不命中的路由照样计入 token 与用量，金额记 0；面板会点名缺价的模型，并可按目录建议一键补一条规则。

### 计价规则（钉死的行为）

- 货币：**USD / 每 1,000,000 token**，金额用整数分累加，不产生亚分漂移。
- `input` 是 **cache-miss** 价；`cacheRead` 是 **cache-hit** 价；`cacheWrite` 为 0（DeepSeek 不报缓存写入）。
- **峰谷窗口**：内置 DeepSeek 规则以低谷价为基准，在高峰窗口（01:00–04:00、06:00–10:00 UTC，周一至周五）乘 2。规则用 `offPeak.kind` 标明窗口是**加价**还是**折扣**，分析页按实际方向分桶与写文案——不会把 2× 高峰价说成「低谷折扣」。
- **长上下文档位**：一旦 prompt 侧（input + cacheRead + cacheWrite）达到某档阈值，整次调用按该档费率计，并在会话明细里标出档位。
- **历史估算**：早于最早一条带日期规则的用量，用该规则计价并标记为估算（`estimated`），在会话明细的金额上带 `*` 与悬浮说明。
- **工具份额**：工具份额是它为**下一次调用**多带进去的输入 token，按结果长度分摊、余数补齐，**不重复计入总额**。

### 改价格表

两条路，都不需要重新构建：

1. **在界面里改**：打开 **价格·口径** 页，新增模型或按建议补一条规则；自定义规则旁有删除按钮。宿主会**原子地**替换在线规则集。
2. **在 profile 配置里改**：给 `~/.dsh/profiles/<profile>/cordis.patch.yml` 里 `dsh-costacean` 那行加一个 `prices` 数组，追加在内置表之后。

一条规则长这样：

```jsonc
{
  "provider": "*",              // "*" 是 provider 通配
  "model": "deepseek-v4-flash",
  "currency": "USD",
  "perMillion": { "input": 0.15, "output": 0.6, "cacheRead": 0.003, "cacheWrite": 0 },
  "effectiveFrom": "2026-12-08",
  "offPeak": {
    "kind": "peak",             // peak = 加价窗口；discount = 折扣窗口
    "timezone": "UTC",
    "windows": ["01:00-04:00", "06:00-10:00"],
    "weekdays": [1, 2, 3, 4, 5],
    "multipliers": { "input": 2, "output": 2, "cacheRead": 2 }
  }
}
```

> 来源与快照日期见 [`src/prices/README.md`](src/prices/README.md)；重新生成目录用 `node scripts/build-catalog.mjs`（目录已提交，构建离线）。

---

<a id="budget"></a>

## 预算

四种作用域，两种周期：

| 作用域 | 匹配什么 | 典型用法 |
| --- | --- | --- |
| `global` | 全部花费 | 「这个月总花费不超过 ¥300」 |
| `workspace` | 某个工作区的 cwd（**逐字符匹配**） | 「这个仓库单独限 ¥50/天」 |
| `preset` | Agent 预设名 | 「research 预设限 ¥20/天」 |
| `session` | 单个会话 id | 「长任务会话限 ¥10」 |

- 优先级 `session > workspace > preset > global`；同作用域取**最小额度**（最紧的那条）；同作用域同额度时由**日规则**胜出（日窗口本来就比月窗口紧），不依赖规则在数组里的顺序。
- **80% 琥珀、100% 红**，边界用整数交叉相乘判定，不会因为浮点误差在临界点上抖动。
- 面板、预算页、鲸鱼**共用同一个评估函数**，三处不会给出三种答案。鲸鱼用它所在会话的 cwd 与 id 作为 focus，所以 workspace / session 规则同样生效。
- 预算和价格表一样**落盘**（见下一节），重启不丢。

---

<a id="settings"></a>

## 设置与持久化

**面板 → 设置** 是唯一的设置入口（宿主 Settings 对话框里没有成本一节）：

- **外观**：主题（浅色 / 深色）。
- **偏好**：鲸鱼开关、动画强度（完整 / 轻微 / 关闭）、面板默认维度。
- **语言**：中文 / English（默认跟随浏览器语言），切换后整页立即重绘。
- **显示汇率**：1 USD 兑多少 CNY，仅用于括号里的估算。
- **清除记录**：两步确认，并报告清掉了多少条；清除后重启不会复活。

价格规则在 **价格·口径** 页管理，预算规则在 **预算** 页管理——它们紧挨着各自影响的数字，不放在设置里。

### 什么会留下来

| 内容 | 存在哪 | 重启后 |
| --- | --- | --- |
| 价格表、预算规则 | 宿主侧状态文件（原子写） | 保留 |
| 显示汇率、默认维度、鲸鱼开关/动画、语言、主题 | 浏览器 `localStorage` | 保留 |
| 用量记录 | 宿主内存（从会话日志重建） | 从会话日志重新折叠 |

宿主侧状态文件位置，按优先级：

```text
$DSH_COSTACEAN_STATE          # 显式指定
$DSH_HOME/dsh-costacean.json  # DSH 自己的 home
~/.dsh/dsh-costacean.json     # 兜底
```

也可以在 profile 配置里用 `stateFile` 指定路径，或传 `false` 关掉持久化。写入是**原子**的（临时文件 + rename），坏文件不会让宿主启动失败——会打一条警告并回退到内置表。

### 显示汇率

账本、预算、价格表始终以 **USD** 记账，界面也以 USD 为主显示。CNY 只是旁边括号里的**参考估算**：

- 面板 → 设置里的汇率是 **1 USD 兑换多少 CNY**，默认 `7.1`；填 `7.1` 时 `$10.00` 旁边会显示 `（≈¥71.00）`。
- 留空 → 只显示 USD，不出现 CNY 估算。
- 填 0、负数或非数字会被拒绝并清空，绝不显示算错的数。
- 估算不是账单；真实费用以服务商账单为准。

---

<a id="api"></a>

## HTTP 接口

面板和鲸鱼都通过本机 HTTP 路由读数据。所有读路由走 Host/Origin 校验；所有写路由额外要求**回环地址**（LAN 客户端伪造 `Host: 127.0.0.1` 也写不进去）。写请求体上限 64 KiB，每次写入前后各打一条审计日志。

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `GET` | `/dsh-costacean/api/summary?period=day\|month\|all` | 今日 / 本月 / 全部留存的汇总 |
| `GET` | `/dsh-costacean/api/analysis?from=&to=` | 区间分析（最多 400 天，超出取最近 400 天） |
| `GET` | `/dsh-costacean/api/sessions` | 会话账本列表 |
| `GET` | `/dsh-costacean/api/sessions/:id` | 单个会话的逐 step 明细 |
| `GET` | `/dsh-costacean/api/tools` | 工具归因排行 |
| `GET` | `/dsh-costacean/api/tools/:name` | 单个工具的每日趋势与调用账本 |
| `GET` | `/dsh-costacean/api/meta` | 时区、上限、记录数、未定价路由 |
| `GET` | `/dsh-costacean/api/prices` | 当前生效的价格规则 |
| `PUT` | `/dsh-costacean/api/prices` | 替换价格规则（原子） |
| `GET` | `/dsh-costacean/api/budgets` | 当前生效的预算规则 |
| `PUT` | `/dsh-costacean/api/budgets` | 替换预算规则（原子） |
| `POST` | `/dsh-costacean/api/records/clear` | 隐藏当前时间之前的所有留存记录 |

畸形 URL 编码返回 404，不会让请求悬挂。

---

## 兼容性

- **DSH** `>=0.2.0-rc.1`（`engines.dsh`），**没有上限**：0.2.0-rc.1 及以后的正式版与预发布版都能装，包含 0.3.x 与后续版本。最低支持版本是 `0.2.0-rc.1`。
- **Node** `>=20`（宿主侧）。
- **React** 18（peer 依赖，走宿主模块表，不打进包里）。
- 原生侧边栏面板的主机（0.2.x 起）：侧边栏栏位图标 + 全页面板。
- 没有原生面板的主机：退化为**侧边栏底部按钮 + 浮层面板**，鲸鱼与面板内的设置页仍然存在。

客户端产物除了 React 之外不从宿主模块表 import 任何东西：`@deepseek-ai/*` 的 API 是通过注入的 `slots` 服务**结构化**消费的，运行时没有宿主 UI 包的 import。

---

<a id="privacy"></a>

## 隐私与安全

- **零网络请求**：面板只读本机路由；内置目录是随包快照，不联网拉价格。
- **不上传任何数据**：用量、价格、预算都在本机内存与本地文件里。
- **写操作只限回环**：LAN 客户端即使伪造 `Host` 也写不进规则。
- **状态文件原子写**：写坏的风险被限制在临时文件里，不会留半个规则集。
- **无第三方运行时依赖**：包内只有自己的代码 + React（peer）。

---

<a id="dev"></a>

## 开发与测试

```bash
npm install --legacy-peer-deps
npm run build          # tsdown → lib/index.js + lib/client.js
npm run build:types    # tsc → lib/types
npm test               # vitest：22 个文件 / 308 个测试
npm run typecheck      # tsc --noEmit
```

### 本地预览面板（不需要 DSH）

```bash
npx vite .preview/harness --port 4188
```

用固定 fixture 数据挂载真实的 `CostPanel`，改样式时看效果用。

### 重新生成 README 截图

```bash
npx vite .preview/harness --port 4188      # 另一个终端
node scripts/capture-readme.mjs            # 需要 Chrome
```

### 仓库结构

```text
dsh-costacean/
├── src/
│   ├── index.ts              宿主入口：折叠会话事件、计价、挂路由、持久化
│   ├── ledger.ts             会话事件 → 每次 step 的用量
│   ├── attributor.ts         把工具产生的输入增量归到工具
│   ├── pricebook.ts          规则匹配、日期、峰谷窗口、长上下文档位
│   ├── catalog.ts            models.dev 离线目录与相似度建议
│   ├── rollup.ts             计价汇总与六种切分
│   ├── insights.ts           区间分析 / 会话 / 工具账本
│   ├── budget.ts             预算评估（唯一一份）
│   ├── routes.ts             本机 HTTP 路由与回环校验
│   ├── state.ts              价格与预算的原子持久化
│   ├── prices/               内置规则、目录快照与口径说明
│   └── client/               浏览器侧：面板、鲸鱼、设置、主题
├── tests/                    22 个测试文件 / 308 个测试
├── assets/readme/            README 视觉源文件与截图
├── scripts/                  构建、打包、截图与安装脚本
└── .github/workflows/        CI 与发版
```

---

## 路线图

- **v0.1.x** —— 六视图面板、三层计价、峰谷与缓存账本、四作用域预算、价格与预算落盘、鲸鱼宠物卡、**首页鱼塘（拖放 / 多只 / 快捷键复制）**、清除记录、中英双语。
- **v0.2** —— 鲸鱼气泡里的会话花费接入更多宿主来源；时间线接口瘦身；目录建议缓存。
- **后续** —— 节假日日历（目前不建模）、跨会话总量上限、导出报表。

---

<a id="faq"></a>

## 故障排查

<details>
<summary><b>装完看不到侧边栏图标？</b></summary>

先确认 `~/.dsh/profiles/<profile>/package.json` 的 `dsh.profile.bundles` 里有 `dsh-costacean`，然后**重启** DSH。本插件要求 DSH `>=0.2.0-rc.1`；更早的宿主不受支持。

</details>

<details>
<summary><b>面板里金额是 0 或偏小？</b></summary>

大概率是模型没命中价格。打开 **价格·口径** 页，看「缺少价格的模型」列表，点建议的 chip 就能按目录费率补一条规则；也可以在 **价格·口径** 页新增。

</details>

<details>
<summary><b>重启后价格表 / 预算没了？</b></summary>

检查状态文件是否可写：`$DSH_COSTACEAN_STATE`、`$DSH_HOME/dsh-costacean.json` 或 `~/.dsh/dsh-costacean.json`。宿主日志里会有一条 `dsh-costacean: ignoring saved state` 或 `could not save state` 的警告，说明路径不可写或文件损坏。

</details>

<details>
<summary><b>为什么高峰时段的花费没有翻倍？</b></summary>

内置 DeepSeek 规则的高峰窗口是 UTC 01:00–04:00 与 06:00–10:00 的**工作日**。中国法定节假日不建模：落在窗口里的节假日按高峰价计。另外，只有命中了带 `offPeak` 窗口的规则才会加价。

</details>

<details>
<summary><b>它和网关型成本插件冲突吗？</b></summary>

不冲突。本插件作用于草稿与本地账本，不拦截请求；网关插件作用于请求层。同时安装时，网关看到的是它自己那一层的流量，两边各算各的。

</details>

---

## 贡献

欢迎三类贡献：

1. **价格规则**：新增模型或改价时，附上官方价格页链接与抓取日期，更新 `src/prices/README.md`。
2. **目录快照**：`node scripts/build-catalog.mjs` 重新生成 `src/prices/catalog.json`，提交时说明快照日期。
3. **面板与文档**：视觉、交互、翻译、README 截图。

提交前请跑：

```bash
npm run build && npm run build:types
npm run typecheck
npm test
```

---

## License

MIT —— 随便用，随便改，随便造。见 [LICENSE](LICENSE)。第三方来源见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

---

<div align="center">

**模型按 token 收钱。<br />dsh-costacean 让每一分都说得清。**

<sub>MIT License © dsh-costacean contributors</sub>

</div>

---

## English

**dsh-costacean** is the cost meter for DeepSeek Harness (DSH): per-model pricing across six cuts, cache and peak/off-peak ledgers, and soft budgets that colour the panel amber at 80% and red at 100% — all computed locally, with zero network requests. Read the full [English README](README.en.md).
