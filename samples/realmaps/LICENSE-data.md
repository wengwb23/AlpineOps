# OpenStreetMap 数据来源与许可

本目录 kanas.osm、lhasa.osm 及其在 app/static/realmaps 中的数据库提取成果源自 © OpenStreetMap contributors。数据依据 Open Database License 1.0（ODbL）提供。

版权与署名：https://www.openstreetmap.org/copyright

许可文本：https://opendatacommons.org/licenses/odbl/1-0/

原始下载来源、快照日期、校验哈希和处理统计见 app/static/realmaps/catalog.json。处理规则：裁取范围内的已有道路顶点，按共享 OSM 节点拆分；保留道路折线与单行方向；排除 motorway、步道等不适用分类及指定 access/driveway 道路；配送图选取最大强连通分量。未补造道路、未获取高程或实时道路状态。

生成的订单、车辆和业务参数均为仿真内容，不能作为真实物流需求或道路安全评估依据。应用程序代码与界面不因这一数据许可说明自动获得新的授权。
