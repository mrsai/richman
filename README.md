# 家庭小富翁

[下载客户端](https://richman-download.pages.dev/) · [体验网页版](https://richman-family.pages.dev/) · [发布包与校验值](https://github.com/mrsai/richman/releases) · [隐私政策](https://richman-family.pages.dev/privacy)

![家庭小富翁的任务、余额与心愿进度](site/public/img/share.jpg)

> v0.1.0 安装包暂供演示。生产服务尚未启用新版旧账导入和手动备份，请勿在新包中录入真实账目。已有家庭请继续使用当前网页版。

家长和孩子共用的零花钱账本。打开应用后点「体验演示家庭」，选择乐乐、小满或妈妈，按屏幕提示输入演示 PIN 即可试用。

- **收支**　每个孩子有自己的余额和流水。存取由家长确认，真实付款在线下完成。
- **任务**　一起约定任务，孩子完成后提交，家长验收后奖励才入账。
- **心愿**　设置照片和目标金额，看看距离想买的东西还有多远。
- **学习**　22 节课和 12 项练习，涵盖分配零花钱、比较价格、规划心愿等生活场景。

新版以一台设备为主，日常账本保存在本机。家长手动备份和还原，设备之间不会自动同步。还原会替换本机账本。请妥善保存恢复码，确认备份成功后再卸载或清理浏览器数据。应用不托管资金。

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
nsh package client --target android --id dev.pages.richmanfamily.ledger --keystore "$KEYSTORE" --key-alias richman --out output/android
nsh package client --target macos --id dev.pages.richmanfamily.ledger --sign - --out output/mac
nsh package client --target windows --id dev.pages.richmanfamily.ledger --out output/windows
nsh package client --target linux --id dev.pages.richmanfamily.ledger --out output/linux
nsh package client --target ios-simulator --id dev.pages.richmanfamily.ledger --out output/simulator
nsh package client --target ios --id dev.pages.richmanfamily.ledger --out output/ios
```

- Android 需设置环境变量 `NSH_KEYSTORE_PASSWORD`，按需追加 `--abi arm64-v8a` 或 `--abi armeabi-v7a`。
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
