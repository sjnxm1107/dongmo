# 决策记录

## D-01 存储方案：`file://` 直开 + localStorage（方案 A）

- 日期：2026-12-04
- 验证方式：`_probe.html` 三步实测，浏览器 Edge 158.0.4370.61，地址栏协议 `file://`
  1. 首次打开 → `OK count=1`
  2. 按 F5 刷新 → `OK count=2`
  3. 完全关闭浏览器后重新打开 → `OK count=3`
- 结论：`file://` 页可以正常读写 localStorage，走方案 A，不需要本地 http 服务。
- 探针文件验证后已删除。

## D-02 脚本用传统 `<script>`，不用 ES module

`file://` 下 `<script type="module">` 会被 CORS 拦，改用 IIFE 挂 `window.DM` 的传统脚本。每个文件形如：

```js
(function (root) {
  var DM = root.DM = root.DM || {};
  // ...
})(typeof window !== 'undefined' ? window : globalThis);
```

最后那行让同一份文件能在 Node 里被 require，用于跑单元测试。

## D-03 不在页面里 fetch 本地 JSON

`file://` 下 fetch 一律失败。搬课改成生成 `js/seed.js`（数据写成 JS 变量）；导入备份用 `<input type="file">` + FileReader；导出用 Blob + `<a download>`。

## D-04 节次 12 节

08:00 / 08:55 / 10:00 / 10:55 / 14:00 / 14:55 / 16:00 / 16:55 / 19:00 / 19:55 / 20:50 / 21:45，每节 45 分钟，与课表插件 dsh-timetable 的默认作息一致。

## D-05 无头浏览器不可用于自动验收

`msedge --headless=new` 在本机（158.0.4370.61）上 `--dump-dom` 与 `--screenshot` 都拿不到输出，浏览器指令通道报 `BROWSER_LANE_UNAVAILABLE`。

- 影响：界面验收改为「可见窗口 + 桌面截图 + 页面内自检清单」。
- 不影响产品：用户本来就是用可见窗口打开。

## D-06 UI 可替换性约束（本版强制）

后期要美化界面并做手机端，所以代码层面：

1. **数据与视图分离**：`store.js` 只管数据，页面只负责「从 store 读 → 渲染 → 事件回写 store」，页面里不出现业务规则。
2. **模板集中**：每个页面把 HTML 片段写在同文件的 `tpl.*` 函数里，不散落在事件回调中。换皮只改 `tpl.*` 和 `app.css`。
3. **样式不外移进 JS**：JS 里只允许出现「动态数值」（如网格行号、进度条宽度百分比），不允许写颜色、字号、间距等皮肤属性。
4. **类名走 BEM**（`.card`、`.card__title`、`.card--done`），皮肤全部落在 CSS 变量上。
5. **页面模块统一接口**：`DM.page.xxx = { mount(root), render(), unmount() }`，路由只认识这三个方法。
6. **图标集中**：`DM.ui.icon(name)` 返回 SVG 字符串，换图标只改这一处。
7. **响应式先行**：三档宽度（1100 / 900 / 700）在每页都处理，手机端将来在此基础上加交互，不重写布局。
