# Gemini 4 缓存优化套件 · v0.2.0

适用于 **DSH Desktop / Antigravity + CC Switch 的 Ludies OpenAI 兼容直连**。对 Neon/Hydrogen 的多步任务默认生效：固定请求前缀、缩小工具输出、低频监控只送增量、避免已经无进展的重试。单轮问答照常。详细技能只在诊断时加载。

套件不改 API 路由、令牌、模型、档位、定时任务或既有会话，不代理、抓包、预热或发模型请求。规则改变的是下一次真实任务的工具与上下文选择；不能强制上游缓存命中。模型份额与命中率按精确别名分开统计。

- [版本与实测说明](CHANGELOG.md) · [机制、调研和 A/B 方案](RESEARCH.md)
- [DSH 默认规则](dsh/gemini-cache-dsh/DEFAULT.md) · [Antigravity 默认规则](antigravity/rules/AGENTS.md)
- [离线审计](tools/cache-audit.mjs) · [逐机检查直连](tools/check-direct.mjs)

## 默认安装、检查、回滚（Node.js 24+）

在解压后的套件目录运行；Windows DSH Desktop 使用检测到的 `%APPDATA%/dsh-desktop/harness`，其他 DSH 使用 `DSH_HOME` 或 `~/.dsh`。Antigravity 使用 `~/.gemini/config`。必须先有客户端配置，可用 `--harness dsh` 或 `--harness agy` 只处理其一；非默认路径用 `--dsh-home DIR`、`--agy-config DIR` 显式指定。

```powershell
node tools/install-defaults.mjs install --dry-run
node tools/install-defaults.mjs install
node tools/install-defaults.mjs status
node tools/check-direct.mjs
```

- **DSH**：安装全局技能 `gemini-cache-dsh`，仅在 DSH home 的 `AGENTS.md` 写入一个有边界的规则块，保留其他内容。DSH 的原生用户级指令会在任务上下文中加载，不用手动提示加载 skill。
- **Antigravity**：目录 `plugins/stable-prompt-prefix` 注册为启用；插件 `rules/AGENTS.md` 随启用自动激活，不需要 `/gemini-cache-agy`、代理或每轮 hook。正在运行的旧会话或进程可能继续使用旧上下文；等任务安全结束后重新打开客户端，并开一个新任务验证，不要强制重启正在工作的 Agent。
- **另一台电脑**须各自安装，并运行 `node tools/check-direct.mjs`：必须区分本机 `direct + openai + Ludies` 配置和账单真实 `/v1/chat/completions` 路径。若这台机器是 `/v1beta/models/...:streamGenerateContent`，先在该机 CC Switch 选对 Antigravity 的直连供应商与协议，等空闲后重新打开客户端；然后在**自然下一条真实任务**对照 Ludies 账单。检查器只报状态，不唤醒、不改配置，也不会打印密钥、令牌或 URL 查询。
- **回滚**：`node tools/install-defaults.mjs disable` 移除 DSH 管理块并把 Antigravity 本插件设为 disabled，保留技能文件供复用。安装器拒绝接管同名非托管目录、覆盖已被用户修改的插件文件，拒绝路径链接；重复安装可复核为零变更。不要同时在同一客户端启用另一个同名项目级技能，并避免把一段规则重复安装到全局与项目。如果只想试项目级技能，可继续使用旧版方式 `./install-skills.ps1 -Harness Both -Workspace <project>`；项目级脚本只装技能，**不默认启用规则**。

加载路径：[DSH Skills](https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/skills) · [Antigravity Build plugins](https://antigravity.google/docs/build-plugins/) · [Antigravity Rules](https://antigravity.google/docs/rules/)。

## 离线验收

```powershell
node tools/cache-audit.mjs dsh '<session-dir>/session.v4.jsonl.zstd'
node tools/cache-audit.mjs agy '<conversation-dir>/.system_generated/logs/transcript_full.jsonl'
node tools/cache-audit.mjs ludies '<first-export>.csv' '<next-export>.csv' --model gemini-4-neon `
  --from '2026-12-08T02:00:00+08:00' --to '2026-12-08T02:30:00+08:00'
```

- `--to` 不含结束，输出时间 UTC；`--warmup 1` 另报去掉第一条的子样本，仍保留全样本。DSH 默认排除继承历史；Ludies 中文 CSV 可按 Request ID 去重并过滤非「消耗」记录。导出可能仅当前页，账户级时间窗不等于单台设备或单个会话。
- `requestHitPct` 看缓存读大于零的请求占比；`cachedInputPct` 看输入的加权复用量。`shortGapSameGroupN/shortGapHits` 看 ≤60 秒同类相邻步骤，`longGap20mSameGroupN/longGap20mHits` 看 ≥20 分钟；不要把间隔阈值当成缓存 TTL。账单有 `billedZeroOutputRows`、零输出费用和最大疑似重复串。输入一样、零读、零输出只能作为排查信号，可能仍有工具调用或计量缺失。首字延迟、错误和实际费用一起看。
- DSH/AGY 本地输入为未缓存输入，工具会加回缓存读；Ludies 不加。输入、输出、缓存和计费的统计分母见 [调研附录](RESEARCH.md)；完整日志、IP、Request ID、账号和令牌不上传、不出现在聚合结果。`scripts/evidence-tail.mjs` 仅对获准且适合进入模型上下文的 UTF-8 日志运行；限查末尾 64 KiB，返约 3.5 KiB，不读未脱敏鉴权日志。
- 测试：`node --test`、`./tests/installer.test.ps1`（旧项目安装器）。可在任务开关规则前后各取同档位、同 route 和同类型任务，保留冷启动，分别比较短链和低频，优先降低未缓存 token 与**每个完成任务实扣**，而非填充提示词凑到 90%。
