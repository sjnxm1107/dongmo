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

**2026-12-08 补**：headless 其实能用，之前是调用方式不对。

- 用 `Start-Process … -Wait -NoNewWindow` 调 msedge（直接 `& $edge` 会立刻返回，什么都不生成）。
- `--window-size` 会被浏览器最小宽度卡在 500 左右，截不出 390 宽的手机图；要真实手机视口得走 CDP：`--remote-debugging-port=9222` + `Emulation.setDeviceMetricsOverride` 再 `Page.captureScreenshot`。
- 脚本：`tools/dev-shot.js`（截图）、`tools/dev-check.js`（在真实页面里跑交互自检）。

## D-06 UI 可替换性约束（本版强制）

后期要美化界面并做手机端，所以代码层面：

1. **数据与视图分离**：`store.js` 只管数据，页面只负责「从 store 读 → 渲染 → 事件回写 store」，页面里不出现业务规则。
2. **模板集中**：每个页面把 HTML 片段写在同文件的 `tpl.*` 函数里，不散落在事件回调中。换皮只改 `tpl.*` 和 `app.css`。
3. **样式不外移进 JS**：JS 里只允许出现「动态数值」（如网格行号、进度条宽度百分比），不允许写颜色、字号、间距等皮肤属性。
4. **类名走 BEM**（`.card`、`.card__title`、`.card--done`），皮肤全部落在 CSS 变量上。
5. **页面模块统一接口**：`DM.page.xxx = { mount(root), render(), unmount() }`，路由只认识这三个方法。
6. **图标集中**：`DM.ui.icon(name)` 返回 SVG 字符串，换图标只改这一处。
7. **响应式先行**：三档宽度（1100 / 900 / 700）在每页都处理，手机端将来在此基础上加交互，不重写布局。

## D-07 更新用一份清单，不用各家平台自己的机制

- 日期：2026-12-08
- 背景：电脑版、手机版、网页版三套更新方式互不相干；Stackbricks 那套（manifest + 稳定/测试渠道 + 强制更新线 + 带进度下载）思路是对的，但它是 Kotlin/Gradle 库，塞不进这个手搓的 WebView 壳。
- 决定：照它的协议在 JS 里重写一套轻量的。
  - `manifest.json` / `manifest.js`：`manifestVersion`、`channels.stable|test`、`versionCode`、`notes`、`web`、`apk`、`forceInstallLessVersion`。
  - 客户端 `js/update.js`：多源回退、渠道、强制线，安装动作按端分派（Android → `AndroidApk.install`；桌面 → `pywebview.api.download_update`；网页 → 刷新）。
  - 服务端 `tools/publish.ps1` 生成，`-ForceBelow` 设强制线。
- versionCode 公式 `major*10000000 + minor*100000 + patch*100`：旧规则「去点号乘 100」会让 1.18.0（118000）比 1.17.12（1171200）小，更新判定永远为假。

## D-08 删除用「删除记录」，不靠整份覆盖

- 日期：2026-12-08
- 问题：同步推送前会先拉云端合并，刚删掉的条目会被云端那份加回来；两台设备各导入过一次课表，同一门课两条 id，合并后越同步越多。
- 决定：
  - `store.removeById/restoreById` 统一删改，删除时写 `deleted` 板块（`{ 板块: { id: 时间 } }`，保留 120 天）。
  - 合并时先应用远端删除记录，再按 id +「课程业务指纹」补；指纹只认课名/老师/地点/星期/节次，周次有交集才算重复（周次完全不重叠是两段安排，都留）。
  - 只补本地没有的，不覆盖本地改动。
- 代价：数据格式多一个 `deleted` 板块。老备份没有它，整份替换时按「没有删除记录」处理。

## D-09 上线放腾讯云 COS + 云函数

- 日期：2026-12-08
- 背景：Netlify 免费额度（改成 credit 计费）用完后直接锁死部署，试过 Cloudflare Pages，国内首访 10 秒，太慢。
- 决定：
  - 静态站、`manifest.json`、APK、网页包都放 **COS**（广州，公有读）；`tools/deploy-cos.py` 上传。
  - 云同步用 **SCF 云函数 + 函数 URL** 暴露 HTTP。API 网关 2025-06-30 停服，官方替代就是函数 URL（`CreateTrigger` + `Type=http`）。
  - 同步数据存同一个 COS 桶的 `sync/<sha256(口令)>.json`，函数里用环境变量里的密钥自己签 COS 请求，不引第三方依赖。
- 坑：
  - SCF 建函数要求先有服务角色 `SCF_QcsRole`，而且这个角色还得挂 `QcloudCLSFullAccess`，否则创建失败（报 "CLS service is unregistered"）。
  - `CreateFunction` 后要等状态变成 `Active` 才能改配置，否则报 `Updating` 冲突。
  - 账号没开通过 CLS 时，先 `CreateLogset` 触发开通。
- 回退：老数据第一次在新地址拉不到时，`sync.js` 会自动去 Netlify 旧接口捞一次再推上来。
