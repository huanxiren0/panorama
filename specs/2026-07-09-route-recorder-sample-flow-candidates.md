# Chrome 录制样本候选结果：Flow / Page / Action / Api

日期：2026-07-09

源文件：

- `/Users/zx/Library/Containers/com.tencent.WeWorkMac/Data/Library/Application Support/WeMail/cache/attach/zhangxu@dfham.com/f84d55f23362b827/39b30b55b9c73b63/route-recorder-1234-test-2026-07-09T06-32-25-941Z.json`

## 1. 说明

本文档基于一份 Chrome 录制 JSON 样本，输出两层结果：

1. 可进入图谱主层的候选对象
2. 本次录制的实例数据

两层必须分开理解：

- 候选对象：可复用、可入图的标准对象
- 实例数据：本次录制里真实发生的具体值和具体路径

## 2. 样本概览

本次录制共 38 条事件，事件分布为：

- `ACTION`: 3
- `PAGE`: 4
- `API`: 20
- `V_STORAGE`: 11

这说明这份样本已经具备抽取以下对象的基础：

- `Flow`
- `Page`
- `Action`
- `Api`

但当前样本主要适合抽：

- 点击型 Action
- 页面跳转型 Flow
- 页面主数据接口

暂不适合抽：

- 输入型 Action
- 断言
- 完整业务语义确认

## 3. 压缩后的事件主链路

按时间压缩后的主链路如下：

1. 在 `#/homepage/products` 点击 `全部基金`
2. 进入 `#/fundList`
3. 在 `#/fundList` 点击 `东方红智远三年持有混合`
4. 先进入 `#/fund/detail/medium`
5. 再进入 `#/funds/detail`
6. 在 `#/funds/detail` 点击 `郭乃幸`
7. 进入 `#/funds/manager/23087/009576/%E4%B8%9C%E6%96%B9%E7%BA%A2%E6%99%BA%E8%BF%9C%E4%B8%89%E5%B9%B4%E6%8C%81%E6%9C%89%E6%B7%B7%E5%90%88`

## 4. 图谱主层候选对象

### 4.1 候选 Flow

#### Atomic Flow

- `open-all-funds-list`
  业务语义：从产品首页进入全部基金列表

- `open-fund-detail-from-list`
  业务语义：从基金列表打开基金详情

- `open-fund-manager-from-detail`
  业务语义：从基金详情打开基金经理页

#### Composite Flow

- `browse-fund-and-open-manager`
  业务语义：从产品首页进入基金列表，打开基金详情，再进入基金经理页

### 4.2 候选 Page

- `homepage-products-page`
  route: `#/homepage/products`
  说明：产品首页入口页

- `fund-list-page`
  route: `#/fundList`
  说明：基金列表页

- `fund-detail-medium-page`
  route: `#/fund/detail/medium`
  说明：详情中间过渡页
  备注：V1 建议先保留，后续可再判断是否折叠

- `fund-detail-page`
  route: `#/funds/detail`
  说明：基金详情主页面

- `fund-manager-page`
  route: `#/funds/manager/:managerId/:fundCode/:fundName`
  说明：基金经理详情页

### 4.3 候选 Action

- `click-all-funds`
  page: `homepage-products-page`
  type: `click`
  target_name: `全部基金`

- `click-fund-row`
  page: `fund-list-page`
  type: `click`
  target_name: `基金列表项`
  备注：由本次实例 `东方红智远三年持有混合` 抽象而来

- `click-fund-manager`
  page: `fund-detail-page`
  type: `click`
  target_name: `基金经理入口`
  备注：由本次实例 `郭乃幸` 抽象而来

### 4.4 候选 Api

#### 建议入图的主接口

- `post-query-hold-fund-list`
  path: `/api/trade/queryHoldFundList`
  判断：基金列表主数据候选

- `post-get-fund-list`
  path: `/api/trade/getFundList`
  判断：基金列表主数据候选

- `post-get-fund-flag`
  path: `/api/trade/getFundFlag`
  判断：详情页状态信息候选

- `post-get-fund-base-info-light`
  path: `/api/trade/getFundBaseInfoLight`
  判断：过渡详情页主数据候选

- `post-get-fund-base-info`
  path: `/api/trade/getFundBaseInfo`
  判断：基金详情主数据核心接口

- `post-get-fund-market-info-list`
  path: `/api/trade/getFundMarketInfoList`
  判断：详情页补充数据候选

- `post-get-fund-history-list`
  path: `/api/trade/getFundHistoryList`
  判断：详情页补充数据候选

- `post-get-fund-manager-info`
  path: `/api/trade/getFundManagerInfo`
  判断：基金经理页主数据核心接口

#### 建议排除或降级的噪音接口

- `/api/app/dynamicConfig/json`
- `/api/public/getWarningList`
- `/api/public/getAppMetaImagePrefixUrl`
- `/api/trade/getTradeDiscountInfo`
- `/api/trade/getTradeDate`
- `/api/public/getSystemAdvert`
- `/api/public/fund/getFundNews`
- `/static/files/extension/featuresConstant.json`

## 5. 候选关系

### 5.1 Flow -> Page

- `open-all-funds-list`
  - `homepage-products-page`
  - `fund-list-page`

- `open-fund-detail-from-list`
  - `fund-list-page`
  - `fund-detail-medium-page`
  - `fund-detail-page`

- `open-fund-manager-from-detail`
  - `fund-detail-page`
  - `fund-manager-page`

### 5.2 Page -> Action

- `homepage-products-page` hosts `click-all-funds`
- `fund-list-page` hosts `click-fund-row`
- `fund-detail-page` hosts `click-fund-manager`

### 5.3 Action -> Api

- `click-all-funds` triggers
  - `/api/trade/queryHoldFundList`
  - `/api/trade/getFundList`

- `click-fund-row` triggers
  - `/api/trade/getFundFlag`
  - `/api/trade/getFundBaseInfoLight`
  - `/api/trade/getFundBaseInfo`

- `click-fund-manager` triggers
  - `/api/trade/getFundManagerInfo`

### 5.4 Page -> initiates / consumes -> Api

- `fund-list-page` consumes
  - `/api/trade/queryHoldFundList`
  - `/api/trade/getFundList`

- `fund-detail-medium-page` initiates / consumes
  - `/api/trade/getFundFlag`
  - `/api/trade/getFundBaseInfoLight`

- `fund-detail-page` initiates / consumes
  - `/api/trade/getFundBaseInfo`
  - `/api/trade/getFundMarketInfoList`
  - `/api/trade/getFundHistoryList`

- `fund-manager-page` initiates / consumes
  - `/api/trade/getFundManagerInfo`

## 6. 本次录制实例数据

这一层不属于标准图谱主层，但建议作为样本运行上下文保留。

### 6.1 实例页面路径

- `#/homepage/products`
- `#/fundList`
- `#/fund/detail/medium`
- `#/funds/detail`
- `#/funds/manager/23087/009576/%E4%B8%9C%E6%96%B9%E7%BA%A2%E6%99%BA%E8%BF%9C%E4%B8%89%E5%B9%B4%E6%8C%81%E6%9C%89%E6%B7%B7%E5%90%88`

### 6.2 实例点击目标

- `全部基金`
  selector:
  `div.dfham-page-item > div.dfham-page-module > div.dfham-link-wrapper.vertical > div.dfham-link-item > div.dfham-link-content > div.dfham-link-title`

- `东方红智远三年持有混合`
  说明：本次录制中的基金列表项实例

- `郭乃幸`
  说明：本次录制中的基金经理名实例

### 6.3 实例接口路径

本次录制中出现的 API URL：

- `/static/files/extension/featuresConstant.json`
- `/api/app/dynamicConfig/json`
- `/api/trade/queryHoldFundList`
- `/api/public/getWarningList`
- `/api/trade/getFundList`
- `/api/trade/getFundFlag`
- `/api/trade/getFundBaseInfoLight`
- `/api/public/getAppMetaImagePrefixUrl`
- `/api/trade/getFundBaseInfo`
- `/api/trade/getTradeDiscountInfo`
- `/api/trade/getTradeDate`
- `/api/public/getSystemAdvert`
- `/api/public/fund/getFundNews`
- `/api/trade/getFundMarketInfoList`
- `/api/trade/getFundHistoryList`
- `/api/trade/getFundManagerInfo`

### 6.4 实例级 Action 映射

- `click-all-funds`
  instance_target_text: `全部基金`
  instance_page_path: `#/homepage/products`

- `click-fund-row`
  instance_target_text: `东方红智远三年持有混合`
  instance_page_path: `#/fundList`

- `click-fund-manager`
  instance_target_text: `郭乃幸`
  instance_page_path: `#/funds/detail`

### 6.5 实例级 Page 进入结果

- `click-all-funds`
  target_page_instance: `#/fundList`

- `click-fund-row`
  target_page_instance_1: `#/fund/detail/medium`
  target_page_instance_2: `#/funds/detail`

- `click-fund-manager`
  target_page_instance: `#/funds/manager/23087/009576/%E4%B8%9C%E6%96%B9%E7%BA%A2%E6%99%BA%E8%BF%9C%E4%B8%89%E5%B9%B4%E6%8C%81%E6%9C%89%E6%B7%B7%E5%90%88`

## 7. 当前待确认项

### 7.1 `fund-detail-medium-page` 是否保留为独立 Page

当前建议：

- V1 先保留

原因：

- 它是实际发生的中间页面
- 对 UI 自动化“去”有价值
- 后续可在更成熟时折叠

### 7.2 列表页主接口是哪个

当前两个候选：

- `/api/trade/queryHoldFundList`
- `/api/trade/getFundList`

需要结合业务语义继续判断主次。

### 7.3 `click-fund-row` 与 `click-fund-manager` 的抽象粒度

当前建议：

- 抽象为通用业务入口动作
- 不保留本次实例文本作为标准 `Action` 名称

## 8. 一句话结论

这份录制样本已经能够产出一版可用的 `Flow / Page / Action / Api` 候选结果，且可以同时保留本次实例数据作为运行上下文。
