# Gemini 4 Neon / Hydrogen：优化与验收

## 先分清缓存、协议和本地统计

- [Google AI Studio Context caching](https://aistudio.google.com/docs/caching?generate-content=true)：Gemini 4 的上游隐式缓存按实际 token 前缀匹配，Neon/Hydrogen 门槛为 4,096，且至少尾部 2,050 token 按普通输入处理。保留命中由上游尽力而为，不能靠额外发请求保证，也不支持 Gemini 4 的显式 `cachedContents`。
- 原生请求用 `systemInstruction`、`contents/parts` 和工具声明。OpenAI 兼容请求用 `messages`、`tools` 及工具调用历史。思考档位、工具 schema/顺序、系统指令和会话历史被转换或改写，都可能改变有效前缀。工具调用对应的签名应原样续接。见 [OpenAI 兼容说明](https://aistudio.google.com/docs/openai) 和 [Thought signatures](https://aistudio.google.com/docs/thought-signatures?generate-content=true)。
- 本机 CC Switch 直连把连接配置写给 Antigravity；检查每台设备实际读到的 `gateway.wireProtocol`，并从 Ludies 的实际请求路径辨别 `/v1/chat/completions` 与 `/v1beta/models/...:streamGenerateContent`，不要从「协议转换」标签推断入口和上游路由。参见 [CC Switch 发行说明](https://github.com/farion1231/cc-switch/releases)。
- 连续工具调用、间隔很久的监控唤醒、断点压缩和模型切换分别看。长时间仍可能命中；不应以短样本反推缓存 TTL。续接以少传新数据为目标；没有进展或证据时改变方法，避免有费的重复请求。
- 账单中 `输出=0` 可能是工具轮次或用量缺失，不等于没有结果。相同输入长度也不是相同上游请求。两者和 `缓存读=0` 同时连串出现时，核对流状态、工具证据和实际路径，不自动重试。Ludies 以实际实扣为准。

## 设计取舍

| 候选 | 本套件做法 |
|---|---|
| [DSH 原生上下文与压缩](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/compaction) | 在工具产生输出时限量，保留原生压缩。只在阶段边界重整必要信息，不改写已进入请求的工具历史。 |
| [`dsh-compressor`](https://github.com/lifeodyssey/dsh-compressor) / [`dsh-token-optimizer`](https://github.com/Snow-ea/dsh-token-optimizer) | 借鉴确定性缩短新工具输出、保留可追回证据。不额外安装会改工具结果或压缩时机的第三方扩展。 |
| [Antigravity hooks](https://antigravity.google/docs/hooks/) / [插件](https://antigravity.google/docs/build-plugins/) | 用静态 `rules/AGENTS.md` 随启用自动生效，而不是每轮从 `PreInvocation` 注入动态消息。`PostToolUse` 不是重写原始请求的接口。 |
| [Antigravity Context Intelligence](https://github.com/souhhcong/antigravity-context-intelligence) | 观测可视化可以另行使用，不能强制第三方网关命中。本套件没有引入此依赖。 |

## 怎么判断有效

1. 每个 harness × 精确模型别名 × 任务类型分别做 A/B。A 不用规则，B 启用规则；其他路由、令牌计费组、实际档位、工具和输入范围尽量相同。不要把不同机器或模型池的全账户账单混作单一对照，也不要把新规则装到一半的活动会话当作冷启动样本。
2. 建议每组至少 3 个真实任务、30 次成功用量记录后再看趋势。总样本保留首次冷启动、重试和长间隔唤醒，另列连续工具调用。记录完成率、失败次数、成本、P50/P95 首字时延。
3. 分开看请求命中率和 token 复用率。请求读到任何缓存就算命中；token 比率是 `Σ缓存读 / Σ完整输入`。例如 10,000 token 请求，2,050 token 不可复用的下限意味着理论最多约 79.5%；不要为 90% 凑无用长度。即使比率变低，只要完成相同任务付费或未缓存输入更少，也可能是有效优化。
4. DSH 和 Antigravity 本地用量按本工具支持的日志格式归一：本地未缓存输入加缓存读；Ludies `输入Tokens` 已包含读缓存。`shortGap*` / `longGap20m*` 只是分桶；账单看不到会话边界、原始请求体或上游项目，先按设备与任务限定样本。若客户端与账单读数冲突，先解决统计口径或流式转换问题。

发布包只包含代码、文档和合成测试，不含设备、会话历史、账单明细、密钥、用户配置或安装收据。
