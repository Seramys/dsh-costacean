# dsh-costacean v0.1.4

解除 DSH 版本上限。旧范围 `>=0.2.2-rc.3 <0.3.0` 把 DSH 0.3.x 全部拒之门外，
升级到当前版本的用户根本装不上这个插件。

## 变更

- `engines.dsh`：`>=0.2.2-rc.3 <0.3.0` → **`>=0.2.2-rc.3 || >=0.3.0-0`**
  - **没有上限**：0.2.2-rc.3 及以后的正式版与预发布版都能装，包含 0.3.x 与后续版本。
  - **下限仍是 0.2.2-rc.3**：这是本版本实测过的最老宿主。
  - 第二段 `>=0.3.0-0` 是必要的：npm/pnpm 默认不把预发布版纳入 `>=` 比较，
    只写 `>=0.2.2-rc.3` 时 `0.3.0-rc.*` 会被判不满足。DSH 自己用
    `includePrerelease` 判定，两段式让安装器与宿主口径一致。

## 升级

```bash
dsh plugin --profile <profile> add dsh-costacean@0.1.4
```

装完重启 DSH。已在 0.2.2-rc.3 及以上任一版本上使用过的配置、价格表、预算规则
与宠物数据都不受影响。

## 验证

- dshq `doctor --real`，DSH **0.3.0-rc.2**：loaded、**97 / clean**、
  `incompatible: false`、无兼容性 finding
- `npm test`：27 个文件 / 347 个测试通过
- `npm run typecheck`、`npm run build`：干净

## 已知边界

- 沙箱后端缺失（本机无 Docker / WSL2）与 `security/env-access`（3 个变量，
  均与凭据无关）是环境与信息级提示，不是缺陷。
