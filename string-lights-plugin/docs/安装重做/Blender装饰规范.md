# AI 建模交付规范 · 灯串

建模时把默认灯位随 GLB 一起交付。系统内置的可变尺寸窗、屋檐等继续从组件本身获得路径。用户只需选灯、点物品、装灯和完成。

## 多部位物件及预装灯串

使用 oak-native-assets 技能交付时，按需要独立编辑的部位划分安装区。例如树干与树冠可共用一个物品，树干用 wrap 缠绕，树冠与灌木用 scatter 随机。其他规则是 attach 附着、clip 夹住、stake 地插。多个区域可以共用同一规则。同一实体可绑定多串灯。

制作脚本将安装区写入 GLB 顶层空物体 OAK_LIGHT_ZONES 的 oakLightZones 属性和制作清单，编译器核对后存入宿主 metadata.lightZones。区域定义以技能的 references/zones.md 和插件 src/light-zones.ts 为准。单独上传 GLB 没有住宅的实例关系。用 bridge.py 的 --blend 读取标准文件或 --recipe 构建。每一串都有独立原生节点，分区内的灯通过 lightZone 保存区号、名称和规则，支持从宿主找回。禁止把需要编辑的灯串并入静态模型。

## 单导向物件的默认路径或灯位

在 Blender 场景的顶层放一个名为 `OAK_LIGHTS` 的空物体。保持原点、零旋转、单位缩放，无网格。自定义属性 `oakLights` 是 JSON 字符串。一个静态模型一份，所有灯款复用。只存位置，不存灯具、颜色或发光效果。

| mode | points 含义 | 制作要点 |
| --- | --- | --- |
| path | 从起点到终点的一条线 | 沿横梁给出折点。缠绕时按走线顺序直接给出螺旋路径 |
| loop | 首尾自动相连 | 伞沿、闭合装饰框，至少三个不同点，末尾不重复起点 |
| points | 逐个灯位，不显示线 | 树冠、花环等提前布好疏密自然的灯点，选普通灯串 |

每份 2 至 512 个点。用 GLB 场景坐标，米制，Y 向上。Blender 场景为米制、整场导出且开启 Y Up 时，先把网格局部顶点乘以物体世界矩阵，再将 Blender 世界坐标 (x, y, z) 写成 (x, z, -y)。同一段不要重复相邻点。支撑处贴在可见外观上，允许跨过窄缝。避免整排离开模型或埋到模型里面。

## 供 AI 调用的 Blender 示例

`world_points` 由建模脚本直接提供，按网格的装饰顺序排列。先清理上一轮同名空物体，避免 Blender 自动改名。下面使用闭环。

```python
import bpy, json
guide = bpy.data.objects.new("OAK_LIGHTS", None)
bpy.context.scene.collection.objects.link(guide)
guide["oakLights"] = json.dumps({
    "mode": "loop",
    "points": [[x, z, -y] for x, y, z in world_points],
}, allow_nan=False)
bpy.ops.export_scene.gltf(filepath=output_glb, export_format="GLB",
                          export_yup=True, export_extras=True)
```

导出后回读 GLB，确认场景根节点包含该空物体及属性。核对坐标与模型实物位置一致，旋转、缩放后试装一遍。单独的灯头灯座模型仍走灯款库。导出普通 GLB，关闭 Draco 压缩。导入会拒绝格式有误的灯位。已装好的旧串保留，未写灯位且没有内置装法的道具可自由绘制。不要用包围盒代替可见外沿。

[项目原有太阳伞的 Blender 示例](../../../outputs/lights/s20/host-focus/blender/export_umbrella.py) · [导出样本](../../../outputs/lights/s20/host-focus/blender/patio-umbrella-oak-lights.glb) · [35 号住宅试装](../../../outputs/lights/s20/host-focus/umbrella-35.jpg)
