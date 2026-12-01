// 每行依次定义航段、六个目的地及对应主题词、定位信号和完成航段的行动。
const chapters = [
  ['云海邮路','晨雾邮局 云桥 岛屿邮箱 信风码头 蓝顶塔 云海邮港','letter bridge island wind tower mail','桥梁','Look for the bridge between the two islands.','The blue bag holds letters. Take it to the post office.','投递蓝邮袋 收回邮箱 带走空箱'],
  ['冰川救护','冰原营地 雪线小屋 冻湖 桦林隧道 暖泉 冰川医站','camp snow lake tunnel warm nurse','隧道','The rescue team is inside the tunnel under the ice.','Our patient is cold. Bring a warm blanket.','送保暖毯 开冷风 取雨伞'],
  ['潮汐观测','贝壳滩 潮汐尺 水下电缆 浮标群 盐风塔 望潮港','shell tide cable float salt coast','港口','Our boat is waiting in the port.','Read the water level before you move the boat.','先读水位 先移船 先放锚'],
  ['夜航测绘','暮光机场 暗星台 北向标 尺规站 星图室 夜航台','night star north measure map chart','机场','The survey plane is on the airport runway.','Mark the north end of the runway on the map.','标出北端 标出南端 擦去标记'],
  ['温室播种','新芽坡 雨水槽 玻璃穹顶 育苗棚 花粉塔 绿叶站','seed rain glass plant flower leaf','车站','The seeds arrived at the railway station.','These seeds need dry soil. Leave the watering can here.','留下水壶 浇透土壤 倒掉种子'],
  ['轨道修桥','钢索厂 桥墩营地 回声拱门 河湾吊台 铜钉仓 合龙桥','steel stone arch river copper join','桥梁','You can see our workers on the bridge.','One cable is loose. Tighten it before opening the bridge.','拉紧钢索 开放桥面 拆除桥墩'],
  ['风筝探空','丝线谷 彩纸坡 风袋杆 蓝天梯 高空云台 风筝港','silk paper flag sky cloud kite','灯塔','The kite is above the lighthouse.','The wind is getting stronger. Reel in the line slowly.','慢慢收线 剪断丝线 再放长线'],
  ['森林巡护','松针径 林间泉 鹿角岭 蘑菇谷 护林屋 绿荫港','pine spring deer mushroom forest shade','隧道','The deer crossed the path beside the tunnel.','Close the gate after the last deer leaves.','等鹿离开再关门 马上关门 拆掉围栏'],
  ['光谱测量','棱镜台 红光井 橙光廊 黄光亭 蓝光室 光谱塔','light red orange yellow blue colour','灯塔','Meet me in the lighthouse with the coloured windows.','Cover the red light so that only the blue one shows.','遮住红灯 遮住蓝灯 遮住两盏灯'],
  ['云港供水','露珠池 旧泵房 银管廊 滤砂床 清水井 云港水站','drop pump pipe sand clean water','港口','The water tank stands beside the port.','Run the water through the filter before filling the bottles.','先过滤再装瓶 直接装瓶 倒空水箱'],
  ['极夜接力','极夜门 火把台 北冰站 雪地仓 银幕峰 破晓港','dark torch ice white screen dawn','车站','The next runner is at the station in the snow.','Give the torch to the runner wearing a green coat.','递给绿衣队员 递给红衣队员 放下火把'],
  ['浮岛架线','浮石湾 绝缘塔 山雀岛 横风岭 线缆桥 电网港','rock power bird cross wire grid','桥梁','Our cable runs under the bridge to the island.','Switch off the power before touching the wire.','先断电 先接线 提高电压'],
  ['鲸歌寻声','鲸背湾 水听台 海草礁 静音池 回声峡 鲸歌港','whale sound grass quiet echo sea','港口','Listen from the small boat in the port.','Turn off the engine so we can hear the whale.','关闭引擎 加快航速 敲响船钟'],
  ['钟塔校时','摆锤谷 分针台 沙漏馆 日晷坡 报时亭 正午塔','swing minute sand sun bell noon','灯塔','Our clock is on the wall of the lighthouse.','The clock is five minutes fast. Move the minute hand back.','分针向后拨 分针向前拨 停掉时钟'],
  ['飞行医送','白帆诊所 心跳台 药箱坡 冷藏舱 红十字坪 安康站','health heart medicine cold cross safe','机场','An ambulance is waiting at the airport.','Keep the medicine cool during the flight.','冷藏药品 加热药品 打开药瓶'],
  ['古迹勘察','石刻群 陶片坡 碑林台 拱廊遗址 画壁室 遗迹馆','mark clay stone history paint museum','隧道','The old wall is at the far end of the tunnel.','Photograph the marks before you clean the wall.','先拍石刻 先擦墙面 搬走石块'],
  ['海上导航','罗盘湾 磁针台 舵轮岛 白帆礁 航道灯塔 引航港','compass needle wheel sail light guide','灯塔','The guide is waving from the lighthouse.','Keep the red buoy on your left as you enter.','红标留在左侧 红标留在右侧 绕回起点'],
  ['气象追云','积云门 湿度舱 气压塔 雷雨坪 观云顶 气象港','cloud wet pressure storm observe weather','机场','Our weather balloon is tied down at the airport.','Write down the air pressure before releasing the balloon.','先记录气压 先放气球 收起气压表'],
  ['沙海取样','红砂台 砾石窝 风蚀柱 干河床 样品仓 沙洲站','red stone wind dry sample desert','桥梁','Find our camp under the bridge over the dry river.','Keep the sand and stones in separate bags.','砂石分袋 全部混装 倒掉砂样'],
  ['山间电台','短波谷 天线坡 频率塔 山口线 山顶阁 山脊电台','short wave radio pass high signal','车站','The radio team is in the mountain station.','Repeat the last number so I can check the message.','复述末尾数字 删除消息 关闭接收器'],
  ['群岛送粮','稻穗湾 谷物仓 磨坊台 面粉码头 粮秤岛 丰收港','rice grain mill flour weight harvest','港口','The grain ship is at the port near the mill.','Load the flour last so we can unload it first.','最后装面粉 最先装面粉 将面粉留仓'],
  ['寒星除霜','霜花门 冻雾坪 热风廊 翼尖站 融雪台 解冻港','frost fog heat wing melt clear','机场','The frozen plane is still at the airport.','Clear the ice from both wings before takeoff.','清理两翼积冰 立即起飞 只清理机尾'],
  ['珊瑚护航','浅海湾 珊瑚环 海龟滩 蓝沙洲 深水道 珊瑚港','shallow coral turtle sand deep ocean','港口','Take the boat waiting at the port.','Use the deep channel to stay clear of the coral.','驶入深水道 穿过珊瑚礁 停在浅滩上'],
  ['山火预警','瞭望坡 烟柱台 隔离带 河岸泵站 遥测屋 松林哨','watch smoke line bank alarm guard','桥梁','Our fire crew is waiting beside the bridge.','Send the smoke report to the lookout on the hill.','向山岗报告烟情 解除警报 收回电台'],
  ['曙光供电','光伏坪 日照台 蓄电房 转子湾 导流渠 曙光电站','solar sun charge turn stream energy','隧道','The battery room is beyond the tunnel.','Use the full battery and leave the empty one to charge.','换满电池并充空电池 安装空电池 断开充电器'],
  ['流星记录','流星门 长曝光台 胶片仓 时标廊 观星坡 天幕馆','space long film time sight record','车站','Our cameras arrived on the train at the station.','Write the time next to each photo of a meteor.','给照片标时间 按颜色分照片 删除夜间照片'],
  ['深空接驳','对接门 气密室 绿灯台 舱压井 摆渡坪 星舟总站','dock air green balance ferry orbit','机场','The shuttle crew is waiting at the airport.','Wait for the green light before opening the inner door.','绿灯后开内门 马上开内门 关掉绿灯'],
  ['群星归队','归帆渡 远星灯阵 同心桥 凯旋航道 最后一哨 群星母港','return far together home last welcome','灯塔','Follow the lighthouse beam to the home fleet.','Count every ship before you send the all-clear signal.','清点全部飞船再报平安 立即报平安 只数领航机'],
];

export const deepChapters = chapters.map(([name, stops, words, place, clue, instruction, actions], index) => {
  const targets = actions.split(' ');
  const answer = (index + 1) % targets.length;
  targets.splice(answer, 0, targets.shift());
  const places = ['桥梁','灯塔','车站','港口','隧道','机场'];
  const at = places.indexOf(place);
  const options = [places[(at+1)%6], places[(at+3)%6]];
  const locationIndex = index % 3;
  options.splice(locationIndex,0,place);
  return {
    name, stations:stops.split(' '), words:words.split(' '),
    mission:{id:'dispatch-'+(index+7), level:(index+7)*6, name, clue, targets:options, answer:locationIndex,
      request:{clue:instruction, targets, answer}},
  };
});
