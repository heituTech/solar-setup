# 未来开发省 Token（积分）指南

> 目标：让后续每一次需求开发 / 修 bug 都**更少探索、更少重复、更少全量上下文**，把 token 花在真正的决策上而不是重新摸一遍代码。
>
> 核心思路：**把"探索成本"固化成文档和记忆**，让 AI（和人）每次开工先读地图、再读记忆、最后才读代码。

---

## 1. 开工前必做（省最多）

### 1.1 先读模块地图，定位再动手
改任何需求前，先读这两份文档定位，**不要一上来全仓库 Grep**：
- [module-map.md](./module-map.md) —— 哪个域负责什么、API 前缀、依赖谁、前端页面在哪。
- [database-module-map.md](./database-module-map.md) —— 要改的表归属哪个域、牵不牵动其他域。

**示例**：要改"订单模拟器的毛利率" → 查 module-map 找到 `order-simulator` 域，它依赖 `sales-pricing` / `promotions`；表是 `order_simulations` / `order_simulation_items`。直接进 `apps/backend/src/order-simulator/` 和 `apps/frontend/src/views/order-simulator/`，不用 Grep 全仓库。

### 1.2 读项目记忆（project_memory.md）
路径：`c:\Users\minca\.trae-cn\memory\projects\-d-workspace-github-solar-setup--p2-d4bb5f4ba0f6e28a5044\project_memory.md`

里面固化了：环境与凭据（UAT/生产 SSH）、发布流程、测试基线（`test:rules` 95/95、`test:commission` 42/42）、代码风格铁律（i18n 中文 key 回退、SQL 必须 utf8mb4、前端 390px 验证等）。**新会话只带记忆 + 本次摘要，不带历史全量对话**。

### 1.3 固定测试基线，只跑受影响子集
- 改了某域 → 先跑该域测试子集，再全量回归：
  - 销售规则相关 → `npm run test:rules`（基线 95/95）
  - 佣金相关 → `npm run test:commission`（基线 42/42）
  - 其他域 → 跑 `apps/backend/test/<域>/` 下对应文件
- 不要每次都全量跑所有测试。全量只在提交前跑一次确认没退化。

---

## 2. 代码探索省 Token 技巧

### 2.1 Grep 优先于 Read 全文件
- 找符号/字符串用 Grep（带 `-n` 和 `output_mode: content`），确认行号后再用 Read 的 `offset/limit` 只读那几十行。
- **不要 Read 整个大文件**（如 `project/routes.js` 1300+ 行、`pricing-core/index.js` 800+ 行），除非确实需要通读。
- Glob 必须同时传 `path`（绝对路径）和 `pattern`，否则返回空（踩过的坑）。

### 2.2 先看门面再看实现
- 每个域对外能力看 `service.js`（或 `index.js` 门面）的导出，先知道"有什么"，再钻具体函数。
- `project` 域的公共能力已收敛到 `src/project/index.js`，改 project 相关先看这个门面。

### 2.3 数据库操作走固定模板
查 UAT / 生产 MySQL 用固定命令，不用每次摸索容器名/密码：
```bash
# UAT
ssh -i ~/.ssh/solar_setup_ed25519 -o LogLevel=ERROR trae@120.24.206.32 \
  'sudo docker exec solar-erp-mysql-1 sh -c '\''mysql --default-character-set=utf8mb4 -uroot -p"$MYSQL_ROOT_PASSWORD" solar_erp -e "SHOW TABLES"'\'''
# 生产
ssh -i ~/.ssh/id_ed25519 ai-deploy@23.254.214.21 ...  # 目录 /opt/solar-erp
```
> 注意：远端 docker 需 `sudo`（trae 有 NOPASSWD）；含中文 SQL 必须 `--default-character-set=utf8mb4`。

### 2.4 前端改动走固定 CDP 验证模板
前端 UI 改动必须在 390px 宽度下验证：`document.documentElement.scrollWidth <= 390`、console 0 报错。用固定的 CDP 脚本模板（Chrome `--headless=new --remote-debugging-port=9344`，截图存 `.tmp_deploy/shotsNN/`），不要每次重写。

---

## 3. 把重复操作沉淀成 Skill（省最多的长期投资）

**同一类操作重复 3 次，就固化成 Skill**，以后调用只传参数，不传完整步骤。当前已沉淀的（都在 `.trae/skills/` 下）：
- `solar-erp-release` —— UAT / 生产发布与回滚清单（Docker Compose 部署）。
- `cdp-390-verify` —— 前端改动后一条命令验 390px 视口：自动签 admin token 注入、截图、断言 scrollWidth≤390 + console 0 报错。`node .trae/skills/cdp-390-verify/scripts/verify.mjs --routes /erp/,/erp/order-simulator`。
- `uat-mysql-query` —— 输入 SQL 查 UAT/生产 solar_erp，封装 SSH + sudo docker exec + utf8mb4，中文不乱码。`bash .trae/skills/uat-mysql-query/scripts/query.sh "SHOW TABLES;" [uat|prod]`。
  - （`cdp-390-verify` 已内置「免密签 admin token」，见 `scripts/sign-token.sh`，不再单独建 Skill。）

**仍建议新增的 Skill（按重复频率）**：
1. **后端单域测试 + 回归** —— 输入域名单，跑 `apps/backend/test/<域>/` 子集 + 全量基线（test:rules 95/95、test:commission 42/42）。

> 沉淀 Skill 时，把项目特定的路径、凭据、命令都写进去，调用时只传变化的参数。

---

## 4. 改动时的省 Token 习惯

### 4.1 小步、单域、可验证
- 一次只改一个域（或一条横切规则），提交粒度小。改跨域的事先在 module-map 查依赖，评估牵动面。
- 每改完一块就跑对应测试子集，**不要攒一大堆再一起测**（出问题难定位 = 反复读代码 = 费 token）。

### 4.2 临时产物用完即删
- 免密 token 脚本、临时 Chrome profile（`C:\Users\minca\AppData\Local\Temp\solar-*-*`）、临时 SQL 文件 —— 用完删，避免下次会话被无关文件干扰。
- 截图证据保留在 `.tmp_deploy/shots*`（发布验证用），但别提交进 git。

### 4.3 不要重新发明已有的约定
项目记忆里已记录的铁律，直接遵守，不要每次重新探索：
- i18n：中文是 key 回退，en/km 是扁平词典；含全角标点的 key 必须加引号。
- 前端：390px 验证、`document.documentElement.scrollWidth <= 390`。
- SQL：含中文必须 utf8mb4。
- 发布：UAT `MAIL_REDIRECT_TO=public@heitu.tech`，生产必须为空；用 ff-only merge，不 amend 已推送 commit。

### 4.4 用代码生成减少手写
- 新增迁移：编号 + 1，文件名 `<编号>_<动名词>.sql`，参照已有迁移格式。
- 新增 API：在对应域的 `routes.js` 加一行 + `service.js` 加函数，遵循现有 `app.auth` + `roles(...)` 中间件模式，复制粘贴改比从头写省。
- 新增页面：复制同域现有 View 的结构，改 i18n key 和 API 调用。

---

## 5. 收尾时为下次省 Token

### 5.1 每次完成都更新两份东西
1. **project_memory.md** —— 追加本次发布记录 / 新约定 / 踩过的坑（简短，几行）。这是下次会话的入口。
2. **docs/module-map.md 或 database-module-map.md** —— 如果本次新增了域、表、API，更新地图，保证地图不过期。**地图过期 = 下次又要重新探索 = 费 token**。

### 5.2 提交信息带域前缀
commit message 用 `<域>: <动作>` 格式（如 `docs: add module map`、`order-simulator: fix margin calc`、`project: add index facade`），方便 `git log` 快速定位某域的历史，不用逐个翻 commit。

### 5.3 测试基线变化要记录
如果 `test:rules` 从 95 变成 96（新增了测试），在 project_memory 里更新基线数字。下次回归才有参照。

---

## 6. 一张图：省 Token 工作流

```
新需求进来
   │
   ├─ 读 project_memory.md（环境/凭据/基线/铁律）────── 1 次，带上下文
   ├─ 读 docs/module-map.md 定位域 ──────────────────── 不用全仓 Grep
   ├─ 读 docs/database-module-map.md 看牵动面 ───────── 评估改动范围
   │
   ▼
动手改（单域小步）
   │
   ├─ Grep 定位 → Read 局部（不读全文件）
   ├─ 跑受影响测试子集（不跑全量）
   ├─ 前端改动 → CDP 390px 模板验证
   │
   ▼
提交 + UAT 验证
   │
   ├─ 调 Skill（solar-erp-release / CDP 验证 / MySQL 查询）── 只传参数
   │
   ▼
收尾
   ├─ 更新 project_memory.md（追加本次记录）
   ├─ 更新 module-map / database-map（如有新表/新域）
   └─ 删临时文件，保留截图证据
```

**一句话总结：把探索成本提前付一次（写文档/记忆/Skill），以后每次开发都只付一次"读地图"的小钱，不再付"重新摸一遍全仓库"的大钱。**
