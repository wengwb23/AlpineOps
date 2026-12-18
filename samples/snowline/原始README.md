# 雪线之上：单人全栈仿真平台 v1.0

这是一个能独立运行的课程项目原型：L1 ODD 评估 → L2 车队调度 → L3 事件模拟 → 反馈重规划。

## 环境
- Python 3.10+
- 核心算法只依赖标准库
- 生成 PNG 图表需安装 `matplotlib`：`python -m pip install matplotlib`

## 快速开始
在解压后的项目根目录运行：

```bash
python -m src.l1_odd_engine.run
python -m src.l2_dispatcher.run_demo
```

模拟道路封闭并重规划：
```bash
python -m src.l3_vehicle.simulate_event --event block_edge --edge-id E06
python -m src.l1_odd_engine.run
python -m src.l2_dispatcher.run_demo
```

模拟车辆故障：
```bash
python -m src.l3_vehicle.simulate_event --event vehicle_failure --vehicle-id V1
python -m src.l1_odd_engine.run
python -m src.l2_dispatcher.run_demo
```

模拟新增订单：
```bash
python -m src.l3_vehicle.simulate_event --event new_order
python -m src.l1_odd_engine.run
python -m src.l2_dispatcher.run_demo
```

## 文件说明
- `docs/统一数据接口与系统设计规范_v1.0.md`：整个系统的统一接口契约
- `data/road_network.json`、`conditions.json`：底图和路况输入
- `data/orders.csv`、`vehicle_profile.json`、`vehicle_status.json`：订单与车辆输入
- `output/feasible_graph.json`：L1 输出
- `output/dispatch_plan.json`：L2 输出
- `output/conditions_observed.json`：L3 模拟观测输出
- `experiments/`：对照指标、路线摘要与图表

## 重要边界
所有数据都是模拟的。L3 是软件级事件模拟，不是实车控制。当前 L2 使用 Dijkstra + 贪心插入 + 模拟退火，不保证全局最优；ODD 规则是演示级逻辑，不构成自动驾驶安全认证。
