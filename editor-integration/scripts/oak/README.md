# 住宅模型与材质

正式运行直接读取已提交的共享几何、外观清单与贴图。离线整理从 editor-integration 运行。使用 Node 22、Bun 1.3.14 和工作区已安装的 @gltf-transform/core 与 extensions 4.4.2、meshoptimizer 1.1.1、three 0.186.0、sharp 0.35.3。

```sh
mkdir -p ../outputs/refine
node --max-old-space-size=3000 scripts/oak/scan.mjs ../outputs/refine/shapes.json
node scripts/oak/compile.mjs ../outputs/refine/shapes.json
bun scripts/oak/inventory.ts ../outputs/refine
bun test --timeout 60000 tests/integration/oak-assemblies.test.ts tests/integration/oak-openings.test.ts apps/editor/lib/model-assets packages/nodes/src/item/oak-surfaces.test.ts
```

- 扫描时校验每个原始文件的 SHA-256，按模型底面中心对齐，在 0.1 毫米精度下比较三角面。重新生成时同时核对面与纹理坐标。首个来源定义默认外观，其他外观只覆盖差异材质槽。自发光、无光照和顶点渐变需单独保留。
- oak-selection.ts 控制通用单件的展示范围。只在造型与用途可替代时精简检索。近似、组合专用和退役构件仍可由组合或旧项目直接引用。保留已发布文件和目录编号。新增来源时先核查安装、承托、开合与挂灯效果。
- oak-structure.ts 只对独立且能匹配结构的构件重建原生节点。灯串引用转换后的节点，换款时保留墙与宿主标识。未拆开的整栋窗组和带孔楼板仍使用专用几何。
- 清单按原始记录和实际放置实例分别计数。测试中对全部组合做结构、材质引用、复制与灯串检查，并逐个生成墙网格检测洞口。另需用浏览器复查外观、替换和保存重开。
- compile.mjs 同步运行 windows.mjs。针对本批矩形窗测量竖框、上亮高度和短竖框，输出 oak-windows.json。组合生成与右侧窗格选项读取同一清单，重复款式只展示一次。来源格式变更时先核对测量规则。普通上传的模型不会自动转换成原生门窗。
- 普通物件的右侧换款与模型库共用已发布记录、名称和缩略图，按分类与安装面匹配。主题类例外在 replace-component.ts 的 styleGroup 中声明。原生门窗用当前几何生成器按标准尺寸与中性材质离屏渲染预览，缓存按款式参数复用。新款无需绘制图标。
