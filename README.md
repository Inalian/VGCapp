# 冠军对战助手 · VGCapp

面向宝可梦双打与单打的中文对战工具，提供伤害计算、图鉴、冠军速度线和使用率查询。支持《宝可梦 冠军》和 Gen 9，全国图鉴可用于自由计算。

## 数据和引擎可在应用内更新

伤害与速度共用 **Smogon `@smogon/calc`**。赛制、图鉴、招式池、使用率和译名由下方的上游项目提供。应用附带一份离线快照和计算引擎，联网后可在「设置 → 数据更新」逐项更新或更新全部数据。

赛制、图鉴、统计和兼容的引擎版本可以**直接在应用内同步，无需重新安装 App**。同步后会保留可用的本地数据，离线仍可查询和计算。应用功能或上游接口发生不兼容变更时，需要更新应用。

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

在 Windows 构建 Android APK 可运行 `./scripts/android.ps1`，需要 JDK、Android SDK 35 和安装了 Pillow 的 Python。

## 数据来源与致谢

- 赛制、图鉴和招式池来自 [Pokémon Showdown](https://github.com/smogon/pokemon-showdown)。
- 伤害和速度计算引擎来自 [Smogon Damage Calculator](https://github.com/smogon/damage-calc)。
- 月度天梯数据由 [Smogon Usage Stats](https://github.com/smogon/usage-stats) 生成，应用从 [Smogon Stats](https://www.smogon.com/stats/) 同步。
- 冠军实机排位数据通过 [Champions Battle Data API](https://championsbattledata.com/) 同步，源码见 [Pokémon Champions Battle Data](https://github.com/Gheist23/pokemonbattledata)。
- 补充译名和游戏说明来自 [PokéAPI](https://github.com/PokeAPI/pokeapi)，属性图标来自 [PokéAPI Sprites](https://github.com/PokeAPI/sprites)。
- 精灵球启动图标素材原作者为 TamarinFrog。
