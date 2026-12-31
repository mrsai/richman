# 家庭小富翁

[下载客户端](https://richman-download.pages.dev/) · [体验网页版](https://richman-family.pages.dev/) · [发布包与校验值](https://github.com/mrsai/richman/releases) · [隐私政策](https://richman-family.pages.dev/privacy)

![家庭小富翁的任务、余额与心愿进度](site/public/img/share.jpg)

> v0.3.0 加入新版自动检测。桌面版可在应用内安装更新，Android 会打开安装包下载页。也支持本机记账、旧账导入、文件迁移和手动云备份。已有家庭请先停止在旧版记账，再用家长账号登录新版，预览并确认导入。设备之间不会自动同步。

家长和孩子共用的零花钱账本。打开应用后点「体验演示家庭」，选择乐乐、小满或妈妈，按屏幕提示输入演示 PIN 即可试用。

- **收支**　每个孩子有自己的余额和流水。存取由家长确认，真实付款在线下完成。
- **任务**　一起约定任务，孩子完成后提交，家长验收后奖励才入账。
- **心愿**　设置照片和目标金额，看看距离想买的东西还有多远。
- **学习**　22 节课和 12 项练习。先和家长说好奖励，做完全部练习就能挑战 20 道题。按最高分申请，家长验收后记入收益，只奖励一次。

## 从书里的想法到孩子的选择

我们在设计课程和软件时参考了这些书，把想法放进了家庭的日常选择里。

| 设计参考 | 和孩子试一试 |
| --- | --- |
| 《富爸爸，穷爸爸》 | 打开任务大厅和账本，看看约定的报酬和已经到账的钱有什么区别。 |
| 《巴比伦最富有的人》 | 先为心愿留一笔钱，算算每周存多少、哪天能买到。 |
| 《金钱心理学》 | 给计划留点余地，试试眼镜坏了还能不能按时攒够钱。 |
| 《思考，快与慢》 | 别急着看划线价，加上运费再比一次。 |

| 考试分数 | 0–84 分 | 85–89 分 | 90–94 分 | 95–99 分 | 100 分 |
| --- | --- | --- | --- | --- | --- |
| 家庭约定奖励 | ¥0 | ¥50 | ¥120 | ¥220 | ¥500 |

可多次考试。申请待审期间重考不改金额，领取后不补差额。实际给钱由家长安排。

## 备份与换机

家长打开「家庭账本」→「备份与迁移」。本机保留一份独立副本，云端手动备份保留最近三份。备份包含照片、学习进度和账本，不含 PIN、密码或登录会话。

导出的 `.richman` 文件未加密，请保存在应用之外的安全位置。大账本可能拆成多个文件，导入时要一起选中。新设备首次登录需要联网验证同一家庭的家长身份，随后可选备份文件或云端版本。

日常账本保存在本机，设备之间不会自动同步。还原前请核对预览，确认后会替换整个本机账本，已有成员保留本机 PIN。卸载或清除浏览器数据也会删除本机副本，请提前导出文件或确认云端备份成功。

## 开发与验证

使用 Node.js 22.17、npm、Python 3 和 [Native Shell 0.10.0](https://github.com/longbridge/nsh/releases/tag/v0.10.0)。将对应平台的 `nsh` 放进 PATH，并安装需要的运行组件。开发环境使用本地 D1。

```sh
npm ci
cp wrangler.example.toml wrangler.toml
npm run typecheck
npm run check:client
npm run check:schema
npm run check:worker
node scripts/check_snapshots.mjs
npm run build:web
npm run db:apply:local
npm run dev:api
```

打开 Wrangler 输出的本地地址。用演示家庭试用无需邮件服务。线上部署前请将项目名、D1 绑定、公开地址和隐私信息换成自己的配置。敏感值使用本机 `.dev.vars` 或 Wrangler Secrets。

## 打包

`client/nsh.json` 保留开发用的示例 ID。发布包使用独立 ID，安装后与旧调试版的数据分开。自行分发请换用自己的 ID、签名和服务地址。Web 版从站点根目录加载，并要求同源提供 API。

```sh
# 自行部署后，先验证 wrangler.toml 与 pages/wrangler.toml 配置的线上服务
npm run connect:online
npm run build:web
node scripts/mobile.mjs package --target android --id dev.pages.richmanfamily.ledger --keystore "$KEYSTORE" --key-alias richman --out output/android
nsh package client --target macos --id dev.pages.richmanfamily.ledger --sign - --out output/mac
nsh package client --target windows --id dev.pages.richmanfamily.ledger --out output/windows
COPYFILE_DISABLE=1 nsh package client --target linux --id dev.pages.richmanfamily.ledger --out output/linux
node scripts/mobile.mjs package --target ios-simulator --id dev.pages.richmanfamily.ledger --out output/simulator
node scripts/mobile.mjs package --target ios --id dev.pages.richmanfamily.ledger --out output/ios
```

- 桌面版会在启动时检查 GitHub Release，发现新版后可在应用内下载和安装。Android 会打开下载页安装新版，iOS 会打开网页版。修改版本后先打包 Linux、Mac、Windows 三个桌面压缩包，按 `Richman-版本号-linux-x64.tar.gz`、`Richman-版本号-mac-arm64.zip`、`Richman-版本号-windows-x64.zip` 放入 `output/v版本号/release/`，并将发布说明写入 `output/v版本号/release-notes.md`。运行 `npm run release:manifest` 生成 `latest.json`。将它和三个压缩包一起上传到对应的 GitHub Release。v0.2.0 及更早安装包尚未包含版本检测配置，需先手动安装一次新版。
- 桌面更新包解压后，顶层只能有一个应用目录。在 macOS 上打 Linux 包时保留上面的 `COPYFILE_DISABLE=1`，避免生成额外的 `._` 文件。Mac ZIP 也不要包含 `__MACOSX`。重新打包后要重新生成 `latest.json` 和校验值。
- 手机端使用 `nsh-extra` 的系统分享面板导出文件。安装 Rust 1.97 及对应目标，开发用 `npm run dev:ios` 或 `npm run dev:android`。打包请使用上面的移动端脚本，直接打包 `client` 会缺少分享模块。
- 在 Apple Silicon 上验证模拟器和 Android ARM64 可用 `rustup toolchain install 1.97.0 --profile minimal --target aarch64-apple-ios-sim,aarch64-linux-android`，在当前终端设置 `export RUSTUP_TOOLCHAIN=1.97.0`。iOS 真机另需 `aarch64-apple-ios`。
- 如果开发宿主提示 `nsh-testing` 无法匹配 `TestStep::PressButton`，说明 NSH 0.10.0 混用了 `nsh-dev` 0.10.1。使用错误日志中该项目的 `--manifest-path` 路径运行 `cargo update --manifest-path <路径>/Cargo.toml -p nsh-dev --precise 0.10.0` 后重试。
- Android 需安装 NDK 并设置环境变量 `NSH_KEYSTORE_PASSWORD`，按需追加 `--abi arm64-v8a` 或 `--abi armeabi-v7a`。
- 桌面版需对应平台的 NSH 运行时。macOS 使用本机临时签名，未公证。Windows 下载为便携版，解压后保留旁边的 nsh 目录。Linux 需要 GTK 4.14 或更高版本。
- iOS 真机包为未签名的开发产物，不能直接安装。签名需要与应用 ID 对应的证书和描述文件。普通用户可用 Safari 打开网页版并添加到主屏幕。

## 目录

| 目录 | 内容 |
| --- | --- |
| `client/` | Native Shell 客户端、插图和测试 |
| `src/`、`migrations/` | Cloudflare Worker、隐私页与 D1 迁移 |
| `pages/` | 现有 Web 应用入口及服务绑定 |
| `site/` | 独立的宣传下载站 |
| `docs/` | [账务规则](docs/产品与账务规则.md)、[验收用例](docs/验收用例.md)、[上线准备](docs/上线准备.md) |
| 根目录 HTML 和 `web/` | 早期原型，正式 Web 客户端由 `npm run build:web` 生成 |

宣传站部署前，在 `site/public/files/` 放入版本对应的两种 Android 架构 APK、Mac ZIP、Linux 压缩包和 `SHA256SUMS.txt`，文件名与 `site/public/index.html` 一致。然后执行 `npx wrangler pages deploy --cwd site --project-name richman-download --branch main`。该站点与账本 API 分开部署。

## 许可

本项目使用 [GNU GPL v3.0](LICENSE)（GPL-3.0-only）。[Native Shell](https://github.com/longbridge/nsh) 使用 [Apache-2.0](site/public/NSH-LICENSE.txt)。其他第三方组件保留各自的许可声明。
