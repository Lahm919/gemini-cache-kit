# 更新记录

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