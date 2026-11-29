# DSH Guard · AI 守护

让 AI 帮助孩子思考，而不是替孩子思考。

**0.1.0-preview.3 是开发原型，不是已验收的儿童安全产品。请勿在儿童真实使用环境部署。**

## 当前实现

- 独立策略模块：儿童/学生身份、年级和娱乐策略。
- 适龄学习提示词：优先引导思考；正常知识查询、求助、健康与安全教育仍应正常回应。
- 家长密码：scrypt 哈希、恒定时间比较、密码不出现在命令行参数中。
- 本地状态：原子写入，默认放在 `~/.dsh-guard/state.json`。
- DSH Host 适配：`ctx.tools.guard()` 强制拒绝所有工具；`ctx.systemPrompt.section()` 注入学习策略。
- 原生左侧「AI 守护」入口、家长策略表单及 Host 同源 HTTP 管理接口（待真机验证）。
- 每次修改需验证家长密码；同一 Host 进程 60 秒内最多 5 次失败，密码不存储在客户端。
- 年龄段、学习目标及教学方式；旧版策略自动迁移到 v2。
- 可选允许时段和每日模型运行分钟预算；Host pre-step 拦截，未初始化/损坏策略拒绝新步骤。
- 本地按日模型运行时长、尝试次数和拦截计数，不记录聊天或工具参数。
- 单元测试及 Windows/macOS/Linux CI。

## 安装与本地开发

需要 Node.js 22+，无需额外运行依赖：

```sh
npm test
npm run pack:check
npm run parent -- init
npm run parent -- status
npm run parent -- set student middle false
npm pack
```

首次初始化需在家长可信终端输入至少 10 位密码。密码通过隐藏 TTY 输入；非交互环境从 stdin 读取。不要把密码写进命令行参数或环境变量。

## 安装到 DSH 测试 Profile

先创建独立测试 Profile，不要安装到日常使用的 Profile。将 `npm pack` 生成的 tgz 安装：

```sh
dsh plugin --profile guard-test add ./dsh-guard-0.1.0-preview.3.tgz
dsh --profile guard-test --dump-config
dsh --profile guard-test
```

从 GitHub 安装也可以使用：

```sh
dsh plugin --profile guard-test add github:david1025/dsh-guard#<commit-sha>
```

请固定 commit SHA。首次安装前应审查源码和 pnpm 构建脚本权限。安装后检查 bundle layer 是否包含 `dsh-guard`，并在测试 Profile 中验证工具调用确实被 Host 拒绝。

## 家长管理页面

可信家长终端初始化后，在测试 Profile 的左侧点击「AI 守护」，配置模式、年级和适龄娱乐策略，每次保存需要输入家长密码。页面不提供初始化、重置密码或关闭工具保护入口。HTTP 接口仅返回策略，不返回密码哈希。当前使用同源请求，尚需验证 Desktop 实际请求 Origin 和 Host 转发行为。

## 重要安全边界

- **工具门禁不是全系统家长控制。** 它只覆盖经过已加载 Host 工具注册表的调用；不能拦截已有后台任务、外部应用、Host 管理 API 或其他绕过门禁的执行通道。
- **学习/娱乐规则目前是提示词。** 它不是语义级强制拦截，不能保证模型永不输出不适宜内容。
- **不能防止有本机管理权限的人绕过。** 同一 OS 用户若能删除配置、停用插件、修改启动参数或直接编辑代码，就可以绕过原型。
- 当前默认拒绝全部 Agent 工具，包括终端、文件、MCP、子 Agent 和 PTC。仅适合隔离测试，不适合直接日常使用。
- 家长审批、儿童/家长 OS 权限隔离、内容审查及系统级防卸载均未实现。密码失败限流仅在单个 Host 进程生效，重启会重置；当前状态文件与上版一样按 OS 用户共享。初始密码必须由家长在可信环境设置。
- 本地状态不包含聊天记录，也不会上传孩子的对话。

详见 [P0 验收计划](docs/acceptance.md)。

## 开发状态

| 模块 | 状态 |
|---|---|
| 核心策略与验证 | 已实现 |
| 家长密码与本地存储 | 已实现 |
| Host 工具门禁适配 | Mock 测试通过，待真机验收 |
| 左侧菜单与家长界面 | 已实现，待真机验收 |
| Host 密码验证及策略 API | 已实现，待真机验收 |
| 内容安全审查 | 待开发 |
| 时间管理与报告 | 单 Host 的新步骤准入及按日统计原型，待真机验收 |
| 防绕过与系统级保护 | 待设计及验收 |

## License

MIT

## 时间控制边界

每日预算统计 Host assistant-stream start 到 end 的并集时长，并非屏幕使用时间；阅读、输入、模型请求准备时间不计入。时段及预算只在 agent/pre-step 检查，不会中止当前流或该步骤的重试；可能超出预算。默认均关闭。统计保存在 state.json.usage，按本机日期滚动，不存聊天内容、模型名称、工具名称、参数。正常结束及刷新时保存，异常退出可能少计；同一状态路径仅支持单 Host，多个 Host 不应共享此统计文件。若统计损坏，启用预算时拒绝新步骤。时段或预算限制会阻断所有新步骤，包括紧急求助，因此仍不得用于真实儿童环境，需先设计独立安全求助渠道。工具白名单暂不开放，等待原生/PTC/MCP/子 Agent 等路径的实机验证。
