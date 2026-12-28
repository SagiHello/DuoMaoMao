# Android 版躲猫猫

应用标识为 `io.github.sagihello.duomaomao`，最低系统为 Android 8.0（API 26），编译和目标平台为 API 36。APK 使用系统 WebView 渲染内置的游戏资源，需要设备支持 WebGL。应用仅声明联网权限。

## 从源码构建

在 macOS 或 Linux 上准备 Node.js 24、JDK 17、Android SDK Platform 36、Build Tools 36.0.0、zip 和 unzip。设置 `JAVA_HOME` 和 `ANDROID_HOME`，然后在仓库根目录执行以下命令。

```sh
npm ci
npm test
npm run build:apk -- --init-key
```

`--init-key` 只用于首次建立自己的签名身份。默认签名目录是项目根目录下的 `.android-signing/`，可通过 `DUOMAO_SIGNING_DIR` 指定其他受保护的目录。请私下备份完整签名目录，切勿把里面的文件提交到代码仓库或上传到 Releases。

后续打包复用原签名文件，更新 `AndroidManifest.xml` 的 `versionCode` 和 `versionName` 后运行 `npm run build:apk`。已安装的应用需要使用相同签名进行覆盖更新。自行构建时使用新签名无法直接覆盖官方安装包。

构建会生成 `release/DuoMaoMao-<版本>.apk` 和对应的 `.sha256` 文件。脚本使用 aapt2 编译资源、D8 生成字节码、zipalign 对齐并通过 apksigner 签名和验签，最后检查包内资源清单与联机地址。

## 联机与离线

安装包从本地资源载入菜单、场景和脚本。应用只接受来自项目网址的六位房间号，外部传入的网址不会被直接载入。游戏与 GitHub Pages 共用访问来源，仅房间请求会转发到现有 HTTPS 服务。更换部署域名时请同步修改游戏客户端、服务端允许的来源、Android 清单和原生资源路由。
