# 部件缩略图

建造工具、模型库和属性栏统一使用 `@pascal-app/editor/thumbnails`。新增部件时先确定哪份数据定义款式，让缩略图和实际放置共用它。

- 普通模型在目录资产上提供 `thumbnail`，从同一目录筛选可替换项。尺寸、材质和贴图仍由各自的控制项管理。
- 参数化部件提供 `defaults`、`schema` 和 `geometry` 后，共用控件可以在空场景上下文生成样件。属性栏的单选枚举会识别 style、type、shape、profile、variant、preset 等常用造型字段。单位、朝向等操作项可以继续用文字。
- 自定义渲染器可以在节点定义中声明 `editor:thumbnail`。已经有预览图时复用原图。需要父节点或子部件时用 `sample` 提供样件参数，或用 `build` 返回独立的 Three.js 几何或对象。不要将当前场景里的对象交给构建器，渲染后会释放样件几何。
- 共用面板在单选时优先使用资产图或扩展图片，也可从场景里已显示的几何生成预览。空容器、未加载的文件和无法渲染的对象保留原有图标。多选或多个字段匹配同一组选项时避免猜测目标字段。

例如，带有自定义编织样式和预览图的部件可以在注册时声明如下配置。字段列表会覆盖默认的枚举识别规则。

```ts
import { THUMBNAIL_EXTENSION, type ThumbnailSpec } from '@pascal-app/editor/thumbnails'

const extensions = {
  [THUMBNAIL_EXTENSION]: {
    fields: ['weave'],
    image: (node) => weaveImages[node.weave],
  } satisfies ThumbnailSpec<CanopyNode>,
}
```

当一款对应多个参数时，可用 `styles(node)` 返回带有 `id`、`label`、`selected`、`patch` 和可选 `thumbnail` 的候选。共用面板负责显示、选中和应用变更。通过 `patch` 提供可编辑参数，保留原对象的标识和挂载关系。自绘控件可以直接使用 `ComponentStyleCard`。预览本身不会建立跨类别替换关系。

新增部件后在 `editor-integration` 下构建节点包并检查注册与样件。

```sh
node_modules/.bin/tsgo --build packages/nodes
bun test packages/editor/src/lib/component-preview.test.ts tests/integration/component-thumbnail.test.ts
```

浏览器里对照放置入口和属性栏，切换款式、撤销、保存重开。核对造型、显示语言、原有尺寸与挂载位置。
