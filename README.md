# 默识

离线优先的安卓背诵卡片应用：先想，再看答案，左滑忘记、右滑记住。进度保存在本机。当前界面与交互对应 4.5.18。

更完整的用法、卡片记忆机制，以及本仓库与教材的说明，见 [使用说明](使用说明.md)。

本仓库是可公开的源码副本。内置只有一组约 12 张的**原创示例卡**（公共数学知识），用来在浏览器里直接跑通流程。你可以在应用里导入或生成自己的卡堆。

**本仓库不含教材原题，也不含第三方角色图。** 许可协议由维护者自行添加，本副本不预置开源许可证文件。

## 在浏览器里运行

用本地静态服务器打开 `www/`（直接用 `file://` 打开，部分浏览器可能限制模块或 PDF 解析）：

```bash
cd www
python3 -m http.server 8080
```

然后访问 `http://127.0.0.1:8080/`。

花之问、根据资料生成卡片需要你在「AI 接口设置」里自行填写兼容 OpenAI 的接口地址和密钥；密钥只存在本机，不会随备份导出。

## 导入卡堆

在应用底部「我的」或标题下的卡堆名称进入「我的卡堆」，可以：

- 导入 `.json` / `.txt` / `.md` 文本，或从 PDF 抽取文字后再生成
- 用已配置的 AI 接口根据资料生成一问一答卡片
- 手动管理、编辑卡片

推荐的 JSON 形状：

```json
{
  "name": "卡堆名",
  "cards": [
    {"q": "问题", "a": "答案", "t": "主题"}
  ]
}
```

公式用 `$...$` 包裹。进度按卡堆分别保存；自定义卡堆的存储键是 `gaoshu-custom-decks-v1`，内置卡堆进度在 `gaoshu-cards-v2`。这些键是产品识别，请不要改，以免升级后读不到旧数据。

## 本地构建 Android 宿主

`android/` 里是 WebView 宿主源码，**不是完整的 Gradle 工程**。本副本可以编译 `classes.dex`，但不能单独打出可安装的 APK：缺少 `res/`（含启动图标 `@mipmap/ic_launcher`）、`assets` 打包脚本，以及完整的 APK 封装与签名流程。请不要把别处的正式签名证书拷进本仓库。

编译 Java 宿主（需本机 Android SDK）：

```bash
export ANDROID_JAR=/path/to/android.jar   # 建议 API 21+
export D8=/path/to/build-tools/d8
./android/compile.sh
```

成功后会写出 `android/out/classes.dex`。

自行打包 APK 时请注意：

- 包名保持 `com.gaoshu.cards`，显示名「默识」，`minSdk 21`，`targetSdk 34`，只申请 `INTERNET`
- 当前 `versionCode` 60，`versionName` 4.5.18（见 `android/AndroidManifest.xml` 注释与 `android/PACK-NOTES.txt`）
- 将本仓库的 `www/` 放到 APK 的 `assets/www/`（宿主按 `assets/www/<路径>` 读取页面）
- 自备 debug / release keystore 并自行签名，口令不要写入仓库
- 自行提供启动图标

更细的打包约束见 [`android/PACK-NOTES.txt`](android/PACK-NOTES.txt)。

## 第三方依赖

均按原许可保留在树内，使用时请遵守其许可：

| 依赖 | 位置 | 许可 |
| --- | --- | --- |
| [KaTeX](https://github.com/KaTeX/KaTeX) | `www/vendor/katex.js`、`www/vendor/katex.css` | MIT，见 `www/vendor/LICENSE-katex.txt` |
| [PDF.js](https://github.com/mozilla/pdf.js)（Mozilla Foundation，2023） | `www/vendor/pdfjs/` | Apache-2.0，见 `www/vendor/pdfjs/LICENSE` |
| [Noto Serif SC](https://fonts.google.com/noto/specimen/Noto+Serif+SC) Bold 子集 | `www/fonts/NotoSerifSC-Bold.subset.woff2` | SIL Open Font License 1.1，见 `www/fonts/OFL.txt`。页面中的族名是 `Gaoshu Serif` |

花之问可选用的 DeepSeek、通义千问、Kimi 等接口由使用者自行配置，本仓库不附带任何 API 密钥。

## 范围说明

- 遗忘曲线与 4.5.18 的交互行为保持原样，开源脱敏没有改算法。
- 看板娘角色图未收录；缺图时启动页、封面、结束页和记忆页都回到纸面背景。若你有可合法使用的图片，可按 `www/img/manga/README.md` 自行放置，但请不要把受版权保护的角色图推到公开仓库。
- 内置示例卡是原创的公共数学陈述，不是任何教材习题的拷贝或改写。
