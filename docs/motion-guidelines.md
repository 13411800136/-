# 动效规范与应用记录

本项目的动效实现参考了 GitHub 上的开源 agent skill：

- **仓库**：<https://github.com/kylezantos/design-motion-principles>
- **版本**：commit `4a9ca87`（2026-05-30 最后代码更新；MIT License，约 1.7k stars）
- **选择原因**：它不是一套固定动画库，而是按产品类型给权重、按交互频率决定“该不该动”的判断框架；对 SaaS/工厂管理后台最合适。

## 1. 本项目的权重

按 skill 的 Context-to-Perspective Mapping：

| 维度 | 结论 |
| --- | --- |
| 项目类型 | SaaS / 生产力工具（工厂业务协同后台） |
| 主权重 | **Emil Kowalski**：克制、速度、目的性；高频操作不动画 |
| 次权重 | **Jakub Krehel**：生产级细腻度，200–500ms 的平滑过渡 |
| 不采用 | Jhey Tompkins 的 playful 实验性动效，不适合生产系统 |

## 2. 频率门（Frequency Gate）

| 交互 | 频率 | 处理 |
| --- | --- | --- |
| 页面切换 | 中低频 | 220ms 轻位移 + 轻微失焦入场 |
| 打开弹窗 | 低频 | 190ms 轻微缩放入场 |
| 打开账号菜单 | 低频 | 140ms 从触发器方向展开 |
| 看板图表首次出现 | 低频 | 620ms 折线绘制 + 面积淡入 |
| 表格行悬停、按钮悬停、键盘操作 | 高频 | **不加新动画**，保持即时反馈 |
| 图表鼠标跟踪 | 高频 | 不用 CSS transition，改为 requestAnimationFrame 直接更新，避免延迟 |

## 3. 已应用的具体动效

| 位置 | 实现 | 文件 |
| --- | --- | --- |
| 页面进入 | 透明度 + 8px 位移 + 2px 失焦，220ms `cubic-bezier(0.22,1,0.36,1)` | `styles/motion.css` |
| 弹窗 | 190ms 淡入 + 10px 上移 + 0.985 缩放 | `styles/motion.css` |
| 账号菜单 | 140ms 从右上角展开 | `styles/motion.css` |
| 销售趋势折线 | 620ms SVG `stroke-dashoffset` 绘制；面积 480ms 淡入 | `styles/motion.css`、`components/DashboardCharts.tsx` |
| 销售趋势跟踪 | pointermove + rAF 合并到每帧；竖向参考线、提示框连续跟随鼠标，不吸附到数据点；HTML 提示框保证可读字号 | `components/DashboardCharts.tsx`、`styles/motion.css` |
| 图表键盘操作 | 聚焦后左右方向键切换月份，提示框使用 `aria-live` | `components/DashboardCharts.tsx` |

## 4. 可访问性与性能

- **prefers-reduced-motion**：页面、弹窗、菜单、图表折线、面积、提示框动画全部关闭，只保留最终状态；
- 动画只使用 `transform / opacity / filter`（SVG 折线绘制使用 `stroke-dashoffset`，不触发布局）；
- 没有引入 Framer Motion / GSAP 等运行时依赖，沿用项目手写 CSS，避免打包体积和低端平板负担；
- 图表提示框用 rAF 节流，指针每帧最多更新一次，避免 React 高频重渲染；
- 未使用连续循环动画、视差或装饰性粒子。

## 5. 刻意不做的动效

- 表格行进入/排序动画：高频操作，会拖慢阅读；
- 按钮点击以外的新动效：已有 `active` 按压反馈，足够；
- 全局加载骨架动效：保持现有静态 LoadingState；
- 背景动画/粒子：生产系统不需要，且容易分散注意力。

## 6. 维护约定

- 新增动画前先过一遍频率门：高频交互默认不动；
- 动效时长窗口：功能性反馈 140–220ms，图表入场 400–700ms；
- 一律加 `prefers-reduced-motion` 分支；
- 不允许用 `top/left/width/height` 做动画；
- 新增图表交互时，提示框定位用 rAF，不要给定位属性加 CSS transition（会滞后于鼠标）。