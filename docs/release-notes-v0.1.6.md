# dsh-costacean v0.1.6

修复桌面应用里整个面板不可用的问题：每个页面都显示「宿主侧没有响应」，六个视图全部拿不到数据。

## 根因

DSH 0.3 把认证从 `Connection` 拆到了独立插件
`@deepseek-ai/dsh-host-authentication-token`，同时移除了 `requestRejection`、
`admitConnection` 等入口。桌面应用转发渲染器请求时走的是 Node 的 `fetch`，
`ctx.connection.admit(request)` 对这种请求**给不出判定**。

插件把「给不出判定」当成了拒绝，于是每一条路由都返回 403。面板照常渲染
（界面来自浏览器端 bundle），数据全被挡在门外。

## 修复

- **路由准入只保留插件自己的 fence**：Host 必须是 loopback 或配置里声明的
  可信授权、不能带 cross-site 标记、附带 Origin 时必须与 Host 一致，写操作
  额外要求回环对端。不再向宿主的 `connection.admit` 二次求证——请求能走到
  handler，本身就说明宿主已经认证过了。
- **读路由的 handler 包上错误边界**：数据形状异常时返回
  `500 {"error":"internal error"}` 并把原因写进宿主日志，而不是让宿主兜底成
  一个没有响应体的 400。
- **面板错误文案可操作**：400/404 不再显示裸状态码，改为说明「面板界面来自
  浏览器端，数据来自宿主端」以及重装/重启的步骤。

## 升级

```bash
dsh plugin --profile <profile> add dsh-costacean@0.1.6
```

装完重启宿主。价格表、预算规则与宠物数据不受影响。

## 验证

- `npm test`：27 个文件 / 350 个测试通过
- `npm run typecheck`、`npm run build`：干净
- 真机（DSH 0.3.0-rc.2 桌面端）：六个视图全部加载，本月 $0.07 / 653.8K tokens
  与宿主账本一致
- 兼容性下限仍为 `>=0.2.0-rc.1`，无上限
