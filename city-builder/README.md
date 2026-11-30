# 沿海小镇

从一条通往城外的公路和 12,000 元市政资金起步，在湖岸修泵站，沿街划出住宅、工厂和商店。第一天的经营目标是让城里的工人做出一件日用品，经货车送到商店，再由住户买走。

## 本机启动

在 macOS 上，双击本目录的[启动游戏.command](启动游戏.command) 即可打开游戏。脚本使用 Python 3，并复用已经运行的同一游戏服务。项目自带 Three.js r186 和许可证。

也可以从仓库根目录手动启动。

```sh
python3 -m http.server 5182 --bind 127.0.0.1
```

在浏览器打开 [沿海小镇](http://127.0.0.1:5182/city-builder/)。再次游戏时沿用同一个浏览器、主机名和端口，才能读到同一份本地存档。

## 操作

- 新城从 06:00 暂停开始。选择道路，在地图上点起点和终点，检查价格后确认。地下管道也可这样铺设。泵站的维护门需要临街，另一侧的进水口需要贴淡水湖。
- 在住宅、工业和商业地块开工前，先选地块查看入口、供水与资助条件。恢复 1× 或 3× 后，候选家庭会按建设进度迁入。
- 鼠标拖动平移、右键拖动旋转、滚轮缩放。触屏单指平移、双指缩放。选建筑可定位入口，选工厂可追踪货车；地下视图可沿原位置检查接头。
- 从「存档」保存、读取或导出 JSON。导入文件或另存副本会生成独立的小镇地址，可收藏该地址继续经营。当两个页面同时编辑一座城时，遇到写入冲突的页面仍可另存副本。

## 复算首日经营

从 `city-builder/` 目录运行以下命令。两份 JSON 都从相同的普通新城出发，经正式建造和模拟接口生成。

```sh
node scripts/opening.mjs > /tmp/coastal-opening.json
node scripts/opening.mjs --step 2160 > /tmp/coastal-midnight.json
```

第一份停在首日 06:00，道路、管道、泵站和四块分区均已就位。第二份停在次日 00:00，当日生产、交付、零售和日结都应能在这份存档中追查。一步为三十个模拟秒；例如传入 `--step 480` 可查看首日 10:00 的装车状态。

## 回放扩建、公交与性能场景

下列命令同样在 `city-builder/` 中运行。扩建脚本默认输出经营报告，加 `--snapshot` 可输出浏览器能够导入的完整存档。

```sh
node scripts/expansion.mjs --scenario fixed
node scripts/expansion.mjs --scenario ordinary --seed 101
node scripts/expansion.mjs --scenario old-town
node scripts/generations.mjs --natural
node scripts/transit.mjs --step 198 > /tmp/coastal-bus-stop.json
node scripts/benchmark.mjs --profile full --days 3 --out-dir /tmp/coastal-benchmark
```

`full` 生成 640 人完整城的期初存档、早高峰存档、交通清单和逐日回放报告。`subset` 用于生产、采购和货运子集。`scarcity` 将工厂数量降至 32 座，用来观察供给不足。

## 浏览器十分钟采样

保持游戏服务运行。在 macOS 上可另开一个 Chrome 进程用于采样。

```sh
open -na "Google Chrome" --args --user-data-dir=/tmp/coastal-chrome --remote-debugging-port=9225
```

先按照上一节生成 `full-peak.json`。再从 `city-builder/` 运行下面两个命令。第一个命令新开独立的采样存档，需保持该标签页在前台十分钟。第二个命令使用浏览器实际加载的模块，从相同初始存档复算到采样的最后一步。

```sh
node scripts/benchmark-browser.mjs --initial /tmp/coastal-benchmark/full-peak.json --out-dir /tmp/coastal-sample
node /tmp/coastal-sample/browser-source/scripts/benchmark-compare.mjs \
  /tmp/coastal-sample/browser-initial.json /tmp/coastal-sample/browser-final.json /tmp/coastal-sample/browser-sample.json
```

从 `browser-sample.json` 可查每个完整分钟的实际推进倍率、拆路后五秒的帧间隔、渲染器和操作步号。模块版本可用同目录的 `browser-source-sha256.json` 核对。单独检查闭店前的绕行时，运行 `node scripts/benchmark-reroute.mjs /tmp/coastal-benchmark`，对照 19:50 拆路后保留与释放采购预留的两种结果。

要单测清晨同时补招十六个岗位的耗时，可以用同一采样器加载 05:59 的子集存档。将文件名中的 `available-jobs` 换成 `existing-jobs` 可与原班表对照。

```sh
node scripts/benchmark.mjs --profile subset --days 3 --out-dir /tmp/coastal-benchmark
node scripts/benchmark-browser.mjs --scenario dawn --seconds 60 \
  --initial /tmp/coastal-benchmark/subset-0559-available-jobs.json --out-dir /tmp/coastal-dawn
```

要在正常路网单独采样 06:00 排班，用 `--profile subset` 生成子集，再用 `--scenario dawn --seconds 60` 运行浏览器采样。将 `--initial` 分别指向 `subset-0559-existing-jobs.json` 和 `subset-0559-available-jobs.json`，两次使用不同的输出目录。

## 设计与开发进度

地图底图、首日逐笔账目和各阶段验收条件见[设计文档目录](docs/README.md)。当前可玩范围、实测结果和待开发事项见[开发进度.md](docs/开发进度.md)。
