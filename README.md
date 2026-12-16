# 冠军对战助手 · VGCapp

面向宝可梦双打与单打的中文对战工具，提供伤害计算、图鉴、冠军速度线和使用率查询。支持《宝可梦 冠军》和 Gen 9，全国图鉴可用于自由计算。

## 数据和引擎可在应用内更新

伤害与速度共用 **Smogon `@smogon/calc`**。赛制、图鉴、招式池、使用率和译名由下方的上游项目提供。应用附带一份离线快照和计算引擎，联网后可在「设置 → 数据更新」逐项更新或更新全部数据。

赛制、图鉴、统计和兼容的引擎版本可以**直接在应用内同步，无需重新安装 App**。同步后会保留可用的本地数据，离线仍可查询和计算。应用功能或上游接口发生不兼容变更时，需要更新应用。

每个数据源可单独选择关闭、每周、每月或「每周，过时每日重试」。最后一项在数据过时、不可用或检查失败时改为每天尝试，恢复正常后回到每周检查。首次启用且从未检查时立即安排检查。时间按本机时区显示，「更新时间」记录数据变更，「最后检查」包括无变化和失败的检查。

Android 会在有网络时调度后台任务，可能使用移动数据，实际执行时间受系统省电策略影响。允许通知后可以在通知栏查看当前数据源和进度。网页版仅在页面可见且联网时发起自动更新。

## 冠军速度线

速度线使用冠军引擎在本地计算。点击「图鉴范围」切换冠军和全国，点击「使用率」切换全部和前 X 名。点击「统计数据」选择来源和单打或双打，无法使用的组合会置灰。全国图鉴只使用冠军规则下的 Showdown 全国图鉴月报。没有可用统计时，仍可查看全部宝可梦的标准配置。

在「设置 → 冠军速度线」分别调整常用门槛。Showdown 默认 20%，按速度点数和性格修正的组合占比筛选。冠军实机默认 40%，按速度点数合计占比筛选，再取使用率前三的性格估算，合并相同的速度修正。标有「点数」的百分比只表示点数占比。

点击「自适应速度配置」开启或关闭，点击右侧齿轮设置速度种族值范围。默认 1–39 零速、40–70 无修、71–89 满速、90 及以上极速。范围可重叠，上限可留空。「常用」独立开关，符合标准档的配置直接显示档名和占比。关闭自适应后恢复原来的手动选择。

## 队伍搜索

双打默认读取 [VGCPastes 公开队伍表](https://docs.google.com/spreadsheets/d/1axlwmzPA49rYkqXh7zHvAtSP-TKbM0ijGYBPRflLSWw/edit) 的 [社区整理数据](https://github.com/pizzacatz/vgcpastes-site)。队伍搜索与实机规则同步，只展示当前赛制。卡片优先显示赛事成绩，缺少名次时从公开帖子或配置说明中识别明确的天梯分或排名，列表用星号标示自报成绩，详情标注“（自报）”。选择多只宝可梦时会保留同时包含它们的队伍。默认按日期从新到旧排列，日期范围按筛选结果计算。按成绩排序时，名次、分数分别排序，缺失成绩的队伍排在最后。点击详情页上的队伍码可直接复制，是否仍有效以游戏为准。

单双打都可以查看 Pokémon Showdown 当前赛制的公开队伍。游客最多 20 支。Android 版从「设置 → Showdown 账号」进入官方页面，登录后点「完成并返回」，队伍查询会申请最近 200 支，实际以接口返回的上限为准。退出时在同一页面点 Log out 后返回。账号会话由应用内 WebView 管理，与外部浏览器分开。助手不读取密码或复制会话凭据。依赖 Google 的登录可能受内嵌浏览器限制。会话查询失败时使用原有游客接口。优先显示同赛制天梯榜上的上传者排名和积分，未上榜时按需查询公开用户资料中的同赛制 Elo。没有可核实数据时显示横线。向下滑动自动加载，拖动右侧滑条可快速定位。队伍详情可直接导入本地，编辑成员配置后解除与原公开队伍的关联。

「队伍管理 → 新增队伍」可新建队伍或粘贴 Showdown 配置文本。通过「队伍搜索」导入的队伍会保存导入时的来源、日期、分享人、赛事或积分，详情页单独展示这些信息。旧队伍仅显示已保存的字段。改名保留关联，修改成员配置后解除关联。

## 界面截图

从左到右依次为图鉴数据、冠军数据、伤害计算器和冠军速度线。

![图鉴数据、冠军数据、伤害计算器和冠军速度线](docs/vgc-screenshots.webp)

## 使用

- **Android**：从 [GitHub Releases](https://github.com/Inalian/VGCapp/releases) 下载 APK。
- **本地 Web**：使用 Node.js 20.19+ 或 22.12+ 执行以下命令，再打开 `http://127.0.0.1:4173`。

```sh
npm ci
npm run build
npm start
```

在 Windows 构建 Android APK 可运行 `./scripts/android.ps1`。设置 `JAVA_HOME` 指向已安装的 JDK，在 SDK 中安装 `platforms;android-35` 和 `build-tools;35.0.0`，并将 Node.js 和安装了 Pillow 的 Python 加入 `PATH`。可用 `ANDROID_HOME` 或 `-Sdk` 指定 SDK。

## 数据来源与致谢

- 赛制、图鉴和招式池来自 [Pokémon Showdown](https://github.com/smogon/pokemon-showdown)。
- 伤害和速度计算引擎来自 [Smogon Damage Calculator](https://github.com/smogon/damage-calc)。
- 月度天梯数据由 [Smogon Usage Stats](https://github.com/smogon/usage-stats) 生成，应用从 [Smogon Stats](https://www.smogon.com/stats/) 同步。
- 冠军实机排位数据通过 [Champions Battle Data API](https://championsbattledata.com/) 同步，源码见 [Pokémon Champions Battle Data](https://github.com/Gheist23/pokemonbattledata)。
- 补充译名和游戏说明来自 [PokéAPI](https://github.com/PokeAPI/pokeapi)，属性图标来自 [PokéAPI Sprites](https://github.com/PokeAPI/sprites)。
- 精灵球启动图标素材原作者为 TamarinFrog。
