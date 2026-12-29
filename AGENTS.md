# 界面规范

- 下拉框的文字左侧、文字与箭头之间、箭头右侧均至少留 8 个逻辑像素。长文本在箭头前截断，保留键盘操作和系统高对比度支持。
- 网页端使用 `apps/web/src/theme.css` 的统一 `select` 样式，局部调整高度时只改 `padding-block`，避免覆盖箭头和水平留白。桌面端使用 `apps/desktop/src/Theme.hpp` 的下拉框组件。
