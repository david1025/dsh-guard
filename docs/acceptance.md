# P0 验收计划

1. 锁定实际 Harness 版本；验证 bundle 加载、Host 注入和工具门禁回调返回值。
2. 使用独立测试 profile 验证原生与 PTC 工具调用、MCP、子 Agent、工作流、定时任务等路径；未知工具默认拒绝。测试卸载、切换 preset、切换项目、恢复会话及 Host 重启。
3. 设计受保护的家长管理 RPC，必须在 Host 端鉴权，禁止通过 Agent 工具及普通客户端调用变更策略。验证尝试次数限制、恢复方式、凭据及文件 ACL；确保不会暴露密码或哈希。
4. 基于目标版本的 Client Modules/Slots 注册「AI 守护」导航和页面。不得把前端隐藏作为权限控制。
5. 学习策略与内容识别分离；验证正常学习、求助、健康及安全教育不被误拦截。测量提示词绕过及输出审查限制。
6. 设计真实活跃时间统计及 Host 端到期限制、后台任务处理。未完成之前不宣称具备时间控制。
7. Windows/macOS 真机端到端测试、失败关闭和安装/卸载保护验证。未经验收不得发布为儿童保护产品。

## 当前边界

当前 preview 只在 DSH 工具注册表门禁上拒绝工具，并注入学习提示词。它不限制模型的纯文本输出，也不能阻止操作系统管理员卸载插件、修改配置或从其他程序执行命令。家长审批和系统级防绕过尚未实现。当前时间控制仅限新步骤；测试跨午夜、重启、并发流、时钟回拨、损坏状态、同一目录多 Host 冲突、当前流与重试超时以及安全求助渠道。前端及 Host HTTP 策略接口已实现，须实测桌面环境、Origin 校验、请求日志不记录密码、限流、跨 profile 影响和停用插件后行为。

## 官方依据

- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/system-prompt/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md

## preview.4 安全回归

- 验证重启、CLI 与 HTTP 共用限流；时钟回拨不得提前解锁。
- 两个页面持有相同 revision 时仅第一次保存成功；锁冲突拒绝写入，异常遗留锁需要可信恢复。
- 旧策略升级 v3，旧版 HTTP 写入拒绝；固定场景开关不接受任意提示词。
- 静态求助提示不依赖模型，但不是紧急服务；仍需安全求助渠道和真机验证。
- 分类只展示默认拒绝边界，工具白名单与内容分类器均未开放。
