import type { Locale } from './messages'
import { translateLabel } from './messages'

const messages: Record<string, string> = {
  'installed {0} tons = {1}% of the {2}-ton Manual J-lite load — exceeds the Manual S 115% band (stock unit steps after the ≤5-ton split); verify selection':
    '已安装制冷量为 {0} 冷吨，相当于简化 Manual J 负荷（{2} 冷吨）的 {1}%，超过 Manual S 的 115% 上限。按每台不超过 5 冷吨拆分后采用现有设备规格，请核实选型。',
  'cooling load takes {0} condensers — ONE air handler/duct system drawn (single indoor coil/exchanger assumption; multi-system zoning not modeled, Manual S/D govern) — verify':
    '冷负荷需要 {0} 台冷凝机组，图中只绘制了一套空气处理机和风管。模型假定使用单个室内盘管或换热器，未模拟多系统分区，请按 Manual S/D 核实。',
  "heat-pump point is {0} m from the nearest exterior wall — beyond the 25 ft service reach (NEC 210.63); verify the outdoor unit's spot":
    '热泵定位点距最近外墙 {0} 米，超过 25 英尺的检修覆盖距离（NEC 210.63），请核实室外机位置。',
  'Wall {0}: near-parallel contact with {1} (< ~17°) — not framed as a junction, verify the drawing':
    '墙 {0} 与 {1} 近乎平行接触（夹角小于约 17°），模型未按交接点构造，请核实图纸。',
  'Wall {0}: run shorter than its junction insets — framing re-extends to the {1}cm minimum, verify':
    '墙 {0} 的长度不足以容纳交接处退距，框架已延伸至最小长度 {1} 厘米，请核实。',
  'Wall {0}: {1} studs ({2}m) exceed the {3}m drawn wall — framing is drawn compressed to {4}; deepen the wall to {5}m for true {6} or drop to 2x4':
    '墙 {0} 的 {1} 规格立柱深度为 {2} 米，超过图示墙厚 {3} 米，框架在图中压缩至 {4}。要采用实际 {6} 规格，请将墙厚增至 {5} 米，或改用 2×4 规格。',
  'device “{0}”: mount height clamped to {1} m — receptacles live in [{2}, {3}] m':
    '设备“{0}”的安装高度已调整至 {1} 米，插座的高度范围为 {2} 至 {3} 米。',
  'device “{0}”: mount height clamped to {1} m — switches live in [{2}, {3}] m (NEC 404.8(A) 6\'7" max)':
    '设备“{0}”的安装高度已调整至 {1} 米，开关的高度范围为 {2} 至 {3} 米（NEC 404.8(A)，最高 6 英尺 7 英寸）。',
  '{0} mixed CMU/framed wall: assembly layers follow the CMU treatment for the whole wall (v1)':
    '{0} 面混凝土砌块与框架混合墙的构造层均按整面砌块墙处理（第 1 版）。',
  '{0} mixed CMU/framed walls: assembly layers follow the CMU treatment for the whole wall (v1)':
    '{0} 面混凝土砌块与框架混合墙的构造层均按整面砌块墙处理（第 1 版）。',
  'mixed wall butts at corners — verify tie detail (wall {0}, start)':
    '不同构造的墙体在转角处对接，请核实拉结构造（墙 {0}，起点）。',
  'mixed wall butts at corners — verify tie detail (wall {0}, end)':
    '不同构造的墙体在转角处对接，请核实拉结构造（墙 {0}，终点）。',
  'opening crosses the CMU/framing seam — verify detail (door {0})':
    '门洞跨越混凝土砌块墙与框架交界处，请核实节点详图（门 {0}）。',
  'opening crosses the CMU/framing seam — verify detail (window {0})':
    '窗洞跨越混凝土砌块墙与框架交界处，请核实节点详图（窗 {0}）。',
  'guessed from timezone {0}': '根据时区 {0} 推断',
  'US locale ({0}), unknown state': '美国区域设置（{0}），州未知',
  'Canadian locale ({0}), unknown province': '加拿大区域设置（{0}），省份未知',
  'non-US locale ({0})': '美国以外的区域设置（{0}）',
  'no locale signal': '缺少区域设置信息',
  'Pick a US state for code-informed sizing; INTL uses conservative generic defaults.':
    '选择美国州可按当地规范确定尺寸；国际配置采用保守的通用默认值。',
  'Remove edge {0}': '移除路段 {0}',
  'Merge node {0} into {1}': '将节点 {0} 合并到 {1}',
  'Repair style on {0}': '修复 {0} 的道路样式',
  'Snap {0} to {1}': '将 {0} 吸附到 {1}',
  'Create crossing at {0}': '在 {0} 创建交叉口',
  'Remove isolated node {0}': '移除孤立节点 {0}',
  'Rebuild junction {0}': '重建路口 {0}',
  'The nodes are {0} m apart at a compatible level. Incident edges and junction state will use {1}.':
    '两个节点标高相容，相距 {0} 米。相连路段和路口状态将使用节点 {1}。',
  'Replace missing active style {0} with {1}.': '将缺失的当前样式 {0} 替换为 {1}。',
  'Replace missing style {0} with {1}.': '将缺失的样式 {0} 替换为 {1}。',
  'One or both endpoint nodes are missing.': '一个或两个端点节点缺失。',
  'The edge loops back to the same node.': '路段的两个端点是同一个节点。',
  'Its plan length is below {0} m.': '路段的平面长度小于 {0} 米。',
  'It duplicates edge {0}.': '它与路段 {0} 重复。',
  'Move the dangling endpoint {0} m to the compatible road centerline and split that edge at the new T-junction.':
    '将悬空端点移动 {0} 米至标高相容的道路中心线，并在新建的丁字路口拆分路段。',
  'Split {0} and {1} at their same-level centerline crossing and connect all four approaches.':
    '在同一标高的中心线交点拆分 {0} 和 {1}，连接四个来向。',
  'No road edge references this node; its stale junction record is removed too.':
    '没有路段引用此节点，同时移除其失效的路口记录。',
  'No road edge references this node.': '没有路段引用此节点。',
  'Restore default road styles': '恢复默认道路样式',
  'Repair active road style': '修复当前道路样式',
  'The graph had no usable style presets, so the built-in road styles will be restored.':
    '路网没有可用的样式预设，将恢复内置道路样式。',
  'Regenerate editable junction classification, primary-road candidates, and curb corners from the cleaned topology.':
    '根据清理后的路网重新生成可编辑的路口类型、主路候选和路缘转角。',
  'Remove the obsolete junction record because this node is no longer a multi-approach junction.':
    '此节点已不再连接多个来向，移除过期的路口记录。',
  'No floor slabs on this level — rooms have no floor to derive':
    '本楼层没有楼板，无法为房间推导楼板结构。',
  'Room "{0}" has no floor slab under it': '房间“{0}”下方缺少楼板。',
  'Framing node has no level': '结构框架未关联楼层。',
  'Curved wall skipped (framing for curved walls lands later)':
    '已跳过弧形墙，当前版本尚不支持其框架。',
  'Roof is framed by the X-ray on another storey': '屋顶框架由另一楼层的结构透视生成。',
  'Ground floor is slab-on-grade — the Foundation system draws the slab field, vapor retarder and footings':
    '首层采用地坪板，基础系统绘制板体、防潮层和基础底座。',
  'Ground floor is slab-on-grade — enable Foundation to see the slab field, vapor retarder and footings':
    '首层采用地坪板，启用基础系统可查看板体、防潮层和基础底座。',
  'duplicate service point ({0}) — extra node ignored': '服务点重复（{0}），已忽略多余节点。',
  'duplicate device node ({0}) — extra node ignored': '设备节点重复（{0}），已忽略多余节点。',
  "duplicate zone “{0}” shares “{1}”'s polygon — merged (classified once, not twice)":
    '区域“{0}”与“{1}”边界相同，已合并并仅分类一次。',
  '{0} duplicate overlapping walls skipped (framed once, not twice)':
    '已跳过 {0} 面重复墙，只生成一组框架。',
  '{0} duplicate overlapping wall skipped (framed once, not twice)':
    '已跳过 {0} 面重复墙，只生成一组框架。',
  'zone “{0}” reads as open-air — no smoke alarm placed (R314); rename if it is conditioned space':
    '区域“{0}”被识别为露天空间，未放置烟雾报警器（R314）；如果是室内调温空间，请调整区域名称。',
  'no indoor zones on this level — {0} derived from rooms; draw zones here or X-ray the storey that has them':
    '本层没有室内区域。{0} 需要根据房间推导；请绘制区域，或在已有区域的楼层使用结构透视。',
  'all zones on this level are outdoor — no conditioned space to serve':
    '本层区域均在室外，没有需要供暖或制冷的室内空间。',
  'no habitable rooms on this level (garage/hallway zones only) — HVAC has no conditioned space to serve':
    '本层只有车库或走廊等非居住区域，没有需要暖通服务的调温空间。',
  'Placed plumbing fixtures on another storey — X-ray that level for its plumbing':
    '给排水器具位于另一楼层，请在该层查看管线。',
  'Upper-storey drains need a riser to the storey below — not modeled; runs shown end at the drain main':
    '上层排水需要连接下一层的立管，模型未包含该立管；图示支路止于排水干管。',
  'interior-storey ducts run in soffits/floor webs — verify':
    '中间楼层的风管布置在吊顶或楼板腹部空间内，请核实。',
  'no exterior wall — condenser row placed at the anchor, verify':
    '缺少外墙，冷凝器组放在锚点处，请核实位置。',
  'condenser row exceeds the exterior wall — verify placement':
    '冷凝器组超出外墙范围，请核实位置。',
  'condenser for this storey drawn at its floor elevation — grade mounting not modeled; verify':
    '本层冷凝器绘制在楼面标高，未模拟落地安装，请核实。',
  'return trunk cannot clear the supply riser — verify routing':
    '回风干管无法避开送风立管，请核实走向。',
  'return drop cannot clear walls in {0} — verify routing':
    '回风下引管无法避开“{0}”内的墙体，请核实走向。',
  'return grille cannot fully clear the supply ducts in {0} — verify placement':
    '“{0}”内的回风口无法完全避开送风管，请核实位置。',
  'heat-pump point is inside {0} — the outdoor unit belongs outside; move it or it will be drawn indoors':
    '热泵点位在“{0}”内部，请将室外机移至室外，否则将绘制在室内。',
  'AC disconnect #{0} sits in a door/window rough opening — move the unit clear (NEC 440.14)':
    '空调隔离开关 #{0} 位于门窗预留洞口内，请将设备移开（NEC 440.14）。',
  'device “{0}” sits in a door/window rough opening — snapped clear':
    '设备“{0}”位于门窗预留洞口，已移至洞口外。',
  'device “{0}”: override wall {1} is not framed — using the derived spot':
    '设备“{0}”指定的墙体 {1} 没有框架，改用推导位置。',
  'wall {0}: receptacle spacing exceeds NEC 210.52 (moved outlet leaves a >12ft gap)':
    '墙体 {0} 的插座间距超过 NEC 210.52 要求；移动插座后间距超过 12 英尺。',
  'alarm interconnect modeled per storey — R314.4 requires interconnection across the dwelling; verify the cross-storey chain':
    '报警器互联按楼层建模。R314.4 要求整套住宅互联，请核实跨层连接。',
  'water-pipe bond (NEC 250.104) not modeled — no water service entry visible; bond the metal water line at its entry':
    '未模拟水管等电位连接（NEC 250.104），未找到进水位置；请核实金属给水管入户处的连接。',
  'grounding electrode system modeled per storey — a dwelling service has ONE electrode system (NEC 250.53/250.58); verify the single grade-level GES':
    '接地极系统按楼层建模，而住宅进户应共用一套接地极系统（NEC 250.53/250.58），请核实地面层的统一系统。',
  'Water-heater safety hardware not modeled on the schematic (room-category) path — T&P valve + discharge, drain pan, seismic strapping per P2803/P2801; place real fixtures or verify at install':
    '按房间类型生成的示意图不含热水器安全附件。请按 P2803/P2801 核实温压安全阀和排放管、接水盘及抗震固定，并放置实际器具或现场确认。',
  'air handler in garage — M1602.2(1) forbids garage return air; provide a sealed return + R302.5.2 duct protection — verify':
    '空气处理机位于车库。M1602.2(1) 禁止使用车库回风，请核实密封回风和 R302.5.2 要求的风管防护。',
  'AC disconnect + whip not mounted — no exterior wall face for the box (NEC 440.14) — verify':
    '没有可安装箱体的外墙面，未安装空调隔离开关和软管（NEC 440.14），请核实。',
  'braced wall line {0} ({1} walls, {2}m): CS-WSP continuous sheathing assumed — R602.10 panel length/spacing not verified':
    '支撑墙线 {0}（{1} 面墙，{2} 米）采用连续 CS-WSP 护面板假设；尚未核实 R602.10 的板长和间距。',
  'braced wall line {0} ({1} wall, {2}m): CS-WSP continuous sheathing assumed — R602.10 panel length/spacing not verified':
    '支撑墙线 {0}（{1} 面墙，{2} 米）采用连续 CS-WSP 护面板假设；尚未核实 R602.10 的板长和间距。',
  'CS-WSP continuous sheathing assumed — R602.10 panel length/spacing not verified':
    '采用连续 CS-WSP 护面板假设；尚未核实 R602.10 的板长和间距。',
  'kitchen “{0}”: countertop receptacles (NEC 210.52(C)) not modeled — no placed counter/sink item pins the counter wall; verify counter runs':
    '厨房“{0}”未模拟台面插座（NEC 210.52(C)）。没有已放置的台面或水槽可定位墙面，请核实台面布置。',
  'cooling selection {0} tons sits outside the Manual S 95–115% band for the {1}-ton Manual J-lite load (stock half-ton steps / 1.5-ton floor) — verify equipment selection (M1401.3)':
    '所选制冷量 {0} 冷吨超出 Manual S 对 {1} 冷吨简化 Manual J 负荷规定的 95–115% 区间。设备按半冷吨分档，最低 1.5 冷吨，请核实选型（M1401.3）。',
  'braced wall lines': '支撑墙线',
  warnings: '警告',
}

const templates = Object.entries(messages)
  .filter(([key]) => key.includes('{0}'))
  .map(([key, text]) => {
    const parts = key.split(/\{\d+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    return { pattern: new RegExp('^' + parts.join('(.+?)') + '$', 's'), text }
  })

export function pluginDiagnostic(locale: Locale, source: string): string {
  if (locale === 'en') return source
  if (Object.hasOwn(messages, source)) return messages[source]!
  const attachment = /^(.*) Also removes (\d+) attached asset references?\.$/s.exec(source)
  if (attachment)
    return (
      pluginDiagnostic(locale, attachment[1]!) + '同时移除 ' + attachment[2] + ' 个关联资产引用。'
    )
  for (const { pattern, text } of templates) {
    const match = pattern.exec(source)
    if (match) return text.replace(/\{(\d+)\}/g, (_, n) => match[Number(n) + 1]!)
  }
  return translateLabel(locale, source)
}
