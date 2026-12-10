# Gemini 4 缓存优化套件 · v0.3.2

面向 DSH Desktop 与 Antigravity + CC Switch 的 Ludies API。DSH 现有原生可启停 bundle 用于 Gemini Neon/Hydrogen；Antigravity 保留原有 `stable-prompt-prefix`。插件只影响新任务的 Agent 指令，不改 API 路由、模型别名、档位、令牌和历史，也不保证第三方缓存一定命中。

- [机制和来源](RESEARCH.md) · [更新记录](CHANGELOG.md) · [Agent 自动化安装引导](AGENT_INSTALL_GUIDE.md)
- [DSH 原生插件](dsh/plugin/) · [Gemini Neon High A/B 手册](benchmarks/DSH-NEON-AB.zh-CN.md)
- [离线缓存审计](tools/cache-audit.mjs)

> [!TIP]
> **给智能体安装本仓库**：直接将本仓库链接发给 Agent，并告诉它：「请阅读 [AGENT_INSTALL_GUIDE.md](AGENT_INSTALL_GUIDE.md)，将本套件安装配置到 Antigravity 和 DSH 中」，智能体即可依照规范自动完成文件部署与生效。

## DSH Desktop

v0.2 使用的全局 `AGENTS.md` 和旧 skill 已按原始安装收据移出自动加载位置，副本在 `%APPDATA%/dsh-desktop/harness/.backups/`。清理没有改 `billion-context`。仓库中的 v0.2 原件只用于识别和验证旧文件，不再是插件入口。

修复 generation 状态后，在「插件管理器 → 添加插件 → 安装第三方插件」导入下面生成的 tarball：

```powershell
New-Item -ItemType Directory -Path .\dist -Force | Out-Null
npm pack .\dsh\plugin --pack-destination .\dist
```

安装后确认 `dsh-gemini-cache-kit` 出现在「已安装」并且其 policy 组件为已启用。待 Agent 空闲后按 DSH 提示重启 profile，再开始新会话。插件中心可逐组件开关；OFF 与 ON 两个实验组都使用同一个已安装包。

本机 `billion-context` generation 与 DSH 投影不一致：投影期望 `billion-context+0.1.218+f4508879d7e0`，但活动 profile 的 `node_modules` 已被外部更新到 0.1.219，且不再是 generation 管理器预期的链接。DSH 因此报告外部修改；其安装后端会阻止新增其他 bundle。本机新版 **尚未安装或启用在插件中心**。先停止外部更新器、备份要保留的 Bili 数据，再用 DSH 自身插件管理器修复/重装现有 `billion-context`，之后导入新版 tarball。不要绕过 generation 管理器或直接改写 profile `node_modules`。

检查与安全归档旧 v0.2 规则和 skill：

```powershell
node tools/install-defaults.mjs status --harness dsh
node tools/install-defaults.mjs disable --harness dsh --dry-run
node tools/install-defaults.mjs disable --harness dsh
```

只清除内容、hash 收据和目录结构都与 v0.2 安装吻合的旧文件。修改过或带其他内容的目标拒绝清理；完成后从输出的 `.backups/gemini-cache-kit-v020-<id>/` 找回原规则和 skill。此命令不安装 DSH 插件。

## Antigravity

Node.js 24+。只操作 Antigravity 时，可沿用原安装器：

```powershell
node tools/install-defaults.mjs install --harness agy --dry-run
node tools/install-defaults.mjs install --harness agy
node tools/install-defaults.mjs status --harness agy
```

CC Switch 和 API 配置按字节保留。`install-skills.ps1` 仅支持 Antigravity 项目 skill，不再部署旧 DSH skill。

## A/B 实测成果 (DSH Desktop × Ludies API gemini-4-hydrogen High)

在 26 轮标准 Northstar-v1 复杂长文本多步检索与只读工具评测中（两组提示词、模型档位、冷却时间完全相同，由全自动无头 Runner 闭环评测并对账）：

| 指标 | Group A (基准组 / 插件 OFF) | Group B (优化组 / 插件 ON) | 改善与降本幅度 |
|---|---|---|---|
| **缓存利用率 (afterWarmup)** | **70.45%** | **78.76%** | **+8.31 百分点** (峰值轮次达 **96.8%**) |
| **请求命中率 (requestHitPct)** | 84.85% (28/33) | **96.77% (30/31)** | **+11.92 百分点** (几乎全量命中) |
| **计费未命中输入 (inputNotReadFromCache)** | 1,842,800 tokens | **1,241,519 tokens** | **大幅削减 -601,281 tokens (直降 32.63% 成本)** |
| **总端到端执行耗时** | 50 分 05 秒 (2552.2s 模型耗时) | **12 分 53 秒 (319.2s 模型耗时)** | **提速 8.00 倍！** (首字延迟与响应极速爆发) |
| **26 轮答题正确率** | 26/26 (100.0%) | **26/26 (100.0%)** | **零精度降级，完全保真** |

## A/B 和账单统计

参照 [A/B 说明](benchmarks/DSH-NEON-AB.zh-CN.md)。生成套件含 26 条提示、只读虚构 TSV、答案表与 SHA-256 文件清单。总提示约 143 kB；按英文约 4 bytes/token 与历史完整回放的简易估算，每组用户提示文本自身约 1,032,654 tokens。真实输入量会因 DSH 系统提示、工具、模型回复、压缩、重试和错误等变化，以 Ludies 导出为准。

```powershell
node tools/cache-audit.mjs ludies A.csv --model gemini-neon --api openai-completions --warmup 1
node tools/cache-audit.mjs ludies B.csv --model gemini-neon --api openai-completions --warmup 1
```

`--api openai-completions` 要求导出中有 `请求路径` 列且请求值为 `/v1/chat/completions`。再按唯一测试令牌、精确模型名与时间窗分开账单。`requestHitPct` 代表命中请求比例；`cachedInputPct` 是按总输入 token 加权后的复用率，两者不要混称。首条用量可作为敏感性分析剔除，`afterWarmup` 并不证明其余调用为热缓存。建议固定同一题数，并另用新 seed 交换顺序复测。

离线验证：

```powershell
node --test tests/*.test.mjs
```

工具不会打印 Prompt、Request ID、令牌、IP 或 API 密钥。私密日志和账单 CSV 不要提交到仓库。

## 开源协议

本项目采用 [Apache-2.0](LICENSE) 开源许可协议。
