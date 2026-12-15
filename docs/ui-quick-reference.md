# UI改进快速参考

> 后续修订：登录页样式文件已由 `login-v2.css` 替换为 `login-auth.css`，类名与变量随之变化，详见 [登录页重设计](login-redesign.md)。

## 新增样式文件

### 1. login-v2.css
**用途**: 登录页新设计  
**主要类**:
- `.login-page-v2` - 整页容器
- `.login-card-v2` - 居中卡片
- `.login-form-v2` - 表单容器
- `.demo-accounts-grid` - 演示账号网格

### 2. ui-enhancements.css
**用途**: 通用UI增强  
**覆盖内容**:
- 表单输入框统一(46px高度)
- 按钮层级(primary/secondary/ghost/danger)
- 状态标签对比度
- 表格行高优化
- 空状态/错误状态改进
- 移动端响应式(@media)
- 辅助功能(focus-visible)

### 3. sidebar-enhancements.css
**用途**: 侧边栏导航优化  
**覆盖内容**:
- 导航项间距
- 激活状态增强
- 移动端抽屉式菜单
- 滚动条美化

## CSS变量快速查询

```css
/* 主色调 */
--accent: #d95f2b;        /* 安全橙 */
--teal: #1f6f5c;          /* 墨绿 */
--danger: #a83a2e;        /* 危险红 */

/* 文字色 */
--ink: #14211d;           /* 主标题 */
--ink-2: #1f362c;         /* 次标题 */
--text: #3f534a;          /* 正文 */
--muted: #68796e;         /* 辅助 */
--faint: #8d998f;         /* 淡文字 */

/* 背景色 */
--paper: #f4efe3;         /* 纸质背景 */
--card: #faf8f1;          /* 卡片背景 */
--paper-2: #ebe6d7;       /* 二级背景 */

/* 状态色 */
--success: #1f5235;       /* 成功 */
--warning: #8a641f;       /* 警告 */
--error: #a83a2e;         /* 错误 */

/* 边框 */
--line: #ddd5c7;          /* 普通边框 */
--line-strong: #cdc4ae;   /* 强边框 */

/* 圆角 */
--radius-sm: 4px;
--radius-md: 8px;
--radius-lg: 12px;
```

## 响应式断点

```css
/* 窄屏手机 */
@media (max-width: 480px) { }

/* 移动端 */
@media (max-width: 768px) { }

/* 平板 */
@media (min-width: 769px) and (max-width: 1024px) { }

/* 移动端+平板(侧边栏折叠) */
@media (max-width: 1024px) { }

/* 桌面 */
@media (min-width: 1025px) { }
```

## 常用组件样式

### 按钮
```tsx
<Button variant="primary" size="lg">主要操作</Button>
<Button variant="secondary" size="md">次要操作</Button>
<Button variant="ghost" size="sm">文本按钮</Button>
<Button variant="danger">删除</Button>
```

### 表单字段
```tsx
<Field label="客户名称" required error={errors.name}>
  <TextInput placeholder="请输入客户名称" />
</Field>
```

### 状态标签
```tsx
<StatusPill status="COMPLETED" label="已完成" tone="green" />
<StatusPill status="PENDING" label="待处理" tone="amber" />
```

### 空状态
```tsx
<EmptyState
  icon={<Inbox size={28} />}
  title="暂无订单"
  description="创建第一个订单开始使用"
  action={<Button>创建订单</Button>}
/>
```

### 错误状态
```tsx
<ErrorState error={error} onRetry={reload} />
```

## 测试检查点

### 桌面(1440×900)
- [ ] 登录页居中显示
- [ ] 侧边栏完整显示
- [ ] 表格所有列可见
- [ ] 模态框居中不超出

### 平板(1024×768)
- [ ] 侧边栏收窄但可见
- [ ] 表格可横向滚动
- [ ] 按钮不拥挤
- [ ] 表单字段对齐

### 移动(390×844)
- [ ] 登录页单列布局
- [ ] 侧边栏折叠为抽屉
- [ ] 表格横滚+提示
- [ ] 按钮触摸区域≥44px
- [ ] 模态框全高可滚动

### 键盘导航
- [ ] Tab键可遍历所有交互元素
- [ ] Enter激活按钮
- [ ] Esc关闭模态框
- [ ] Focus状态清晰可见

### 颜色对比度
- [ ] 标题与背景对比度≥4.5:1
- [ ] 正文与背景对比度≥4.5:1
- [ ] 状态标签可读
- [ ] 链接颜色可辨识

## 常见问题

### Q: 输入框高度不一致？
A: 检查是否引入了`ui-enhancements.css`，确保`.input`基类高度46px。

### Q: 侧边栏在移动端不折叠？
A: 确保引入了`sidebar-enhancements.css`，检查`.sidebar.is-open`类是否正确切换。

### Q: 状态标签颜色太淡？
A: 新样式已增强对比度，检查是否使用了正确的`tone-*`类。

### Q: 表格在窄屏被截断？
A: 确保表格外层有`.table-wrap`容器，它会自动启用横向滚动。

### Q: 按钮hover没反馈？
A: 检查按钮是否有`:disabled`状态，禁用状态不会有hover效果。

## 维护建议

1. **新增颜色时**: 优先使用CSS变量，避免硬编码
2. **新增组件时**: 参考`ui.tsx`中的基础组件
3. **修改样式时**: 优先在增强文件中覆盖，避免直接修改global.css
4. **测试时**: 至少在桌面、平板、移动三种尺寸验证
5. **提交前**: 运行`npm run build`确保无CSS错误

## 相关文档

- [完整改进报告](./ui-implementation-report.md)
- [改进建议与检查清单](./ui-improvements.md)
- [任务书要求](../考核文件/01_考核任务书.md)
- [验收规范](../考核文件/04_测试验收与交付规范.md)
