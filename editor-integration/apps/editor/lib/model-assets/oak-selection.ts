// Scene-sized parts, fitted assemblies and families covered by parametric tools
// have no independent card. The original keys continue to resolve inside sets.
const fitted = new Set(
  `
walls roofs sites greenery openings stairs paths inside sets floors windows outside garage
base upper fittings electric grass bushes trees toilets
`
    .trim()
    .split(/\s+/)
    .map((s) => `oak-${s}`),
)

// Pick one reusable silhouette. Keep distinct installations (e.g. poles and
// post caps), table surfaces and different mechanisms separate.
const omit = new Set(
  `
刺绣装饰画 毛巾架与置物板 主卧毛毯 拼布床罩 次卧床与台灯 勋章菊 装饰书组 书桌文具
餐厅吊灯 壁炉花环与袜子 庭院束帘 桌布 庭院围栏 原木搁板壁炉 浅木格栅壁炉
香槟色玫瑰桌花 国庆莓果蛋糕 雪花莓果蛋糕 庭院柱灯 南瓜与落叶 玩具熊与积木 毛巾与清洁用品
木质晾衣杆 木挂钩 梳妆用品 床尾长凳 厨房水槽 窗下矮柜 工匠风茶几 厨房瓶罐 带镜洗手台
婚礼通道 床头置物架 画笔与草图 浴室玻璃层板
衣帽架 斗柜 书房书柜 书柜顶板 客厅书柜 木质储物柜 装饰书架 窗下书柜 石质窗台 木质窗台
餐椅 橡木餐椅 长凳 长凳坐垫 扶手椅 装饰画 书房挂画 书房西墙挂画 沙发背景画 卧室留言板 海景挂画 风景挂画 床头挂画 书房背景墙
咖啡机 双开门冰箱 洗手盆 浴室洗手盆 砧板 胡桃木砧板
门廊信箱 信箱姓名牌 露台烧烤炉 露台椅 花园木椅 蔷薇园婚礼花架 白亭婚礼花架 横梁花环 柱上花藤
餐桌摆件 早餐餐具 窗台盆栽 陶盆绿植 门廊盆栽 露台盆花 壁炉台摆件 餐桌蜡烛
红丝带礼盒 绿色长礼盒 金纹圣诞球 黄铜星星 铜铃 农舍圣诞树 浴室短窗帘
次卧吸顶灯 卧室吸顶灯 书房吸顶灯 厨房吸顶灯 客厅吸顶灯 吊灯
餐桌 客厅茶几 白橡木茶几 传统茶几 西班牙风茶几 象牙色圆桌 复古茶几 手工木茶几 西南风茶几 极简茶几 海岸风茶几 西海岸茶几 绿植茶几 复古客厅茶几 波西米亚风茶几
主卧大床 主卧床头柜 布艺沙发 三人沙发 客厅落地灯 门边台灯与边桌 窗边台灯与边桌
胡桃木框壁炉 蓝色护墙壁炉 壁炉烟罩 圆角泥灰壁炉 大理石壁炉 洞石壁炉 彩釉边框壁炉 白色砖砌壁炉
书桌 主卧地毯 地毯流苏 书房地毯 客厅地毯 编织地毯 手织地毯 卧室地毯
浴室地垫 浴室层板支架 洗脸巾 浴盐 浴缸密封条 浴缸排水口 厨房扫帚 床头摆件 冰箱购物清单
门前花盆 后院陶盆 成排书籍 床头书与杯子 花丛 紫色花丛 白色花丛 粉色花丛 黄色花丛 粉色绣球花
主卧靠垫 床罩翻边 格纹床品 栅栏 脏衣篓
`
    .trim()
    .split(/\s+/),
)

export function standalone(category: string, name: string) {
  return (
    !fitted.has(category) &&
    !omit.has(name) &&
    !/洗手台配件|装饰墙|床头墙|窗帘杆|窗帘绑带|[左右]帘$/.test(name)
  )
}
