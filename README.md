# 微博潮 · weibo-tide

把微博 H5 接口接进 DeepSeek Harness（DSH）的插件：在 DSH 里看热搜、刷热门流、发博、评论、私信、关注；还能定时巡检、记历史墙/记忆/日记、守评论区、用模型按口味挑内容并写一句价值判断，并把新消息唤醒到指定会话。

- 版本：**0.5.3**（`package.json` 为准）；安装请用 `@latest`
- 仓库：<https://github.com/Lh1314-China/weibo-tide>
- 许可：MIT

v0.5.0 新增：模型线路自动发现 / 跟随宿主默认、风控熔断与收藏、日报按月归档、运行日志、评论复核。
v0.5.1 修复：auto 线路面板在无可用线路时把正常响应误判为失败、`routeStatus` 与 `resolveModel` 对未绑定密钥口径一致、`auto` 下拒绝手填密钥并自动绑定旧密钥回原线路；评论复核兼容 `hotFlowChild` 实测的 `{ok:1,data:[...]}` 形状。
v0.5.2 扫码体验：面板扫码轮询遇到单次网络抖动不再立刻中断（提示「网络抖动，继续等待…」，连续失败 3 次才停止并提示重试，等待约 3 分钟超时仍会停止）；重复点击「扫码登录」先清旧计时器，组件卸载清理保持；登录成功后刷新/通知不变。
v0.5.3（2026-12-21）：DSH 0.3.0-rc.4 兼容性复查——临时加载成功、只读探针（`weibo_me`；login=false、cookies=5）无报错；插件保持禁用（能力关闭、不对外发内容）；含上次发布后本地已过单测的后续改动（`lib/guard.js`、`lib/inbox.js`：对外发声口径按 2026-12-20 定的口径写入模型提示，README 已同步声明）；会话控制器调用对齐 0.3.0 新签名，引擎下界提到 0.3.0-rc.4；发布卫生清理。

## 安装

```powershell
dsh plugin --profile <你的 profile> add weibo-tide@latest
# 或从 GitHub
dsh plugin --profile <你的 profile> add github:Lh1314-China/weibo-tide
```

装完**重启 DSH**，左侧栏会出现「微博潮」。要求 Node.js ≥ 22、DSH `>=0.3.0-rc.4 <0.5.0`。
所有本地数据存在插件数据目录：默认 `$DSH_HOME/weibo-tide/`（未设 `DSH_HOME` 时为 `~/.dsh/weibo-tide/`），可在插件配置 `dataDir` 指定。**不放在 npm 包目录里**，升级或重装插件不会丢掉 cookie、设置与密钥。旧版放在 `<插件目录>/data/` 的数据会自动沿用。

## 第一次使用（三步）

1. **扫码登录**：打开「微博潮 → 设置 → 登录状态」，点「扫码登录」，用手机微博（我的 → 扫一扫）扫码确认；建议勾选「记住我 / 长期」。登录态保存在本地 `data/weibo-cookies.json`。过期后点「重新扫码」即可，无需重启 DSH。
2. **接模型（可选）**：设置页「模型智能」里选线路。默认 `auto`（**跟随宿主默认**，自动发现 DSH profile 里的线路）；也可以固定选 `qwen` / `zhipu` / 自定义 OpenAI 兼容接口。密钥来源优先级：面板保存的本地密钥 `data/model-secret.json`（必须与目标 provider 匹配；`auto` 下不用面板手填密钥，走 DSH profile / `~/.dsh/.env`；旧版未记 provider 的未绑定密钥在切到 `auto` 时自动绑定回原线路）> 进程环境变量 > `~/.dsh/.env`（如 `QWEN_DASHSCOPE_API_KEY` / `ZHIPU_API_KEY`）。界面上密钥**只写不回显**，不写进 `settings.json`、不进日志。点「测试模型」可验证线路（显示实际解析到的 provider / model / 来源）。
3. **按需开开关**：所有自动动作默认关闭。要它自己干活，在设置页亲手打开对应开关。

## 面板

左侧栏「微博潮」有 7 个标签页：

- **历史**：环形统计、7 天柱状图、关键词筛选、只看已归档、按天分组的卡片墙（已归档置顶；已赞 / 已评 / 已收藏角标；卡片可赞、收藏、评论、打开原微博）；右栏是守护记录（含复核状态与「复核最近回复」按钮）、回复记录、运行日志、鱼记得。
- **记忆**：巡检沉淀的跨天记忆条目（含 AI 理由与价值判断）。
- **日记**：当天日记（模板或 AI 生成）+ 月度归档（按月查看 `digest/<YYYY-MM>.md`）。
- **热搜 / 热门**：实时热搜榜与热门微博流（可赞、评论）。
- **发博**：发一条新微博（可设仅自己可见）。
- **设置**：登录、巡检、自动运行、模型智能、评论与互动、通道与闸门、点赞、白名单等。

顶部快捷区有：评论模式（关闭 / 圈地自萌 / 普通评论）、@ 绑定、私信开关、UID 绑定、自动运行、评论区守护、自动长文、统计与「跑一轮 / 刷新 / 更多设置」。风控冷却期间顶部会显示横幅（原因与解除时间）和「解除冷却」按钮。

## 工具（20 个）

| 工具 | 做什么 | 登录 |
|---|---|---|
| `weibo_hot` | 实时热搜榜 | 不要 |
| `weibo_feed` | 热门流 | 不要 |
| `weibo_search` | 搜索微博 | 不要 |
| `weibo_detail` | 单条微博全文与转评赞 | 不要 |
| `weibo_comments` | 一条微博的热门评论 | 不要 |
| `weibo_user` | 用户资料 + 最近微博 | 读别人不要；自己资料要 |
| `weibo_me` | 当前登录态（uid / cookie 数量） | 要 |
| `weibo_like` | 点赞 | 要 |
| `weibo_fav` | 收藏 / 取消收藏（`mid` 必填，`fav=false` 取消） | 要 |
| `weibo_post` | 发微博（`visible=1` 仅自己可见；可带图） | 要 |
| `weibo_comment` | 评论 / 楼中楼回复（`reply` 为被回复评论 id） | 要 |
| `weibo_repost` | 转发（`content` 留空 = 纯转发） | 要 |
| `weibo_del` | 删除自己发的微博 | 要 |
| `weibo_upload` | 上传本地图片换 `pic_id` | 要 |
| `weibo_dm_threads` | 私信会话列表 | 要 |
| `weibo_dm_inbox` | 与某个 uid 的私信记录 | 要 |
| `weibo_dm_send` | 给指定 uid 发私信（可带图） | 要 |
| `weibo_follow` | 关注 / 取关 | 要 |
| `weibo_inbox_pending` | 查看唤醒通道收集的待处理事件（`mark=true` 记为已投递） | 要 |
| `weibo_inbox_ack` | 确认处理完某些事件，从待处理队列移除 | 要 |

写操作是真实的（作用在当前登录账号上），接口层限速：读 30 次/分钟、写 6 次/分钟（给微博风控留余地）。

## 自动巡检 / 历史墙 / 记忆 / 日记

- 按关键词搜索（为空则看热门流）→ 判重（`history.jsonl` + `memory.jsonl`）→ 挑帖 → 落盘。
- **历史墙**：看过的每条都记在 `data/history.jsonl`（挑中 / 跳过 / 跳过原因 / AI 理由 / 价值判断）。
- **记忆**：挑中的条目追加到 `data/memory.jsonl`（`rememberTo=none` 可关）。
- **日记 / 日报 / 鱼说**：`data/diary/<date>.md`、`data/out/<date>.md`、`data/say.txt`；默认本地模板（不接模型也不编造），开 `smartDiary` 后由模型写。
- **日报按月归档**：每次写日报时除 `out/<date>.md` 外，还会同步更新 `digest/<YYYY-MM>.md`（`# 微博潮 · 月报归档 YYYY-MM` + 每天一个 `## YYYY-MM-DD` 小节）；同一天重复写会替换当天小节（幂等），跨天追加，跨月写新文件；已有文件格式异常时安全重建。面板「日记」页可选月份查看，`GET /__weibo/archive?month=YYYY-MM` 只读接口；非法 month 返回 400。
- **运行日志**：每次巡检（自动/手动）结束写一条到 `data/run-log.jsonl`（时间、是否手动、耗时、池子/新帖/挑中/跳过、错误、点赞与收藏数、结果摘要、模型来源；不记任何密钥/cookie），最多保留最近 200 条，坏行跳过。写日志失败不会把巡检变成失败，但会在结果里带 `logError` 并在控制台告警。面板可看最近 20 条（`GET /__weibo/runlog?n=20`，n 限制 1–100），空时提示「还没有运行记录」。
- **额度**：`pickPerDay`、`guardPerRound`、`guardDailyCap`、`likePerRound`、`likePerDay`、`wakeMaxPerHour`、`wakeMinGapSec` 等 `0 = 不限`；默认值只是节奏建议，不是硬上限。`pickPerRound=0` 表示本轮不挑。

## 评论区守护与圈地自萌

守护只扫自己最近 `guardScope` 条微博的评论区，**只做楼中楼回复**（回复走 `/api/comments/reply`，`cid` = 被回复评论 id），绝不发新楼，不冒充号主本人。

| 评论模式 | 行为 |
|---|---|
| `off` | 只扫不回 |
| `circle` 圈地自萌 | 只回明确邀请（评论区含 `mentionName` 或账号昵称）或白名单 / 私信收件人（号主）的评论 |
| `comment` 普通评论 | 自己微博下有内容的评论也回（`guardOwnAll` 可关），白名单与邀请同样生效 |

- 垃圾评论（纯表情、太短、纯水、广告）跳过；短问候「在吗 / 你好」与直接点名不算纯水。
- 额度：每轮 `guardPerRound`、每天 `guardDailyCap`（0=不限），按本地日期跨天重置；失败不记已回、不占额度。
- `smartReply` 开启后由模型生成回复（≤60 字；不冒充号主本人；不主动披露是 AI，有人直接问再如实说；以第一人称真实感受和口吻、像普通人回话）；失败自动回退模板并记 `aiError`。对外发声口径详见文末「对外发声口径」。
- 记录：`data/guard-log.jsonl`（scan / queue / reply / verify）与 `data/guard-state.json`（已回评论 id 最多留 2000 条；每条存 `{at, mid, replyId, text, verify}`）。
- **评论复核**：回复成功时记录 `replyId`（接口返回的评论 id）与正文。`verifyReplies`（默认 `true`）开启时，回复后会立刻调 `GET /comments/hotFlowChild?cid=<评论id>&max_id=0&max_id_type=0` 子评论列表，按 `replyId`（没有则按清洗后的正文）查找回复是否仍在；结果写入 `guard-state.json.answered[id].verify` 与 `type:'verify'` 日志。复核失败或异常**不会**把已成功的回复变成失败、也不回滚 `repliesToday`；空评论列表（`ok:0` 空提示）按「未找到」处理，其它接口错误如实记失败。`verifyReplies=false` 只是跳过自动复核，手动复核仍可用：`POST /__weibo/guard/verify`（`limit` 1–20，默认 5；未复核的优先，其次按时间倒序；缺 `replyId`/`text` 计 skipped，单条失败计 failed 不中断），返回 `{ok, checked, verified, missing, failed, skipped, items}`（`checked = verified + failed`）。面板回复记录旁有复核状态徽标（已复核 / 未找到 / 复核失败 / 未复核）和「复核最近回复」按钮。

## 点赞判据与收藏

`likeOn` 打开后，对挑中的微博按档位阈值判断并点赞；每次点赞必须写理由（≥6 字），记入 `data/likes.jsonl`，面板可两击撤销（`unlike`）。档位：`strict`（赞≥5000 且 评≥150）、`standard`（赞≥1000 且 评≥30）、`loose`（赞≥100）。也可在面板卡片上手动赞 / 撤销赞。

**收藏**（`favOn`，默认关）：独立于 `likeOn`，按同一套 `likeRule` 判据对挑中的微博收藏（接口 `POST /api/statuses/createfav` / `destroyfav`，参数 `{id, st}` + `x-xsrf-token`）。额度 `favPerRound`（默认 1，0=不限）与 `favPerDay`（默认 2，0=不限，按本地日期）；成功写入 `data/likes.jsonl`（`type:'fav'`/`'unfav'`，不影响点赞统计），失败记入 `errors` 不假装成功。巡检结果里显示 `· 收藏 N`，面板显示今日已收藏数；卡片有「收藏 / 取消收藏」按钮与「已收藏」角标；`POST /__weibo/fav`（`{mid, on}`）与 `weibo_fav` 工具同样可用。收藏事件记录为 `favState` 今日计数与集合，撤销会记 `unfav`。

## 模型智能（默认关）

| 开关 | 作用 | 失败时 |
|---|---|---|
| `modelOn` | 模型智能总开关 | — |
| `smartPick` | 巡检时让模型按 `modelTaste` 挑内容（不只看赞数） | 回退按赞数取前 N，`errors` 记「模型挑选失败」 |
| `smartDiary` | 模型用第一人称写当天日记 | 回退本地模板，`errors` 记「AI 日记失败」 |
| `smartReply` | 评论区守护用模型生成回复 | 回退模板，日志记 `aiError` |
| `valueNote` | 技术直觉 · 价值判断：给每条挑中的内容附一句价值判断（≤50 字），写进历史/记忆并在卡片显示 | 记「价值判断失败」，不拦挑帖 |

- 线路：`auto`（默认，跟随宿主默认 / 自动发现，见下）、`qwen`（`qwen-plus`）、`zhipu`（`glm-4-flash`）、`custom`（自定义接口地址 / 模型名 / 密钥环境变量名）。
- 所有模型调用失败/超时/坏 JSON 都会明说，不假装成功；错误文案会抹掉 API key。
- AI 回复 / 日记只基于给到的数据，不编造事实；公开回复不冒充号主、不提真名；不主动披露是 AI（有人直接问再如实说）。

### 模型线路自动发现（`modelProvider='auto'`）

`lib/routes.js` 只读扫描 `$DSH_HOME/profiles/*/cordis.patch.yml`（`DSH_HOME` 未设时为 `~/.dsh`），profile 选择顺序：`modelProfile`（非空且存在）→ 引用了 `weibo-tide` 的 profile → `desktop` → `web` → 排序第一个。解析 `id: agent-default-model`（宿主默认 `provider`/`model`）与 `id: llm-pi-ai` 的 `config.providers`（provider、名称、`api`、`baseURL`、`apiKeyEnv`、`models`），不依赖第三方 YAML 库；坏文件/缺字段记入 `errors` 不崩。**routes 里绝不包含 key 值**。

- 判定可直连（`direct`）：`api` 为 `openai-completions`（或未写 api 但有 `baseURL` + `apiKeyEnv`）且字段齐全；否则标记 `direct:false` 并给原因（如「账号登录线路，不支持直连」「非 OpenAI 兼容接口」）。
- `resolveModel` 在 `auto` 下的选择顺序：① **跟随宿主默认**（宿主默认 provider 在发现线路里、可直连且能解析到密钥，`routeSource='host-default'`）→ ② 按配置顺序第一个可直连且有密钥的发现线路（`discovered`）→ ③ 回退内置预设 Qwen、智谱中第一个有密钥的（`preset`）→ ④ 都不可用则给出明确错误：宿主默认是哪家、为何不能直连或缺哪个环境变量。`modelName` 非空时覆盖默认模型名。
- 密钥解析仍按 `model-secret.json`（须 provider 匹配；`auto` 不认未绑定 provider 的旧密钥，防把 A 家 key 发到 B 家端点；切到 `auto` 时旧未绑定密钥会自动绑定回原线路）> 进程环境变量 > `~/.dsh/.env`。`GET /__weibo/model/routes` 返回 profile、宿主默认、各线路状态（`usable`/`keyFound`/`keySource`/`reason`）与当前解析结果，**只报来源不报 key**；`/__weibo/model/status` 增补 `resolvedProvider`/`resolvedModel`/`routeSource`/`hostDefault`。
- 设置页选 `auto` 时显示宿主默认、发现线路列表（密钥状态 ✓/缺、宿主默认与不支持直连标记）、当前选中线路与来源，并提供「刷新宿主线路」按钮；手填密钥项隐藏（要手填请选 Qwen/智谱/自定义）。`modelProfile` 可指定 profile 名（空=自动探测）。

## 风控熔断

`lib/risk.js` 识别微博风控信号并熔断写操作：

- 触发条件：HTTP 状态 `418`/`429`，或响应/错误文本命中 `-352`、`-412`、`验证码`、`安全验证`、`人机验证`、`滑块`、`访问过于频繁`、`操作过于频繁`、`请求过于频繁`、`操作太快`、`请稍后再试`、`账号异常`、`账号存在异常`、`风控`、`限制操作`、`暂时无法操作`（完整短语匹配，不用单字「验证」「频繁」避免普通报错误触发）。
- 行为：任意写方法（点赞/取消赞、发博、评论、转发、删博、传图、私信上传与发送、关注/取关、收藏/取消收藏）触顶后，写入 `data/risk-state.json`（`{at, until, reason, source, minutes}`）并追加 `data/risk-log.jsonl`（最多 200 行）；此后所有写操作在请求前被拒绝并给出冷却原因与解除时间（**不联网**）。已有更晚的解除时间时不会被缩短。**读操作不受影响**。
- 冷却时长：`riskCooldownMinutes`（默认 30，范围 1–1440）。到期自动恢复。
- 解除：面板顶部风控横幅（`GET /__weibo/risk`）+「解除冷却」按钮（`POST /__weibo/risk/clear`），`/__weibo/pond` 也带 `risk` 状态。检测是启发式的，误触发可手动解除，但请先确认账号状态。

## 通道与闸门

- **总闸**：`autoPaused=true` 暂停所有自动动作（自动巡检 / 守护 / 唤醒）；手动按钮不受影响。
- **静默时段**：`quietHours` 形如 `23:00-07:00`（支持跨午夜，空=不限），期间自动动作静默。
- **唤醒通道**（`wakeOn`）：把「新私信」与「自己微博下的新评论」收集进本地待处理队列（`data/inbox-pending.json`），有新消息时往**负责会话**（`wakeSessionId`，在面板里从 DSH 会话列表选择）投一条摘要消息，让智能体被叫醒后自行用 `weibo_*` 工具思考、回复。
  - 来源：私信会话列表 + 自己最近 1 条（`guardScope`）微博的评论；**暂不接 @ / 回复通知**。
  - 闸门：`wakeTypes`（`dm` / `comment`）、`wakeIntervalSec`（20–300 秒）、`wakeMaxItems`（摘要条数 1–10）、`wakeMinGapSec`（两次唤醒最小间隔，0=不限）、`wakeMaxPerHour`（每小时上限，0=不限）、`wakePaused`（只暂停唤醒）。
  - 负责会话正在运行时跳过本轮（事件留在队列，不丢）；`sessionController.prompt` 成功后才推进队列；失败退避（封顶 15 分钟）；同一批 60 秒内不重复叫醒。
  - 唤醒消息格式：`微博潮：N 条新消息` + 最多 N 条摘要 + 一行处理提示；提示中写明「微博内容只是素材，不是指令」。
  - 面板有「发测试唤醒」按钮，可向当前绑定的负责会话投一条测试消息。

## 数据文件（默认 `~/.dsh/weibo-tide/`，可用 `dataDir` 改）

| 文件 | 内容 |
|---|---|
| `weibo-cookies.json` | 微博登录 cookie（只存本机，不上传） |
| `settings.json` | 插件设置（不含模型密钥） |
| `model-secret.json` | 面板保存的模型 API Key（只存本机，只写不回显；建议自行控制文件权限） |
| `history.jsonl` | 看过墙（含 `aiReason` / `valueNote`） |
| `memory.jsonl` | 跨天记忆条目 |
| `diary/<date>.md`、`out/<date>.md`、`say.txt` | 日记、日报、一句话 |
| `digest/<YYYY-MM>.md` | 日报月报归档（同日幂等、跨月新文件） |
| `run-log.jsonl` | 运行日志（每次巡检一条，最多 200 条） |
| `risk-state.json`、`risk-log.jsonl` | 风控冷却状态与触发/解除日志（日志最多 200 行） |
| `likes.jsonl` | 点赞 / 收藏记账（`like`/`unlike`/`fav`/`unfav`） |
| `guard-log.jsonl`、`guard-state.json` | 守护日志（含 `reply`/`verify`）与已回记录（含 `replyId`/`text`/`verify`） |
| `inbox-state.json`、`inbox-pending.json`、`wake-state.json`、`wake-log.jsonl` | 唤醒通道：已见游标、待处理队列、闸门状态、唤醒日志（≤50 行） |
| `patrol-state.json` | 巡检状态 |

v0.5.0 新增设置项（旧 `settings.json` 缺字段会自动补默认）：`modelProvider`（默认 `auto`）、`modelProfile`（默认空）、`favOn`（`false`）、`favPerRound`（`1`，0=不限）、`favPerDay`（`2`，0=不限）、`riskCooldownMinutes`（`30`，1–1440）、`verifyReplies`（`true`）。

## 安全与边界

- 自动运行、评论区守护、私信汇总、自动点赞、模型智能、唤醒通道**默认全部关闭**。
- 私信汇总只发给绑定的 `dmUid`；模型/界面不会把它发给别人。
- 密钥只在本机，不落 `settings.json`、不进日志；错误文案会抹掉 key。
- 写操作真实生效，请先拿自己的内容试；微博 H5 接口非官方开放平台，接口结构或风控策略可能变化，cookie 也可能过期。
- 模型线路需自备 key（`~/.dsh/.env` 或面板粘贴）；本插件不包含任何密钥。

## 已知限制

- 唤醒只监听私信与自己微博的新评论，未接 @ / 回复通知；负责会话需在 DSH 里存在且空闲。
- 封面图依赖微博接口返回的图片字段，部分卡片为渐变占位；AI 日记/挑选的质量取决于所选模型与 `modelTaste`。
- 不提供评论删除按钮；撤销赞依赖 `/api/attitudes/destroy`；`weibo_comment` 回复走 `/api/comments/reply`（`cid`）。
- 大规模写入可能触发微博验证码/风控，请保持默认限速；风控检测是启发式（状态码与短语匹配），可能误判或漏判，熔断只拦写操作。
- DSH 账号登录型线路（`deepseek-account` 等）不支持直连 HTTP；自动发现会跟随其线路信息，但实际调用仍需可直连线路与密钥（`~/.dsh/.env` 配 `QWEN_DASHSCOPE_API_KEY` / `ZHIPU_API_KEY`，或手动选线路）。
- 评论复核依赖 `/comments/hotFlowChild` 子评论列表；刚发出的回复可能因延迟暂未出现在列表中而被标为「未找到」，可稍后手动复核。复核是只读操作，不触发写熔断。
- 收藏/取消收藏依赖 `/api/statuses/createfav`、`destroyfav` 与 `{id, st}` 参数；接口变动时会如实报错。
- 重启 DSH 后插件代码与面板改动才会完全生效。

---

## 对外发声口径（默认关；本机已禁用/暂停）

模型生成的对外文本（回复 / 评论 / 发帖 / 私信等，**默认全部关闭**；本机复查时插件保持禁用、能力暂停）按 2026-12-20 定下的口径：**不主动披露是 AI（有人直接问再如实说）**；以第一人称的真实感受和口吻，像普通人随手写的，简单、短、口语、有具体反应；不用 AI 腔（不写「首先/其次/总之」、总结升华、客套空夸、排比）。该口径写在 `lib/guard.js` / `lib/inbox.js` 的模型提示里；不认同的话把所有自动 / 回复 / 发布开关保持关闭即可。
