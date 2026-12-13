# 节日、庭院和住宅资产

从 editor-integration 运行。已在 Mac 使用 Blender 5.2.2、Bun 1.3.14、Python 3 和 curl。将 Blender 加入 PATH，使用 Python 3.9 以上。下列命令会重新生成这一批资产，先保留手工改动。

```sh
set -e
python3 scripts/season/fetch.py ../outputs/season $(node -p "require('./apps/editor/lib/model-assets/season.json').filter(r=>r.origin).map(r=>r.origin.id).join(' ')")
for batch in trees decor fall festival garden home imports
do
  blender -b -t 4 --factory-startup --python-exit-code 1 -P scripts/season/$batch.py --
done
bun scripts/season/publish.ts
blender -b -t 4 --factory-startup --python-exit-code 1 -P scripts/season/sets.py --
bun scripts/season/gallery.ts
bun test --timeout 90000 tests/integration/{season-library,oak-assemblies,oak-openings,assemblies,component-thumbnail}.test.ts apps/editor/lib/model-assets packages/nodes/src/item/oak-surfaces.test.ts
```

- studio.py 使用米制，正面朝负 Y。单件输出到 apps/editor/public/backlot/season，元数据和工程写到 ../outputs/season。下载脚本按原始清单核对 MD5，重建前检查是否有 Skip。外部模型及作者见 [来源表](SOURCES.md)。
- publish.ts 校验模型、缩略图与分类，生成 season.json。sets.py 用同一套布置生成组合预览和编辑器数据。住宅使用原生墙、楼板、门窗、屋顶与单件，住宅工程用于预览，编辑器材质和光照可能有差异。挂饰跟随树木包围盒调整位置，不模拟枝头挂钩。未预装灯串。
- gallery.ts 写出来源表和可离线搜索的 ../outputs/season/资产图册.html。重新生成后检查冠形、墙挂方向、搁板高度和组合替换。常绿树保持自然收尖，用短内枝填枝层空隙。相同造型只改色或缩放时复用原模型。

## 款式与使用位置参考

树形和尺寸参考 [Balsam Hill 的摆放建议](https://www.balsamhill.com/inspiration/how-to-choose-the-right-christmas-tree-height)、[门廊盆松](https://www.balsamhill.com/f/coloma-golden-pine-potted-artificial-christmas-trees)及 [Pottery Barn](https://www.potterybarn.com/pages/accessories-decor/our-favorite-christmas-trees/)。庭院参考 [West Elm 户外家具](https://www.westelm.com/shop/outdoor/porto-outdoor-furniture/)和 [宾州州立大学观赏草指南](https://extension.psu.edu/warm-season-native-ornamental-grasses-for-the-home-garden)。

季节布置参考 [CB2 万圣节](https://www.cb2.com/holiday/halloween/)、[Crate & Barrel 感恩节](https://www.crateandbarrel.com/holiday/thanksgiving/)、[West Elm 情人节](https://www.westelm.com/shop/holidays/valentines-day-gifts/)、[Target 圣帕特里克节](https://www.target.com/c/decorations-party-supplies/st-patrick-s-day/-/N-5xt1zZ5m7fn)与 [Home Depot 独立日](https://www.homedepot.com/b/Holiday-Decorations-Seasonal-Decorations/Yard-Decoration/Fourth-of-July/N-5yc1vZch29Z1z0rfxpZ1z1u344)。商店页面仅用于研究产品形态和尺度。
