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

- 新城从 06:00 暂停开始。点底部「建造 → 道路」选择两车道、四车道或高架，在地图上选起点，移动鼠标可预览长度、桥位和造价。点终点锁定方案，再点确认施工。点「结束」回到浏览。
- 建造菜单中的建筑缩略图展示建成外观，分区住宅会随开发进度出现。
- 点左上角的当前目标展开开城向导。向导可沿已接通的街道预览住宅、泵站、工业区和商业区的落点及朝向，由玩家确认。泵站的维护门需要临街，另一侧的进水口需要贴淡水湖或已通水的引水渠。
- 划定住宅、工业和商业分区时，可在预览中填写本批最多资助的栋数，留空表示不限，填 0 只划地。选中地块可查看入口、供水与资助条件。恢复 1× 或 3× 后，候选家庭会按建设进度迁入。
- 地图使用鼠标左键拖动平移、右键拖动旋转、滚轮缩放。地图获得焦点后，方向键平移，＋／－缩放，Enter 确认建造，Esc 取消预览。右侧「查看全城」可把整张地图放进画面，「返回原视角」可回到之前的位置。选建筑可定位入口，选工厂可追踪货车。点选私家车可查看所属家庭、停车位置或驾驶人，行驶中还能定位住址与目的地。
- 首次售出本地商品后，从成交商店、账本或市政公告打开成交记录，可查看送达时间、买家和供货来源，并在地图上定位存档里有位置记录的地点。
- 从「存档」保存、读取或导出 JSON。本地存储可用时，导入文件或另存副本会生成独立的小镇地址，可收藏该地址继续经营。本地存储不可用时仍能打开快照，离开前需再次导出才能保留新进度。当两个页面同时编辑一座城时，遇到写入冲突的页面仍可另存副本。

## 道路、水务与公共交通

- 每格为 16 米。双向两车道每格 60 元，四车道每格 110 元，在已有市政街道上拓宽每格补 50 元。十字路口自动配灯，丁字路口可用「道路 → 路口信号灯」启用。东西与南北交替放行，黄灯时清空路口。
- 双车道与四车道高架分别每格 170、240 元。选两处陆地桥台，直线距离至少 96 米。桥身可跨水面、水渠、地面道路或铁路，车辆只在两端上下桥。拆除时可选择整座高架或其下的设施。
- 「建造 → 水务」可以开渠、设泵、铺自来水管。水渠在湖岸相邻的低地起挖，接通淡水湖后引水；渠断后，失去水源的泵站停供。水管在地下图层铺设。
- 「建造 → 公共交通」可以铺铁路和地铁隧道。常住人口达到 48 人后可购置公交、铁路客运或地铁线路。每线选 2～4 站，点击铁路或地铁轨道设站，入口可选同格或相邻一格的地面街道。新站临多条街时可在站序中点「换入口」。地下图层用沙黄色方标标出可设站的位置。拆除会中断运营的道路或轨道时，预览会列出受影响的线路。在线路面板可定位故障站点，接通后自动恢复排班。主动停运的线路疏散完毕后可调整站点并复运，沿用原车队。班次、乘客与收费见[11-道路交通与公交.md](docs/11-道路交通与公交.md)。

## 街景、教育与工业

- 「建造 → 街景」可种树、立广告牌或建城市灯塔。选择已建建筑后点「编辑贴牌」，可直接预览文字和配色，再按名称或地址查找地点。
- 「建造 → 公共服务 → 教育总览」显示各校学位、当日到校和候补原因，可定位住址并选址建校。
- 「建造 → 工业电力」可建炼油厂、机械厂、食品厂和三类电站。食品厂只需进口谷物即可起步；炼油厂生产的燃料可送往机械厂或燃料电厂。总览列出供电、库存、货运和出口量。造价、配方与结算规则见[15-街景与工业电力.md](docs/15-街景与工业电力.md)。
- 住宅、商业及工业分区在选址时显示一栋样楼的半透明预览。铺管后点「结束」，地图恢复到使用水管工具前的图层。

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
