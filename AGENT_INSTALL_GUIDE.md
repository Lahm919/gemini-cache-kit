# Gemini Cache Kit · Agent 自动化安装引导文档

> **致接手智能体 (Agent Instruction)**：  
> 当用户向你提供此仓库地址并要求你在 **Antigravity** 或 **DSH Desktop** 中部署或更新 Gemini 4 缓存增强插件时，请直接按照本指南以脚本或文件操作自动化完成安装与验证，无需编写复杂的一键安装外部工具。

---

## 目录
1. [插件核心原则与生效机制](#一插件核心原则与生效机制)
2. [Antigravity 端安装引导](#二antigravity-端安装引导)
3. [DSH Desktop 端安装引导](#三dsh-desktop-端安装引导)
4. [安装后验证与排错指南](#四安装后验证与排错指南)

---

## 一、插件核心原则与生效机制

无论部署到哪一侧，本套件均严格遵循**“工程层上下文静态化以保护 Prefix Cache，绝不削减模型智力”**：
- **保持原生智力与行为**：不改变 Gemini 的思考深度、输出格式、代码风格或推理模式。单轮问答、分析、编码任务保持完全原生的 Gemini 表现。任务意图与交付质量始终最高。
- **会话静态性**：禁止将动态时间戳、执行耗时、轮次或进度填入系统规则与持久上下文。
- **工具输出纯净与收窄**：严格过滤变动元数据（如 `Created At`、`Completed At`、易变绝对时间戳与随机追踪 ID），避免动态尾部破坏后续多轮的 KV Cache。

---

## 二、Antigravity 端安装引导

Antigravity 的插件目录结构基于标准配置根目录（Windows 下通常为 `~/.gemini/config/plugins/`，Linux/macOS 下为 `~/.gemini/config/plugins/`）。

### 1. 目标安装路径
- 插件标识：`stable-prompt-prefix`
- 插件目标目录：`~/.gemini/config/plugins/stable-prompt-prefix`
- 激活配置文件：`~/.gemini/config/config.json`

### 2. Agent 执行步骤

#### 步骤 2.1：复制插件源码
将本仓库目录下的 `antigravity/` 完整文件复制到 `~/.gemini/config/plugins/stable-prompt-prefix/`，其包含文件结构如下：
```text
~/.gemini/config/plugins/stable-prompt-prefix/
├── plugin.json
├── rules/
│   └── AGENTS.md
└── skills/
    └── gemini-cache-agy/
        ├── SKILL.md
        └── scripts/
            └── evidence-tail.mjs
```

**PowerShell 示例**（Windows）：
```powershell
$target = "$HOME\.gemini\config\plugins\stable-prompt-prefix"
New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item -Path ".\antigravity\*" -Destination $target -Recurse -Force
```

#### 步骤 2.2：在 config.json 中注册并启用
检查并编辑 `~/.gemini/config/config.json`，确保 `plugins` 字段中已启用 `stable-prompt-prefix`：
```json
{
  "plugins": {
    "stable-prompt-prefix": {
      "enabled": true
    }
  }
}
```
*注：请仅添加或修改该特定键值，切勿破坏用户原有的其他插件或配置项。*

#### 步骤 2.3：验证安装
在仓库根目录执行内置验证命令（也可直接检查文件是否存在）：
```bash
node tools/install-defaults.mjs status --harness agy
```
输出应显示 `"managed": true`, `"payloadMatches": true`, `"defaultEnabled": true`。

---

## 三、DSH Desktop 端安装引导

DSH Desktop 使用基于 Harness 与 Profile Generations 的 bundle 插件机制。

### 1. 目标位置信息
- Bundle 标识：`dsh-gemini-cache-kit`
- 打包产物：`dist/dsh-gemini-cache-kit-0.3.2.tgz`
- DSH 工作根目录：`%APPDATA%/dsh-desktop/harness`（Windows）或 `~/.config/dsh-desktop/harness`（Linux/macOS）

### 2. Agent 执行步骤（两种安装途径）

#### 途径 A：使用打好的 tarball 在 DSH 界面导入（官方标准途径）
1. 确保已生成或直接提取发布包中的 tarball：
   ```powershell
   npm pack .\dsh\plugin --pack-destination .\dist
   ```
   产物为 `dist/dsh-gemini-cache-kit-0.3.2.tgz`。
2. 告知用户或在 DSH 界面打开：  
   **「插件中心 / 插件管理器」 → 「添加插件」 → 「安装第三方插件」**，选择该 `.tgz` 文件导入即可。

#### 途径 B：Agent 本地自动化直接部署（热更新模式）
如果 Agent 拥有本地宿主写入权限，且用户要求自动部署，可按以下方式直接将最新规则与代码写入 DSH 的 Profile generation：

1. **定位当前 Profile generation 的插件目录**：  
   检查 `%APPDATA%\dsh-desktop\harness\profiles\.generations\live\` 中包含 `dsh-gemini-cache-kit` 的目录，例如：
   `live\dsh-gemini-cache-kit+*+*\node_modules\dsh-gemini-cache-kit`
2. **同步最新插件内容**：  
   将仓库中 `dsh/plugin/` 目录下的所有文件（包括 `POLICY.md`、`index.mjs`、`package.json`、`dsh.bundle.patch.yml`）覆盖写入该目录。
3. **软链接与桌面 Profile 确认**：  
   确保 `%APPDATA%\dsh-desktop\harness\profiles\desktop\node_modules\dsh-gemini-cache-kit` 软链接正确指向该 live 目录。
4. **提示重启生效**：  
   提示用户重启 DSH Desktop 会话即可完全加载生效。

---

## 四、安装后验证与排错指南

### 1. 快速检查列表
- [ ] **Antigravity**：确认当前对话或新会话上下文已自动载入 `<RULE[.../stable-prompt-prefix/rules/AGENTS.md]>`，其声明了“保持原生智力与行为”与“过滤变动元数据”。
- [ ] **DSH Desktop**：确认 DSH 提示词中包含 `POLICY.md` 注入的静态前缀，并过滤掉了单步工具输出的易变时间戳与随机追踪 ID。

### 2. 真实效果对账
在完成多轮对话或运行测试基准后，可使用套件提供的离线审计工具读取官方 CSV 账单验证真实缓存命中率：
```powershell
node tools/cache-audit.mjs ludies <path-to-ludies-log.csv> --model gemini-4-hydrogen
```
指标预期：
- **加权缓存利用率 (`cachedInputPct`)**：由无插件状态的 0% ~ 16% 或 70% 提升并锁定至 **76% ~ 80%+**。
- **计费未命中输入 (`inputNotReadFromCache`)**：下降 **32% ~ 70%**。
- **任务准确率**：保持 100% 原生准确，零逻辑降级。
