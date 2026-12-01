# 冠军对战助手 · VGCapp

面向宝可梦双打与单打的中文对战工具，提供伤害计算、图鉴、冠军速度线和使用率查询。支持《宝可梦 冠军》和 Gen 9，全国图鉴可用于自由计算。

## 数据和引擎可在应用内更新

伤害与速度共用 **Smogon `@smogon/calc`**，赛制、图鉴和招式池来自 **Pokémon Showdown**。使用率和译名由其他上游补充。应用附带一份离线快照和计算引擎，联网后可在「设置 → 数据同步」逐项更新或同步全部，也可开启每周自动检查。

赛制、图鉴、统计和兼容的引擎版本可以**直接在应用内同步，无需重新安装 App**。同步后会保留可用的本地数据，离线仍可查询和计算。应用功能或上游接口发生不兼容变更时，需要更新应用。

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

- [Pokémon Showdown](https://github.com/smogon/pokemon-showdown) 和 [Smogon Damage Calculator](https://github.com/smogon/damage-calc) 提供赛制、图鉴和计算引擎。
- [Smogon Stats](https://www.smogon.com/stats/) 和 [Champions Battle Data](https://championsbattledata.com/) 提供月度天梯统计与冠军实机数据。
- [PokéAPI](https://github.com/PokeAPI/pokeapi) 和 [PokéAPI Sprites](https://github.com/PokeAPI/sprites) 提供补充译名、游戏说明和属性图标。
- 精灵球启动图标素材原作者为 TamarinFrog。
