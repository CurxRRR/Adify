import type { DesignCategory, PatternRecipe } from './primitive-model.ts';

export type FamilyField = [
  label: string,
  value: number,
  min: number,
  max: number,
  unit: string,
  aliases?: string,
];
export type Family = {
  id: string;
  category: DesignCategory;
  name: string;
  match: RegExp;
  prompt: string;
  variants: [string, string, string];
  fields: [FamilyField, FamilyField, FamilyField];
  mm: number;
};

// Units are specific to each family (a building bay and a lens are not the same scale).
// The first two entries in each category are the two public regression briefs.
export const families: Family[] = [
  {
    id: 'pump',
    category: 'machine',
    name: '卧式离心泵',
    match: /离心泵|多级泵|水泵|泵组|泵机|\bm4\b|centrifugal pump/i,
    prompt: '设计一台六级工业离心泵，级距 0.62 u',
    variants: ['标准传动', '密排散热', '长机座检修型'],
    mm: 0,
    fields: [
      ['中段级数', 4, 2, 8, '级', '泵级数|级数'],
      ['泵壳单级节距', 0.58, 0.46, 0.71, 'u', '级距|节距'],
      ['轴向散热筋数', 32, 12, 54, '条', '散热筋数|散热筋'],
    ],
  },
  {
    id: 'r9',
    category: 'machine',
    name: '九缸星形发动机',
    match: /星形发动|星型发动|九缸|风冷发动|\br9\b|radial engine/i,
    prompt: '做一台九缸星形发动机，每缸 16 片散热片',
    variants: ['基准缸组', '大缸径', '紧凑管路'],
    mm: 0,
    fields: [
      ['每缸散热片数', 18, 6, 32, '片', '每缸|散热片数|散热片'],
      ['环列缸筒外径', 1.11, 0.823, 1.4, 'u', '缸径|气缸直径'],
      ['摇臂罩外倾角', 15, 3, 32, '°', '外倾角'],
    ],
  },
  {
    id: 'agv',
    category: 'transport',
    name: 'AGV 搬运车',
    match: /agv|搬运车|运输车|无人小车|移动底盘|差速底盘|物流车|小车/i,
    prompt: '设计一台四轮 AGV 搬运车，轴距 3.2 u',
    variants: ['平板载货', '滚筒输送', '带围栏料斗'],
    mm: 250,
    fields: [
      ['车轮总数', 4, 4, 8, '轮', '车轮数|轮数'],
      ['轴距', 3.2, 1.8, 5.6, 'u'],
      ['车身宽度', 2.4, 1.9, 3.8, 'u', '车宽|宽度'],
    ],
  },
  {
    id: 'scout',
    category: 'transport',
    name: '云台巡检机器人',
    match: /巡检|机器人|云台|巡逻车|rover/i,
    prompt: '做一台巡检机器人，桅杆高度 2.8 u，云台上装三枚镜头',
    variants: ['轮式巡检', '履带越障', '双层防撞'],
    mm: 200,
    fields: [
      ['镜头数量', 2, 1, 4, '枚', '镜头数|镜头'],
      ['桅杆高度', 2.5, 1.3, 4.6, 'u', '立柱行程|桅杆高|立柱高度'],
      ['俯仰角', 12, -40, 55, '°', '镜头角度'],
    ],
  },
  {
    id: 'hall',
    category: 'architecture',
    name: '钢结构厂房',
    match: /厂房|钢结构|仓库|展厅|车间|warehouse/i,
    prompt: '设计一座钢结构厂房，6 榀排架，跨度 12 米',
    variants: ['双坡排架', '平屋面天窗', '连续雨棚'],
    mm: 1000,
    fields: [
      ['排架榀数', 5, 3, 12, '榀', '排架数|排架|榀数'],
      ['跨度', 12, 6, 24, 'u', '厂房宽度|厂房宽'],
      ['柱高', 5, 3, 12, 'u', '檐高|高度'],
    ],
  },
  {
    id: 'louver',
    category: 'architecture',
    name: '遮阳百叶幕墙',
    match: /幕墙|百叶|遮阳|格栅立面|立面系统/i,
    prompt: '做一面 12 片的遮阳百叶，开启角 35 度',
    variants: ['单幅横百叶', '双分格', '外挑遮阳檐'],
    mm: 1000,
    fields: [
      ['百叶片数', 10, 5, 18, '片', '叶片数量|百叶数'],
      ['开间宽度', 4, 2, 8, 'u', '开间|宽度'],
      ['开启角', 25, 0, 78, '°', '开合角|倾角'],
    ],
  },
  {
    id: 'shelf',
    category: 'furniture',
    name: '分层收纳柜',
    match:
      /书柜|书架|档案柜|层架|置物架|收纳柜|储物柜|展示柜|柜子|货架|shel(f|ves)|cabinet/i,
    prompt: '设计一个 5 层的橡木书架，宽 1200 毫米，高 1800 毫米',
    variants: ['开放层架', '中柱分格', '下柜双门'],
    mm: 500,
    fields: [
      ['层数', 5, 2, 10, '层', '分格数|层板数量|层板数'],
      ['柜体宽度', 2.4, 1.2, 5, 'u', '书架宽度|柜宽|宽度|宽'],
      ['柜体高度', 3.6, 1.4, 5.6, 'u', '书架高度|柜高|高度|高'],
    ],
  },
  {
    id: 'desk',
    category: 'furniture',
    name: '可调工作台',
    match: /工作台|升降桌|书桌|电脑桌|办公桌|桌子|餐桌|操作台|desk|table/i,
    prompt: '做一张升降工作台，宽 160 厘米，三只抽屉',
    variants: ['双柱升降', '四脚支撑', '背架工具台'],
    mm: 400,
    fields: [
      ['抽屉数量', 2, 1, 5, '个', '抽屉数|抽屉'],
      ['台面宽度', 4, 2.6, 6.5, 'u', '桌宽|宽度|宽'],
      ['支撑净高', 1.95, 1.6, 3.4, 'u', '桌高|台面高度|高度|高'],
    ],
  },
  {
    id: 'power',
    category: 'electronics',
    name: '机架电源',
    match: /机架电源|电源模块|开关电源|散热器|电源箱|电源机箱/i,
    prompt: '设计一台机架电源，14 条散热鳍片，面板宽 480 mm',
    variants: ['单风道', '双风道', '导轨插箱'],
    mm: 100,
    fields: [
      ['鳍片数量', 12, 6, 24, '条', '散热鳍片|散热片数|鳍片数'],
      ['面板宽度', 4.8, 3.6, 6, 'u', '面板宽|宽度'],
      ['箱体深度', 3, 2, 5, 'u', '深度'],
    ],
  },
  {
    id: 'ring',
    category: 'electronics',
    name: '机器视觉环形灯',
    match: /环形灯|环形照明|机器视觉|补光灯|环灯|ring light/i,
    prompt: '做一组机器视觉环形照明，均布 24 颗灯珠，布光半径 1.5 u',
    variants: ['单圈透镜', '双圈交错', '带遮光筒'],
    mm: 50,
    fields: [
      ['灯珠数量', 18, 8, 36, '颗', '灯珠数|灯珠'],
      ['布光半径', 1.48, 1, 2.3, 'u', '半径'],
      ['灯体厚度', 0.34, 0.21, 0.6, 'u', '厚度'],
    ],
  },
  {
    id: 'band',
    category: 'wearable',
    name: '运动腕带',
    match: /腕带|手环|智能表|手表|腕表|表带|watch/i,
    prompt: '设计一款运动腕带，9 个扣位，表盘直径 42 毫米',
    variants: ['圆盘运动款', '方屏轻量款', '双侧护肩'],
    mm: 25,
    fields: [
      ['扣位个数', 7, 4, 12, '个', '扣位数|调节孔|扣位'],
      ['表盘直径', 1.68, 1.28, 2.24, 'u', '表径|表盘外径'],
      ['腕带宽度', 0.86, 0.68, 1.15, 'u', '带宽|表带宽度'],
    ],
  },
  {
    id: 'optics',
    category: 'wearable',
    name: '光学眼镜架',
    match: /眼镜|镜框|镜架|墨镜|太阳镜|护目镜|glasses/i,
    prompt: '做一副眼镜，镜心距 64 mm，镜片直径 46 mm',
    variants: ['圆框鼻托', '双梁飞行框', '运动侧护'],
    mm: 25,
    fields: [
      ['铰链节数', 5, 3, 7, '节', '铰链数'],
      ['镜心距', 2.56, 2.2, 3.3, 'u', '瞳距|中心距'],
      ['镜片直径', 1.84, 1.45, 2.22, 'u', '镜圈直径|镜径'],
    ],
  },
  {
    id: 'jar',
    category: 'vessel',
    name: '密封旋盖罐',
    match: /化妆品罐|面霜罐|密封罐|旋盖罐|膏霜罐|储物罐|罐子|圆罐|茶叶罐|jar/i,
    prompt: '做一个化妆品罐，罐体外径 70 mm，盖上有 32 条防滑筋',
    variants: ['细齿旋盖', '双层内胆', '加厚底座'],
    mm: 30,
    fields: [
      ['防滑筋数', 28, 16, 64, '条', '防滑筋|滚花数量'],
      ['罐体外径', 2.35, 1.7, 3.4, 'u', '罐径|直径'],
      ['罐身高度', 1.8, 1.1, 3.6, 'u', '罐高|高度'],
    ],
  },
  {
    id: 'tray',
    category: 'vessel',
    name: '分隔式瓶托箱',
    match: /瓶托|瓶组|冷链|周转箱|包装箱|快递箱|包装盒|瓶装/i,
    prompt: '设计一个冷链双排瓶托箱，每排 5 列，瓶径 65 mm',
    variants: ['格板内托', '独立套环', '堆叠防撞'],
    mm: 100,
    fields: [
      ['瓶组列数', 4, 2, 8, '列', '每排列数|列数|每排'],
      ['瓶体直径', 0.65, 0.48, 1, 'u', '瓶径'],
      ['瓶身高度', 1.83, 1.3, 2.7, 'u', '瓶高'],
    ],
  },
  {
    id: 'sculpt',
    category: 'creative',
    name: '螺旋展陈雕塑',
    match: /雕塑|展陈|螺旋塔|艺术装置|sculpture/i,
    prompt: '设计一个展陈雕塑，18 层螺旋构件，每层扭转 15 度',
    variants: ['螺旋悬片', '双螺旋', '波纹塔'],
    mm: 500,
    fields: [
      ['螺旋层数', 16, 8, 36, '层', '层数'],
      ['总高', 5, 3, 9, 'u', '高度'],
      ['层间扭角', 16, -45, 45, '°', '扭角|扭转|每层旋转'],
    ],
  },
  {
    id: 'kinetic',
    category: 'creative',
    name: '动感风轮装置',
    match: /风轮|动感装置|风车|放射叶片|风动|动态装置|动力装置/i,
    prompt: '做一个动感装置，13 片放射叶片，倾角 25 度',
    variants: ['单轮风帆', '双轮反向', '外环悬索'],
    mm: 500,
    fields: [
      ['叶片数量', 11, 6, 24, '片', '叶片数|叶片'],
      ['轮半径', 1.52, 1, 2.2, 'u', '半径'],
      ['叶片倾角', 22, -60, 60, '°', '倾角'],
    ],
  },
  {
    id: 'fixture',
    category: 'general',
    name: '模块定位夹具',
    match: /夹具|工装|定位台|工位|治具|夹紧|fixture/i,
    prompt: '设计一个 5 工位定位夹具，工位间距 1.2 u',
    variants: ['对置夹爪', '双销定位', '带止挡导轨'],
    mm: 100,
    fields: [
      ['工位数量', 4, 2, 10, '个', '工位数|工位'],
      ['工位间距', 1.2, 0.94, 2.2, 'u', '节距|中心距'],
      ['底板深度', 2, 1.5, 3, 'u', '深度'],
    ],
  },
  {
    id: 'stand',
    category: 'general',
    name: '可调支架',
    match: /支架|支座|可调立柱|支撑架|托架|标记柱|\bstand\b/i,
    prompt: '设计一个可调支架，基准高度 3.2 u，底座 8 个安装孔',
    variants: ['中心立柱', '双柱门架', '斜撑稳定型'],
    mm: 100,
    fields: [
      ['安装孔数', 8, 4, 16, '个', '孔数|安装孔'],
      ['基准高度', 2.8, 1.6, 5, 'u', '立柱高度|高度|柱高'],
      ['底座直径', 2.4, 1.72, 3.2, 'u', '底径|基座外径'],
    ],
  },
  {
    id: 'lamp',
    category: 'electronics',
    name: '阅读台灯',
    match: /台灯|落地灯|阅读灯|灯具|桌灯|lamp/i,
    prompt: '设计一盏带 24 片散热筋的阅读台灯，灯柱高度 420 mm',
    variants: ['直立灯柱', '双臂支撑', '悬挑灯头'],
    mm: 100,
    fields: [
      ['散热筋数', 20, 12, 36, '片', '散热筋|鳍片数'],
      ['灯柱高度', 4.2, 2, 9, 'u', '灯高|高度'],
      ['灯头直径', 1.96, 1.25, 3.1, 'u', '灯罩直径|灯径'],
    ],
  },
  {
    id: 'chair',
    category: 'furniture',
    name: '木作座椅',
    match: /椅子|木椅|餐椅|座椅|办公椅|凳子|木凳|chair|stool/i,
    prompt: '设计一把木椅，座宽 460 mm，靠背有 6 根竖条',
    variants: ['直背木椅', '扶手椅', '交叉加固'],
    mm: 200,
    fields: [
      ['靠背竖条数', 5, 3, 12, '根', '竖条数|竖条'],
      ['座面宽度', 2.3, 1.7, 3.4, 'u', '座宽|宽度'],
      ['座面高度', 2.2, 1.75, 3.1, 'u', '座高|高度'],
    ],
  },
];
export const familyFor = (id: string) => families.find((f) => f.id === id);
export function recognizeFamily(text: string) {
  // Accessories in a bill of materials do not identify the main product.
  // "A belt sander, with base and work fixture" is neither a stand nor a jig.
  // Lengths and finishes can precede the noun in a separate clause.
  const subject = text.split(/包含|包括|配备|配有|设有|由以下|[,，；;](?:再|并)?(?:加装|增加|带有|装上|添加)/)[0];
  const matches = families.filter((f) => f.match.test(subject));
  return matches.find((f) => f.id !== 'stand') ?? matches[0];
}
export function recipeFor(f: Family, variant = 0): PatternRecipe {
  return {
    version: 1,
    family: f.id,
    variant,
    values: f.fields.map((p) => p[1]) as PatternRecipe['values'],
  };
}
export function checkRecipe(f: Family, r: PatternRecipe) {
  f.fields.forEach(([name, , lo, hi, unit], i) => {
    const v = r.values[i];
    if (
      !Number.isFinite(v) ||
      v < lo ||
      v > hi ||
      (i === 0 && !Number.isInteger(v))
    )
      throw Error(
        name +
          '应为 ' +
          lo +
          '–' +
          hi +
          ' ' +
          unit +
          (i === 0 ? '（整数）' : ''),
      );
  });
  if (f.id === 'agv' && r.values[0] % 2)
    throw Error('车轮需在左右成对安装，请选择 4、6 或 8 轮。');
  if (f.id === 'optics' && r.values[1] < r.values[2] + 0.22)
    throw Error('镜圈相交，请增大镜心距或减小镜片直径。');
}

export function normalizeQuantities(text: string) {
  return text.replace(
    /[零〇一二两三四五六七八九十百]+(?=\s*(?:缸|组|个|只|枚|根|级|层|条|颗|轮|榀|列|节|片|步|度|米|厘米|毫米|$|，|,|。))/g,
    (word) => {
      const num = (c: string) =>
        '零一二三四五六七八九'.indexOf(
          c.replace('两', '二').replace('〇', '零'),
        );
      let sum = 0,
        pending = 0;
      for (const c of word) {
        if (c === '十' || c === '百') {
          sum += (pending || 1) * (c === '十' ? 10 : 100);
          pending = 0;
        } else pending = num(c);
      }
      return String(sum + pending);
    },
  );
}
