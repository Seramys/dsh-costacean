# 宠物鱼塘实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 首页铺一片可拖放的鱼塘，支持多只像素鲸鱼（无上限）、面板内添加与单只换肤、群体/单只动作。

**Architecture:** 从 `WhaleDock` 抽出 `WhalePet` 纯渲染组件；新增 `PondLayer` 挂在 `HeroFrame` 里只在首页渲染；宠物列表与动作范围存进现有 `dsh-costacean.whale` 偏好；`PetCard` 的预览区改为多预览 + 添加 + 选中。

**Tech Stack:** TypeScript, React 18, Vitest + jsdom, CSS modules.

**Spec:** `docs/superpowers/specs/2026-12-14-whale-pond-design.md`

## Global Constraints

- 宠物数量无上限；渲染层只让前 24 只参与自动轮播。
- 位置按鱼塘矩形比例存储（0–1），读取时夹紧到 `[0.02, 0.98]`。
- 进对话页后鱼塘与输入框上方的宠物都不渲染。
- 预算 `warn`/`over` 覆盖皮肤色。
- 不改账本、预算、计价与面板六个数据页。
- 每个任务结束跑 `npm run typecheck` 与相关测试。

## Review Focus

- 旧偏好（没有 `pets` 字段）必须迁移成一只宠物，且保留原来的皮肤。
- 坏 localStorage（`pets` 不是数组、单个字段非法）不能让页面崩。
- 拖动不能误触发「播放动作」或「打开面板」。
- 删除最后一只时必须保留一只。
- 24 只以上不能让自动轮播把所有宠物都点亮。

---

### Task 1: 宠物数据模型与迁移

**Files:**
- Modify: `src/client/whale/settings.ts`
- Test: `tests/whale-settings.spec.ts` (create)

**Interfaces:**
- Produces:
  - `export interface PondPet { id: string; skin: WhaleSkin; x: number; y: number }`
  - `export const DEFAULT_PET_ID = 'pet-default'`
  - `WhalePrefs.pets: PondPet[]`、`WhalePrefs.actionScope: 'all' | 'selected'`
  - `addPet(): PondPet`、`removePet(id: string): void`、`selectPetSkin(id: string, skin: WhaleSkin): void`、`movePet(id: string, x: number, y: number): void`、`setActionScope(scope)`
  - `subscribeWhalePrefs` 在每次变更后通知

- [ ] **Step 1: 写失败测试**

```ts
it('migrates an old preference without pets into one default pet', () => {
  localStorage.setItem('dsh-costacean.whale', JSON.stringify({ enabled: true, motion: 'full', skin: 'coral', auto: true }))
  // 重新加载模块（vi.resetModules + dynamic import）
  const { whalePrefs } = await import('../src/client/whale/settings.ts')
  expect(whalePrefs.pets).toHaveLength(1)
  expect(whalePrefs.pets[0]!.skin).toBe('coral')
})
it('drops invalid pets but keeps the valid ones', ...)
it('never removes the last pet', ...)
it('clamps a moved position into 0.02–0.98', ...)
```

- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现迁移与增删改**

- `readPrefs` 读 `pets`：数组则逐项校验（id 字符串、skin 在白名单、x/y 有限数），非法项丢弃；结果为空则生成默认一只。
- 旧数据没有 `pets` 时用旧的 `skin` 生成 `DEFAULT_PET_ID` 那只。
- 所有写操作 `persist()` 后通知订阅者。

- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交**

```bash
git add src/client/whale/settings.ts tests/whale-settings.spec.ts
git commit -m "feat(whale): pond pet model with migration"
```

---

### Task 2: 抽出 `WhalePet` 渲染组件

**Files:**
- Create: `src/client/whale/WhalePet.tsx`
- Modify: `src/client/whale/WhaleDock.tsx`
- Modify: `src/client/whale/PetCard.tsx`
- Test: `tests/whale-pet.spec.tsx` (create)

**Interfaces:**
- Produces: `WhalePet({ state, skin, tick, actionMs, size, className })` 渲染 `<svg data-whale-pet>`。
- 内部复用现有的 `pathGroups` / `tintClass`。

- [ ] **Step 1: 写失败测试**：给定 `state='idle'` 渲染 1 条 path、`viewBox="0 0 128 96"`；给定 `state='party'` 时 `data-state="party"`。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**：把 `WhaleDock` 里的 `framePathGroups` 与 tint 类迁到 `WhalePet`，dock 与 PetCard 改为使用它。
- [ ] **Step 4: 跑测试确认通过**（含原有 whale-dock 测试）
- [ ] **Step 5: 提交**

---

### Task 3: 鱼塘浮层与拖动

**Files:**
- Create: `src/client/whale/PondLayer.tsx`
- Create: `src/client/whale/PondLayer.module.css`
- Modify: `src/client/hero/HeroFrame.tsx`
- Test: `tests/pond.spec.tsx` (create)

**Interfaces:**
- Produces: `PondLayer({ onOpenPanel })`。
- 根节点 `[data-dsh-costacean-pond]`，每只宠物 `[data-pond-pet="<id>"]`。

- [ ] **Step 1: 写失败测试**
  - 渲染 N 只（用偏好预置 3 只）。
  - `pointerdown` + 400ms + `pointermove` + `pointerup` 后，偏好里的 `x/y` 改变。
  - 快速 `pointerdown`/`pointerup`（< 300ms）不改变位置，触发一次动作。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**
  - 鱼塘矩形：`[data-composer-card]` 的 `top` 作为下边界，视口顶部为上边界。
  - 长按 300ms 进入拖动；位移 < 6px 视为点击。
  - 位置写回 `movePet(id, x, y)`。
  - `HeroFrame` 在 `hero` 为真时渲染 `<PondLayer>`。
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交**

---

### Task 4: 首页隐藏 dock 宠物

**Files:**
- Modify: `src/client/whale/WhaleDock.tsx`
- Test: `tests/whale-dock.spec.tsx` (extend)

- [ ] **Step 1: 写失败测试**：`body` 有 `data-dsh-costacean-hero` 时 dock 不渲染宠物，但仍渲染 `PetCard` 的挂载点（卡片可通过事件打开）。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**：dock 读 `document.body.hasAttribute('data-dsh-costacean-hero')`，用 `MutationObserver` 跟随变化。
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交**

---

### Task 5: 面板多预览、添加与删除

**Files:**
- Modify: `src/client/whale/PetCard.tsx`
- Modify: `src/client/whale/PetCard.module.css`
- Modify: `locale/zh.json`, `locale/en.json`
- Test: `tests/whale-dock.spec.tsx` (extend)

**Interfaces:**
- Produces: 预览区 `[data-pet-preview="<id>"]`、添加按钮 `[data-pet-add]`、删除按钮 `[data-pet-remove="<id>"]`。

- [ ] **Step 1: 写失败测试**：3 只宠物时预览区 3 个；点 `+` 变 4 个并选中新的；点选中项的 `×` 变 3 个；只剩 1 只时没有 `×`。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**：横向滚动预览条，选中环，`+` 与 `×`。
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交**

---

### Task 6: 单只换肤与动作范围

**Files:**
- Modify: `src/client/whale/PetCard.tsx`
- Modify: `src/client/whale/WhaleDock.tsx`
- Modify: `src/client/whale/PondLayer.tsx`
- Modify: `locale/zh.json`, `locale/en.json`
- Test: `tests/whale-dock.spec.tsx`, `tests/pond.spec.tsx` (extend)

- [ ] **Step 1: 写失败测试**
  - 选第二只后点「珊瑚」：只有第二只 `skin === 'coral'`。
  - `actionScope='all'` 时点动作，所有宠物 `data-state` 相同；`'selected'` 时只有选中的那只变。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**：`selectedPetId` 卡片内状态；动作广播给鱼塘与预览；范围切换按钮。
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交**

---

### Task 7: 构建与真机验证

**Files:**
- Modify: `docs/superpowers/smoke-v0.1.1.md`（追加鱼塘一节）

- [ ] **Step 1:** `npm run typecheck && npm test && npm run build && npm run build:types && npm pack`
- [ ] **Step 2:** 装进 `web2`，用 Playwright 在 1280×800 与 560×460 两个尺寸验证：拖三只、刷新保留、添加第四只、单只换肤、全部/单只动作、进对话后鱼塘消失。
- [ ] **Step 3:** 记录结果，提交。
