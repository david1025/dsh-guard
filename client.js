window.__ModuleLoader__.load({
  id: 'dsh-guard',
  factory(require) {
    const { createElement: h, useEffect, useState, useRef } = require('react');
    const PANEL = 'dsh-guard';
    const endpoint = 'api/dsh-guard/policy';
    const labels = { AUTH_FAILED: '家长密码错误', TRY_LATER: '尝试次数过多，请稍后重试',
      SETUP_REQUIRED: '请先在可信家长终端完成初始化', ORIGIN_DENIED: '请求来源不受信任',
      INVALID_POLICY: '策略配置无效', TOOL_CATALOG_UNAVAILABLE: 'Host 工具目录尚不可用，请刷新后重试', TOOL_CATALOG_CHANGED: '工具目录已变化，请刷新并重新审核', TOOL_CATALOG_AMBIGUOUS: '存在重名工具，无法授权', STALE_POLICY: '其他页面已修改策略，请刷新后重新编辑', UPDATE_FAILED: '保存失败，请检查本地状态' };
    const border = '1px solid var(--ds-color-border, #d5d9df)';
    const section = { border, borderRadius: 12, padding: 20, display: 'grid', gap: 12 };
    const field = { display: 'grid', gap: 6, fontSize: 14 };
    const inputStyle = { font: 'inherit', padding: '8px 10px', border, borderRadius: 6,
      background: 'var(--ds-color-surface, transparent)', color: 'inherit' };
    const button = { ...inputStyle, cursor: 'pointer' };
    function Icon() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z' }),
        h('path', { d: 'm9 12 2 2 4-4' }));
    }
    async function request(options = {}) {
      const res = await fetch(new URL(endpoint, document.baseURI), {
        cache: 'no-store', credentials: 'same-origin', ...options,
      });
      const result = await res.json().catch(() => null);
      if (!res.ok || !result) throw new Error(labels[result?.error] || '无法连接守护服务（' + res.status + '）');
      return result;
    }
    function Page({ onBack }) {
      const [snapshot, setSnapshot] = useState(null);
      const [draft, setDraft] = useState(null);
      const [revision, setRevision] = useState(0);
      const [busy, setBusy] = useState(false);
      const [message, setMessage] = useState('');
      const [error, setError] = useState('');
      const password = useRef(null);
      const write = useRef(null);
      useEffect(() => () => write.current?.abort(), []);
      useEffect(() => {
        const controller = new AbortController();
        setError(''); setSnapshot(null); setDraft(null);
        request({ signal: controller.signal }).then(value => {
          if (controller.signal.aborted) return;
          setSnapshot(value); setDraft(value.policy);
        }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
        return () => controller.abort();
      }, [revision]);
      async function save(event) {
        event.preventDefault();
        if (write.current || !draft) return;
        const controller = new AbortController();
        write.current = controller;
        const value = password.current.value;
        password.current.value = '';
        setBusy(true); setError(''); setMessage('');
        try {
          const data = await request({ method: 'POST', signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: value, policy: draft, expectedRevision: snapshot.revision }) });
          if (!controller.signal.aborted) {
            setSnapshot(data); setDraft(data.policy); setMessage('策略已保存，下次模型请求生效。');
          }
        } catch (err) { if (!controller.signal.aborted) setError(err.message); }
        finally { write.current = null; if (!controller.signal.aborted) setBusy(false); }
      }
      function select(title, key, values) {
        return h('label', { style: field }, title,
          h('select', { value: draft[key], style: inputStyle, disabled: busy,
            onChange: e => setDraft(old => ({ ...old, [key]: e.target.value })) },
            values.map(([v, label]) => h('option', { key: v, value: v }, label))));
      }
      return h('main', { 'aria-label': 'AI 守护', style: { height: '100%', overflowY: 'auto', boxSizing: 'border-box',
        padding: 'calc(var(--dsh-frame-top-clearance, 48px) + 20px) clamp(16px, 4vw, 48px) 32px' } },
        h('div', { style: { maxWidth: 850, margin: 'auto', display: 'grid', gap: 18 } },
          h('header', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
            h(Icon), h('h1', { style: { margin: 0, flex: 1, fontSize: 24 } }, 'AI 守护'),
            h('button', { type: 'button', style: button, disabled: busy, onClick: () => { setMessage(''); setRevision(n => n + 1); } }, '刷新'),
            h('button', { type: 'button', style: button, onClick: onBack }, '返回会话')),
          h('p', { style: { margin: 0 } }, '让 AI 帮助孩子思考，而不是替孩子思考。'),
          h('section', { style: section },
            h('strong', null, '开发预览 · 尚未完成真实安全验收'),
            h('span', null, snapshot ? '未获家长批准的工具默认拒绝；授权绑定当前 Host 的工具定义' : '守护状态尚未确认'),
            h('span', null, '安全规则属于模型行为指导，不是内容审核器；工具授权需家长逐项确认；系统级防卸载尚未实现。')),
          h('section', { style: section },
            h('h2', { style: { fontSize: 18, margin: 0 } }, '安全求助'),
            h('span', null, '如果你遇到危险、欺凌或身体不适，可以直接联系信任的成年人、老师或监护人。遇到紧急危险，请联系当地紧急服务。'),
            h('small', null, '该提示不依赖模型预算；本插件不会自动联系他人或提供在线紧急服务。')),
          h('section', { style: section },
            h('h2', { style: { fontSize: 18, margin: 0 } }, '工具权限白名单'),
            h('span', null, '所有工具默认拒绝。家长只能从当前 Host 实际注册的工具中逐项授权。'),
            snapshot?.toolCatalog?.available
              ? (snapshot.toolCatalog.tools.length > 0
                ? h('div', { style: { display: 'grid', gap: 10, maxHeight: 320, overflowY: 'auto' } },
                    ...snapshot.toolCatalog.tools.map(tool => {
                      const checked = draft?.allowedTools?.includes(tool.name) ?? false;
                      return h('label', { key: tool.name, style: { display: 'grid', gridTemplateColumns: '20px 1fr', gap: 8, alignItems: 'start' } },
                        h('input', { type: 'checkbox', checked, disabled: busy,
                          onChange: e => setDraft(old => ({ ...old, allowedTools: e.target.checked
                            ? [...new Set([...old.allowedTools, tool.name])].sort()
                            : old.allowedTools.filter(name => name !== tool.name) })) }),
                        h('span', { style: { display: 'grid', gap: 3, minWidth: 0 } },
                          h('strong', { style: { overflowWrap: 'anywhere' } }, tool.name),
                          h('small', { style: { opacity: 0.75 } }, tool.description || '该工具没有描述，不建议授权')));
                    }))
                : h('p', null, '当前没有可授权工具。'))
              : h('p', null, 'Host 工具目录尚不可用，请刷新页面；目录不可用时不能新增授权。'),
            h('small', null, '每次保存需重新输入家长密码。授权绑定本次 Host 进程中的精确工具定义；Host 重启或工具目录变化后会自动撤销，需重新审核。PTC 的 run_code 是 Harness 保留入口，本预览版始终拒绝 PTC；Agent 级动态工具也不在此全局目录中授权。不要授权来源不明或描述不清的工具。'),
            h('small', null, '当前生效授权：' + (snapshot?.activeToolNames?.length ?? 0) + ' 项；若目录变更，请刷新查看。')),
          snapshot?.usage ? h('section', { style: section },
            h('h2', { style: { fontSize: 18, margin: 0 } }, '今日使用概览'),
            h('span', null, '统计日期：' + snapshot.usage.day),
            h('span', null, '模型运行时间：' + (snapshot.usage.modelMs / 60000).toFixed(1) + ' 分钟（不含阅读与思考时间）'),
            h('span', null, '模型尝试：' + snapshot.usage.attempts + ' 次'),
            h('span', null, '工具拦截：' + snapshot.usage.deniedTools + ' 次 · 步骤拦截：' + snapshot.usage.deniedSteps + ' 次'),
            h('span', null, snapshot.usage.healthy ? '本地统计可用' : '统计不可用：已启用的每日预算将拒绝新步骤'),
            h('span', null, snapshot.timeHookAvailable ? 'Host 已尝试注册时间钩子，待真机验证' : '时间钩子不可用')) : null,
          error ? h('p', { role: 'alert', style: { color: '#b45309' } }, error) : null,
          message ? h('p', { role: 'status' }, message) : null,
          !snapshot && !error ? h('p', { role: 'status' }, '正在读取守护状态…') : null,
          snapshot?.state === 'uninitialized' ? h('section', { style: section },
            h('strong', null, '尚未设置家长密码'),
            h('p', null, '请家长在可信终端运行 npm run parent -- init。此页面不能初始化或重置密码。')) : null,
          snapshot?.state === 'unavailable' ? h('section', { style: section },
            h('strong', null, '本地策略不可读取'), h('p', null, '请由家长检查本地配置。页面不提供重置入口。')) : null,
          draft ? h('form', { style: section, onSubmit: save },
            h('h2', { style: { fontSize: 18, margin: 0 } }, '家长策略'),
            select('使用模式', 'mode', [['child', '儿童模式'], ['student', '学生模式']]),
            select('学习阶段', 'stage', [['primary', '小学'], ['middle', '初中'], ['high', '高中']]),
            select('年龄段', 'ageBand', [['unspecified', '未设置'], ['6-8', '6–8岁'], ['9-11', '9–11岁'], ['12-15', '12–15岁'], ['16-17', '16–17岁']]),
            select('学习目标', 'goal', [['schoolwork', '学科辅导'], ['exploration', '科普探索'], ['coding', '编程学习'], ['language', '语言学习']]),
            select('教学方式', 'learningStyle', [['guided', '启发式'], ['stepwise', '分步提示'], ['explain', '完整知识讲解']]),
            h('label', { style: field }, '每日模型运行预算（分钟，0 表示不限制）',
              h('input', { type: 'number', min: 0, max: 720, step: 1, required: true, style: inputStyle, disabled: busy,
                value: draft.dailyModelMinutes, onChange: e => setDraft(old => ({ ...old, dailyModelMinutes: Number(e.target.value) })) })),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('input', { type: 'checkbox', checked: draft.scheduleEnabled, disabled: busy,
                onChange: e => setDraft(old => ({ ...old, scheduleEnabled: e.target.checked })) }), '启用每日允许时段（本机时间）'),
            ...[['start', '允许开始'], ['end', '允许结束']].map(([key, label]) =>
              h('label', { key, style: field }, label, h('input', { type: 'time', value: draft[key], style: inputStyle,
                required: true, disabled: busy, onChange: e => setDraft(old => ({ ...old, [key]: e.target.value })) }))),
            h('small', null, '允许跨午夜时段。时间限制启用后会拦截所有新模型步骤，包括求助；预览版不应用于真实儿童环境。'),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('input', { type: 'checkbox', checked: draft.entertainment, disabled: busy,
                onChange: e => setDraft(old => ({ ...old, entertainment: e.target.checked })) }), '允许适龄创意娱乐'),
            h('h3', { style: { fontSize: 15, margin: 0 } }, '使用场景（提示词引导）'),
            ...[['creativeWriting','适龄创意写作'], ['codingProjects','教育性编程项目'], ['gameDiscussion','适龄游戏知识讨论（需同时允许娱乐）']].map(([key,label]) =>
              h('label', { key, style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('input', { type: 'checkbox', checked: draft[key], disabled: busy,
                  onChange: e => setDraft(old => ({ ...old, [key]: e.target.checked })) }), label)),
            h('small', null, '明确的安全求助可绕过时间预算获得一次模型回应，但不能调用未授权工具；这不是内容分类器。'),
            h('label', { style: field }, '家长密码（每次保存都需验证）',
              h('input', { ref: password, type: 'password', autoComplete: 'current-password',
                required: true, maxLength: 256, disabled: busy, style: inputStyle })),
            h('button', { type: 'submit', disabled: busy, style: { ...button, fontWeight: 600 } },
              busy ? '正在保存…' : '验证并保存')) : null));
    }
    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        const main = ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL, inject: () => ({ onBack: () => ctx.layout.selectPanel(null) }),
        }, Page));
        const sidebar = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL, order: 25, label: 'AI 守护',
        }, Icon));
        ctx.effect(() => () => {
          sidebar(); main();
          if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL) ctx.layout.selectPanel(null);
        }, 'dsh-guard: navigation');
      },
    };
  },
});
