# VGCapp 工作区持久化规则

## 1. 沟通与项目原则
- **沟通语言**：始终使用中文与用户沟通。
- **数据同步架构原则**：从多个远程仓库同步宝可梦、使用率和伤害计算引擎等数据，严格避免在本地维护特殊判断或硬编码映射逻辑，确保上游远程仓库新增内容能够直接导入 App，无需额外适配或更新应用。

## 2. 改动后自动构建与 adb 安装
- 每次完成代码修改后，都要执行构建：
  - 使用 Vite 进行 Web 生产构建（`vite build`）。
  - 使用 `./scripts/android.ps1` 构建 Android APK（先设置 `$env:JAVA_HOME = 'C:\Project\pinyin\tools\jdk\jdk-17.0.20+8'`，并将 `C:\Users\CSG\.workbuddy\binaries\node\versions\22.22.2-6` 与 `C:\Users\CSG\.conda\envs\py313` 置入 `PATH` 前部，传入 `-Sdk 'C:\Project\pinyin\tools\android-sdk' -OutFile 'build\vgc-companion-debug.apk'`）。
- APK 构建完成后，尝试使用 `adb` 为用户手机安装（覆盖有线 USB 与无线 TCP/IP 设备）：
  - 查询 `adb devices` 中所有状态为 `device` 的已连接设备，对每个设备**只执行一次** `adb -s <serial> install -r <apk>`。
  - **只执行一次，不要思考、排查或重试**；若无法构建 APK 或无法安装就直接跳过并简明告知结果。

## 3. 新需求前推送上一版修改
- 每当用户提出新的需求时，先将上一版的修改结果提交（`git add` / `git commit`）并推送（`git push origin main`）到 GitHub，然后再开始处理新需求。

## 4. 本机工具路径参考
- `node`: `C:\Users\CSG\.workbuddy\binaries\node\versions\22.22.2-6\node.exe`
- `npm`: `C:\Users\CSG\.workbuddy\binaries\node\versions\22.22.2-6\npm.cmd`
- `git`: `C:\Users\CSG\AppData\Local\Programs\WorkBuddy\resources\vendor\PortableGit\cmd\git.exe`
- `adb`: `C:\Users\CSG\AppData\Local\Microsoft\WinGet\Packages\Genymobile.scrcpy_Microsoft.Winget.Source_8wekyb3d8bbwe\scrcpy-win64-v4.0\adb.exe`
- `JAVA_HOME` (JDK 17): `C:\Project\pinyin\tools\jdk\jdk-17.0.20+8`
- `Android SDK`: `C:\Project\pinyin\tools\android-sdk`
- `python` (含 Pillow，Conda `py313`): `C:\Users\CSG\.conda\envs\py313\python.exe`
