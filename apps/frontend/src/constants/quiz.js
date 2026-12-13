// 商机问卷：转商机与商机等级维护共用，5 题各 0-20 分，总分 100
export const QUIZ_ITEMS = [
  {
    key: 'quiz_willingness',
    label: '安装意愿',
    options: [
      { value: 20, label: '明确要装，已主动催促方案或报价' },
      { value: 10, label: '有安装打算，正在了解比较' },
      { value: 5, label: '仅感兴趣，暂未决定' },
      { value: 0, label: '随便问问，暂无意向' },
    ],
  },
  {
    key: 'quiz_requirement',
    label: '需求明确度',
    options: [
      { value: 20, label: '已明确设备清单或装机容量' },
      { value: 10, label: '大致清楚用电需求' },
      { value: 5, label: '只有模糊想法' },
      { value: 0, label: '完全不清楚需求' },
    ],
  },
  {
    key: 'quiz_budget',
    label: '预算准备度',
    options: [
      { value: 20, label: '预算明确，可随时启动' },
      { value: 10, label: '已有预算，仍在比较方案' },
      { value: 5, label: '预算偏紧，需分期或优惠' },
      { value: 0, label: '暂无预算' },
    ],
  },
  {
    key: 'quiz_timeline',
    label: '安装时间',
    options: [
      { value: 20, label: '2 周内安装' },
      { value: 10, label: '1-3 个月内安装' },
      { value: 5, label: '半年内安装' },
      { value: 0, label: '无明确时间' },
    ],
  },
  {
    key: 'quiz_authority',
    label: '决策权',
    options: [
      { value: 20, label: '本人可直接拍板' },
      { value: 10, label: '本人参与，需家人或合伙人同意' },
      { value: 5, label: '仅转述信息，决策人在他处' },
      { value: 0, label: '无决策影响力' },
    ],
  },
];
