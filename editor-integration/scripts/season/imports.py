import sys
sys.path.insert(0,'scripts/season')
from studio import *
items="""
food_apple_01 红苹果 food
food_avocado_01 牛油果 food
food_ginger_01 鲜姜 food
food_kiwi_01 猕猴桃 food
food_lime_01 青柠 food
food_pomegranate_01 石榴 food
carrot_cake 胡萝卜蛋糕 food
sweet_potato 红薯 food
lemon 黄柠檬 food
wooden_spoon 木汤匙 utensils
garden_hose_wall_mounted_01 壁挂花园水管 gardening
garden_gloves_01 园艺手套 gardening
garden_sprinkler_01 草坪洒水器 gardening
modern_wooden_cabinet 现代木边柜 storage
metal_stool_02 木面金属矮凳 seats
wicker_basket_01 柳编方篮 objects
folding_wooden_stool 折叠木凳 seats
boulder_01 粗面孤石 rocks
rock_07 棱角山石 rocks
rock_09 风化庭石 rocks
rock_moss_set_01 苔藓景石 rocks
stone_01 浅色砾石 rocks
namaqualand_boulder_03 荒漠巨岩 rocks
namaqualand_boulders_01 层叠庭石 rocks
namaqualand_stones_01 扁圆溪石 rocks
fern_02 林下蕨丛 greenery
grass_medium_01 荒野草簇 grass
grass_medium_02 细叶草丛 grass
periwinkle_plant 蔓长春花 blossoms
flower_ursinia 金黄菊丛 blossoms
flower_empodium 黄星花 blossoms
flower_stinkkruid 野生白花 blossoms
shrub_03 疏枝小灌木 bushes
crystalline_iceplant 冰叶日中花 greenery
tree_stump_01 林地树桩 greenery
dead_tree_trunk_02 枯木树干 greenery
"""
for line in items.strip().splitlines():
    id,name,cat=line.split()
    if args and id not in args:continue
    d=cache/id
    if not (d/'authors.json').exists(): continue
    before=set(sc.objects)
    bpy.ops.import_scene.gltf(filepath=str(d/(id+'.gltf')))
    bpy.ops.object.select_all(action='DESELECT')
    meshes=[]
    candidates=[o for o in set(sc.objects)-before if o.type=='MESH']
    if cat in ['greenery','blossoms','bushes','grass','rocks'] and len(candidates)>1:
        # Poly Haven distributes species and rocks as comparison rows. Keep one complete specimen.
        pick=max(candidates,key=lambda o:(len(o.data.vertices),o.name))
        for o in candidates:
            if o!=pick:bpy.data.objects.remove(o,do_unlink=True)
        candidates=[pick]
    for o in sorted(candidates,key=lambda o:o.name):
        if o.type!='MESH':continue
        mat=o.matrix_world.copy()
        o.parent=None
        o.matrix_world=mat
        o.data=o.data.copy()
        o.name=name+' · '+str(len(meshes)+1)
        for i,m in enumerate(o.data.materials):
            m.name='slot_饰面'+str(i+1)
        if id in ('food_ginger_01','sweet_potato','food_avocado_01','food_kiwi_01','food_lime_01','lemon'):
            o.matrix_world=Matrix.Rotation(pi/2,4,'X')@o.matrix_world
        if id=='food_ginger_01':o.matrix_world=Matrix.Scale(.32,4)@o.matrix_world
        if id in ['rock_moss_set_01','namaqualand_boulder_03','dead_tree_trunk_02']:o.matrix_world=Matrix.Scale(.43,4)@o.matrix_world
        meshes.append(o)
    source=dict(id=id,authors=json.loads((d/'authors.json').read_text()))
    mount=wall if cat=='sconces' or 'hose' in id else 'floor'
    tags={'food':'厨房 餐桌 感恩节','gardening':'前院 后院 园艺','objects':'摆件 客厅 卧室','seats':'客厅 门廊','yard':'庭院 前院 后院','utensils':'厨房 餐桌'}.get(cat,'家居 室内')
    if cat in ['greenery','blossoms','bushes','grass','rocks']:
        tags='户外 路边 花境 前院 后院 园林 景观 '+('石头 景石 假山' if cat=='rocks' else '植物 花园')
    publish(meshes,'haven-'+id.lower(),name,json.loads((cache/'ph.json').read_text())[id]['name'],cat,tags,mount,cat=='storage',origin=source,tilt=.54 if cat in ('food','utensils') else .3)
