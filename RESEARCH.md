# Gemini Neon / Hydrogen 缓存：插件设计与验证

## 上游机制

Google 给 Neon/Hydrogen 标注隐式 prefix caching 和 4,096 token 最小门槛。Gemini 4 按请求重新计算尾部 2,050 tokens；满足最小前缀和增量条件时，前次请求前缀才可能复用。命中取决于服务端缓存和最终请求序列，工具包无法强制上游命中。Google 建议让 `thinking_level`、tools 和 `system_instruction` 的内容与顺序保持一致。

通过 OpenAI 兼容端点发 `/v1/chat/completions` 时，会先把请求结构适配给 Gemini 服务。客户端 model alias、工具 schema/次序、系统提示及中间代理序列化都会影响送达服务端的前缀。本机缓存统计应按 Ludies 导出里的请求路径和实际模型别名过滤，不从 DSH 界面标签推断流量路径。

对 Gemini 4 每次至少处理 2,050-token 尾窗而言，10,000 token 输入理论缓存读比例约不超过 79.5%；总完整输入越长，这个固定尾窗的比例越低。在大于 20,500 tokens 后才可能超过 90%。这是理想条件下的算术上限估算，不是保证值。缓存输入费率折扣、请求命中比例和加权缓存 token 比例分别是不同指标。

## DSH 设计与 billion-context 兼容边界

DSH Desktop bundle 按自身 system-prompt assembly API 注册一个固定 section，只在捕获到 Gemini Neon/Hydrogen model ID 时出现。high reasoning level 继续由 DSH route 设置决定。该插件不发送 HTTP 请求、不添加工具、不读取运行日志、不改造工具输出、不控制压缩、不改写 history 或 thought/tool signature。

`billion-context` 继续负责它原本的上下文折叠。两个插件 ID 各自独立，kit 不调用 Bili 的 API、不共享设置、不截断其输出。DSH A/B 保持 Bili 相同启停与版本，只切换本 bundle 组件。

公开社区候选 [`dsh-compressor`](https://github.com/lifeodyssey/dsh-compressor) 和 [`dsh-token-optimizer`](https://github.com/Snow-ea/dsh-token-optimizer) 走确定性工具结果压缩/上下文优化路线，可减少冗余历史，但也会改变缓存请求增量、证据保真度与下一步时序。为避免和现有 Bili 重叠，这个 kit 学习“从来源筛选新输出”和“保留可追溯证据”的做法，但用固定提示实现，不安装第二套压缩/传输拦截器。

## 请求保持稳定的做法

- 固定新会话的 workspace、provider、精确 model ID、high 档、agent preset、MCP/工具集合和 OpenAI 兼容 path。测量期间不切换或动态更新这些选择。
- 只追加必要的新用户事实；从磁盘先筛选和统计，向模型返回命中行、数字、错误与必要片段。日志留在授权的本地工作区。
- 不重复粘贴 system prompt、工具说明、旧进度和完整工具结果。不发空请求保活，也不为达到目标比率而灌入无用 token。
- 继续用 DSH 原生 history。需要 context compaction 时按 Bili 与 DSH 既定行为统一处理，并标记前后边界。
- 缓存有时按项目共享，Ludies 上游路由细节不可见。顺序运行、后台会话和缓存暖身会影响单次 A/B。建议用第二套同结构不同 seed 的数据交换执行先后，再分别导出每组账单时间窗。

## 指标

- `requestHitPct` = 有 `缓存读Tokens > 0` 的有效请求占比。
- `cachedInputPct` = `Σ缓存读Tokens / Σ完整输入Tokens`。Ludies 导出的输入值已经包含缓存读量，不要加两次。
- 并列报告两项比例、总请求、完整 token、未缓存 token、费用、实际完成题数、错误与首字延迟。只有缓存比例更高但结果变差，不算整体优化。

## 原始来源

- [Google AI Studio：context caching](https://ai.google.dev/gemini-api/docs/caching)
- [Google AI Studio：OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai)
- [Google Cloud：Gemini 4 Neon](https://docs.cloud.google.com/gemini/platform/models/gemini/4-neon)
- [Google Cloud：Gemini 4 Hydrogen](https://docs.cloud.google.com/gemini/platform/models/gemini/4-hydrogen)
- [DeepSeek Harness：system prompt](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/system-prompt)
- [DeepSeek Harness：install bundle](https://deepseek-harness.github.io/deepseek-harness/en/user/develop/basic/publish)
- [billion-context](https://github.com/ranxianglei/billion-context)
- [dsh-compressor](https://github.com/lifeodyssey/dsh-compressor) · [dsh-token-optimizer](https://github.com/Snow-ea/dsh-token-optimizer)