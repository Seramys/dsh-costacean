# dsh-costacean v0.1.5

把 DSH 版本下限降到 `0.2.0-rc.1`，并保持无上限。0.1.4 的下限是 `0.2.2-rc.3`，
这次只是把地板往下挪到「实测能加载的最老宿主」。

## 变更

- `engines.dsh`：`>=0.2.2-rc.3 || >=0.3.0-0` → **`>=0.2.0-rc.1`**
  - **没有上限**：0.2.0-rc.1 及以后的正式版与预发布版都能装，包含 0.3.x 与后续版本。
  - **下限 `0.2.0-rc.1`**：实测能加载的最老 DSH。

## 关于版本范围是怎么生效的

- **npm / pnpm 不拦**：`engines` 对它们只是建议字段，越界只会有告警，安装照常完成。
- **真正的门禁是 DSH 自己**：`dsh-app-boot` 用
  `semver.satisfies(runtime, range, { includePrerelease: true })` 判断，预发布版
  一并纳入比较。所以 `>=0.2.0-rc.1` 在宿主侧放行此后的一切预发布与正式版。

0.1.4 里写两段式 `... || >=0.3.0-0`，是因为当时误以为 npm 会在安装时拦预发布；
实测 npm 与 pnpm 都不会，两段式没有必要，这次一并简化。

## 实测

dshq `doctor --real`，三个版本矩阵：

| DSH 版本 | 加载 | 兼容判定 |
| --- | --- | --- |
| 0.2.0-rc.2 | ✓ loaded | incompatible: false |
| 0.2.2-rc.5 | ✓ loaded | incompatible: false |
| 0.3.0-rc.2 | ✓ loaded | incompatible: false |

## 升级

```bash
dsh plugin --profile <profile> add dsh-costacean@0.1.5
```

装完重启 DSH。价格表、预算规则与宠物数据不受影响。
