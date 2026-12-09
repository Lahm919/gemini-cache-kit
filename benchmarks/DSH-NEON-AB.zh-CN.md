# DSH Desktop × Ludies：Gemini Neon (High) 缓存 A/B

**两组共用 26 条提示词，按顺序逐条发。** 本包完全离线，不发送模型请求。正文约 143 kB。六轮连续增加合成手册；后续 14 轮问手册，另 6 轮只读本地合成日志。按 6 个工具轮各产生两次模型调用、历史完整回放和英文约 4 bytes/token 粗估，用户提示文本自身累计回放约 103 万 token；DSH system prompt、工具 schema/结果与模型回答另外计入。真实请求数和账单总量受运行差异、压缩、拒绝、重试、时间上下文、路由回退影响。**运行中以 Ludies `输入Tokens` 计量，不要额外填充或重放。**这是收费测试。

## 准备

解压 `dsh-neon-ab-northstar-v1.zip`，或在套件仓库用 Node.js 24+ 生成一份（目标子目录必须不存在）：

```powershell
New-Item -ItemType Directory -Path .\dist -Force | Out-Null
node tools/make-dsh-ab.mjs .\dist\dsh-neon-ab
```

- 两个**全新**会话都把解压后的 **`workspace/`** 设为工作区。不要选外层目录；`answer-key.json`、`prompts/` 不在 Agent 工作区。`manifest.json` 记录每个文件的 SHA-256。不上传整包、附件，也不要让 Agent 自行打开/读取提示词文件来代替手动粘贴。
- 先清干净 v0.2 的 DSH 全局规则及旧技能。**本机 DSH generation 安装当前尚未修复，新版包也还未安装**，因此等插件管理器可以正常完成包安装并确认 `dsh-gemini-cache-kit` 出现在「已安装」之后再开始 A/B。两组 `billion-context` 版本、启用状态和配置完全一样。Preset、权限、MCP、工作区、本机、Ludies 计费组都相同。固定 **DSH 里的 Ludies OpenAI 兼容 route，账单路径 `/v1/chat/completions`，Gemini Neon 同一精确别名和 `High`**。账单的思考档位栏并不一定有值：开测前记录 DSH 选中的档位；不能从模型名推断。
- 停止同账号其他同模型流量或用账单能唯一筛出的同一测试令牌，两组都用它；注意后台对话标题、路由回退、重试等额外请求。如果账单无法隔离这些，不要把时间窗数据称作某个会话的精确计量。不要分享 API 密钥。

## 执行

| 组 | `dsh-gemini-cache-kit` | 操作 |
|---|---|---|
| A / OFF | 在插件中心关闭 | 确认状态已生效，**再新建**会话；粘贴 `prompts/01.txt` 到 `prompts/26.txt`。 |
| B / ON | 在插件中心开启 | 等 A 最后一个模型请求结束、导出记录；确认状态已生效，**再新建**会话。粘贴同一套文件，同一顺序。 |

每条发完，等本轮模型和工具全部结束再继续，尽量在之后 10–30 秒内发下一条。不要并发 A/B，不开分支，不手动 `/compact`，不发送开场白、A/B 标签、保活或补充提示。只复制单个 `.txt` 的纯正文，别加 Markdown 围栏；失败或工具权限弹窗只记录，不在一组单独重跑。两组都允许对指定 fixture 进行同等的只读操作。照常记录暂停、异常、工具轮次和中途停止；如果预算不足，两组只运行同一个预先确定的前 N 轮，不能看了结果再选 N。

记录 A/B 两组的开始、结束时间（含 `+08:00`）；结束边界设在最后一条账单记录之后、下一组开始之前。最好给两组分别导出所有相关页的中文 CSV（包含请求路径、RequestID、输入、缓存读、输出、费用），并保存各自 DSH 会话文件。若要支持“插件造成变化”的结论，而不只是一次观察，另生成一个 seed（如 `northstar-v2`），以 **ON→OFF** 的顺序重复，仍使用每对相同的提示词。首次请求未必是冷缓存，尤其是相同语料、可能共享上游缓存或网关路由不透明时；不要看到首次读缓存就删重导出。

## 读取账单

在套件根目录运行以下命令，替换路径和时间。命令中的日期仅作格式示例；`--to` 不含结束，且时间输出为 UTC。换成 CSV 的**精确模型名**，若有多个导出文件就全部传入同一命令。

```powershell
node tools/cache-audit.mjs ludies A.csv --model gemini-neon --api openai-completions `
  --from '2026-12-09T20:00:00+08:00' --to '2026-12-09T20:40:00+08:00' --warmup 1
node tools/cache-audit.mjs ludies B.csv --model gemini-neon --api openai-completions `
  --from '2026-12-09T20:45:00+08:00' --to '2026-12-09T21:25:00+08:00' --warmup 1
node tools/cache-audit.mjs dsh '<A会话目录>/session.v4.jsonl.zstd' --warmup 1
node tools/cache-audit.mjs dsh '<B会话目录>/session.v4.jsonl.zstd' --warmup 1
```

若 CSV 没有 `请求路径` 或字段未知，`--api` 会排除那些行；应补全导出，不能把这些行认成已确认 OpenAI 兼容。`excludedApi` 和 `invalidUsage` 非零时核查原因。DSH 日志为会话级复核；Ludies 为计费主口径。`afterWarmup` 只表示去掉各组第一条的敏感性分析，不证明其它请求都是热的。

| 核对项 | 字段/方法 |
|---|---|
| 已完成、答对 | 26 轮及其顺序；对照 `answer-key.json` 手工核对事实；尤其工具题的票号、动作、数量、实际行号。批量上限题另核对谁更小或相同。 |
| 请求命中率 | `requestHitPct` = 有缓存读的请求数 / 有有效用量的请求数。 |
| 输入 token 复用率 | **`cachedInputPct` = Σ 缓存读 / Σ 完整输入**，不能平均每行百分比；`B − A` 写作百分点。 |
| 成本/实际负载 | 比较 `fullInput`、`inputNotReadFromCache`、`exportUsdApprox`、完成的题数、异常和首字延迟。更少的未缓存 token/费用且答案无退步，即使命中率不涨，也是有效收益。 |

不要把官方的「缓存 token 价格打折」当作「请求命中率」或「缓存 token 比例」，也不要为凑 90% 在真实任务里填充无用内容。此基准是单会话、固定语料和少量只读工具的受控测量，不代表长时间、多模型或生产任务表现。
