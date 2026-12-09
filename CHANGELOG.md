# 更新记录

## 0.3.2 — 2026-12-10

- **DSH Desktop 缓存规则深度升级**：同步 Antigravity 实测突破 85% 极限的核心优化策略，对齐“会话静态性”、“工具输出纯净与收窄”以及“严格过滤变动元数据（`Created At`、`Completed At`、易变绝对时间戳与随机追踪 ID）”。
- **全自动无头 A/B 测试闭环验证 (Northstar-v1, 26 轮)**：
  - 测试环境：DSH Desktop + Ludies API `gemini-4-hydrogen` (High reasoning)。
  - **缓存命中率提升**：请求命中率由 84.85% 提升至 **96.77%**；加权缓存利用率由 70.45% 跃升至 **78.76%**（峰值轮次达 **96.8%**）。
  - **显著成本削减**：未命中计费输入 token 从 1,842,800 降至 1,241,519，**净削减 601,281 tokens，降本 32.63%**。
  - **极致提速性能**：总执行耗时由 50m05s 缩减至 12m53s，模型响应总耗时由 2552.2s 缩短至 319.2s，**实现 8.00 倍超大幅度提速**。
  - **准确率验证**：两组经 `answer-key.json` 全量对账均为 26/26 (100.0%)，保证精度无任何退步。
- **新增工具**：添加无头全自动 RPC 执行套件 `run-dsh-headless-ab.mjs` 以及自动化会话答案精度对账工具 `check-answers.mjs`。

## 0.3.1 — 2026-12-09

- 更正本机 DSH generation 诊断：托管投影期望 `billion-context` 0.1.218，活动 profile 中经外部更新的目录为 0.1.219。该不一致触发 DSH 安装完整性保护，阻止添加其他 bundle。本机新版尚未安装。
- 重打包 DSH 插件为 0.3.1；A/B workload 和提示词保持不变。
## 0.3.0 — 2026-12-09

- DSH 使用可在插件中心单独启停的 Gemini Neon/Hydrogen system-prompt bundle，与 `billion-context` 分别注册；不改其压缩、工具结果、模型路由或密钥配置。
- DSH 默认安装器不再写入 skill/全局规则。旧 v0.2 入口按收据校验后归档；内容被修改或安装目录带额外文件时拒绝清理。
- 新增离线的 26 轮 Neon High A/B 提示词和答案表；Ludies 审计可按 `/v1/chat/completions` 请求路径过滤。
- 插件声明适用于当前此机 DSH Desktop 0.14.1 内置的 `0.2.2-rc.5`。
- Antigravity stable-prompt-prefix 默认行为保持不变。

## 0.2.0 — 2026-12-08

- DSH 安装用户级静态默认规则及配套技能；Antigravity 插件携带无需手动调用的 `rules/AGENTS.md`。
- 分开处理连续 Agent 工具链和约半小时一次的低频唤醒，默认仅带状态差量；无进展且没有新证据时限制重复尝试，不把零输出计费当作自动重试条件。
- 核对每台设备的 CC Switch 直连状态与 Gemini/OpenAI 入站协议。审计加入长间隔命中、零输出实扣与相同输入零读零输出连串。
- 安装支持预览、状态及禁用；保留既有路由、账号、模型、密钥和无关插件。

## 0.1.0

- 项目级 DSH 与 Antigravity 技能、限量日志工具、DSH/Antigravity/Ludies 离线缓存审计。