import type { ProjectObject } from './types';

export const projectObjects: ProjectObject[] = [
  {
    id: 'assembly',
    name: '仿生分支结构',
    kind: '结构系统',
    domains: ['建筑', '生物'],
    description: '从中央受力节点向外展开的自相似支撑系统。',
    parameters: [
      { label: '一级分支', value: '5' },
      { label: '结构跨度', value: '18.4 m' },
      { label: '最大高度', value: '7.2 m' },
      { label: '生成规则', value: '径向分形' },
    ],
  },
  {
    id: 'core',
    name: '中央汇聚节点',
    kind: '主要连接',
    domains: ['建筑', '机械', '生物'],
    parentId: 'assembly',
    description: '汇聚五组主分支并向基础传递荷载。',
    parameters: [
      { label: '连接数量', value: '5' },
      { label: '节点直径', value: '1.20 m' },
      { label: '中心高度', value: '4.65 m' },
      { label: '连接方式', value: '环形铰接' },
    ],
  },
  {
    id: 'branch-east',
    name: '东向主分支',
    kind: '一级分支',
    domains: ['建筑', '生物'],
    parentId: 'assembly',
    description: '连接东侧三个次级支点的主要承力构件。',
    parameters: [
      { label: '次级分支', value: '3' },
      { label: '展开角度', value: '42°' },
      { label: '构件长度', value: '8.6 m' },
      { label: '平均直径', value: '420 mm' },
      { label: '曲率半径', value: '12.8 m' },
    ],
  },
  {
    id: 'branch-north',
    name: '北向主分支',
    kind: '一级分支',
    domains: ['建筑', '生物'],
    parentId: 'assembly',
    description: '适应北侧边界并承担侧向稳定作用。',
    parameters: [
      { label: '次级分支', value: '2' },
      { label: '展开角度', value: '37°' },
      { label: '构件长度', value: '7.9 m' },
      { label: '平均直径', value: '390 mm' },
    ],
  },
  {
    id: 'branch-west',
    name: '西向主分支',
    kind: '一级分支',
    domains: ['建筑', '生物'],
    parentId: 'assembly',
    description: '沿场地西侧展开的主要承力构件。',
    parameters: [
      { label: '次级分支', value: '3' },
      { label: '展开角度', value: '45°' },
      { label: '构件长度', value: '8.2 m' },
      { label: '平均直径', value: '410 mm' },
    ],
  },
  {
    id: 'supports',
    name: '末端支点组',
    kind: '边界条件',
    domains: ['建筑'],
    parentId: 'assembly',
    description: '将分支末端约束到地面基础的支点集合。',
    parameters: [
      { label: '支点数量', value: '12' },
      { label: '约束类型', value: '铰接' },
      { label: '标高范围', value: '0–1.2 m' },
    ],
  },
];

export const domainColors = {
  建筑: 'border-blue-200 bg-blue-50 text-blue-700',
  机械: 'border-slate-300 bg-slate-100 text-slate-700',
  生物: 'border-emerald-200 bg-emerald-50 text-emerald-700',
} as const;
