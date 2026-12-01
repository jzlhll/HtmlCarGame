# 工程导航

- `car-game/`：四季车途，包含车辆成长、吞吃升级和四季道路场景的赛车游戏。
- `low-altitude-flight/`：低空穿越，通过客机起降、航线飞行和键盘操作练习熟悉字母键位。
- `english-air-combat/`：英语空战，通过拼写空战、释义选择、碎片拼词和错题复习学习英语。
- `city-builder/`：沿海小镇，使用 Three.js 展示地形与街区，按固定模拟步推进居民迁入、生产、运输和零售。
- `bullet-survival/`：撑过20秒，使用方向键或触屏摇杆驾驶小飞机，躲避四周来袭的弹幕并挑战生存时间。
- `thunder-strike/`：雷霆突击，使用 Three.js 实现连续星区、分层视差、几何弹幕和武器成长。

- `kids-growth-android/`：学习航站，使用 Kotlin + WebView 集成三个游戏，提供离线打包、原生朗读与每日学习时长管控。

各工程独立维护依赖、启动脚本、文档和开发规则；进入对应目录后按其 `AGENTS.md` 和文档入口处理。

# GitHub 推送

- 本仓库的 `origin` 指向 `github.com/jzlhll/HtmlCarGame`。用户要求 `push` 或 `commit & push` 时，即已授权使用本机 GitHub CLI 的 `jzlhll` 账号将本次任务的提交推送到目标分支，无需再次询问账号、仓库或普通推送权限。
- 推送前用 `git remote get-url --push origin` 核对目标仓库，并用本机 `gh` 核对身份和权限。若当前账号不同，使用 `gh auth switch --hostname github.com --user jzlhll` 切换。需要验证时，使用 `gh api user --jq .login` 和 `gh repo view jzlhll/HtmlCarGame --json viewerPermission`。HTTPS 推送使用 `gh auth git-credential` 提供凭据。

# 图片资源

- 各项目新增或替换 PNG、JPG/JPEG、WebP、AVIF 等 TinyPNG 支持的图片资源时，提交前使用 [TinyPNG](https://tinypng.com/) 网站压缩一次，以下载结果替换原文件；已压缩且内容未变的图片不重复压缩。
- 每批最多处理 15 张，下载完成后刷新页面再处理下一批；保留原文件路径、名称、格式、尺寸及透明通道，替换前核对文件完整性。
