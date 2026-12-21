"""Blender 5.2 background script. Pass the pinned Quaternius GLB and optional .blend output after --."""
import bpy
import hashlib
import sys
from math import cos, sin, pi
from pathlib import Path
from mathutils import Vector

source, *save = sys.argv[sys.argv.index('--') + 1:]
if hashlib.sha256(Path(source).read_bytes()).hexdigest() != '4c748767741a3e495d89667b9a218b690ba9810b9517a12e960780e3ca72c4e9':
    raise ValueError('Use the in-place file specified in walkers/credits.md')
out = Path(__file__).resolve().parents[1] / 'apps/editor/public/walkers'
out.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()), bone_heuristic='BLENDER')
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for obj in list(bpy.data.objects):
    if obj != rig:
        bpy.data.objects.remove(obj, do_unlink=True)
clips = {'Idle_Loop', 'Walk_Loop', 'Sprint_Loop', 'Jump_Loop', 'Crouch_Idle_Loop',
         'Crouch_Fwd_Loop', 'Sitting_Enter', 'Sitting_Idle_Loop', 'Sitting_Exit'}
rig.animation_data.action = None
for track in list(rig.animation_data.nla_tracks):
    if track.name not in clips:
        rig.animation_data.nla_tracks.remove(track)
for action in list(bpy.data.actions):
    if action.name not in clips:
        bpy.data.actions.remove(action)
bpy.context.scene.frame_set(0)
mat = bpy.data.materials.new('Cotton')
mat.use_nodes = True
tree = mat.node_tree
shader = tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .86
color = tree.nodes.new('ShaderNodeVertexColor')
color.layer_name = 'Dye'
tree.links.new(color.outputs[0], shader.inputs['Base Color'])

# Profiles are ellipses along a bone. Adjacent profiles share vertices.
class Tailor:
    def __init__(self):
        self.verts, self.faces, self.colors, self.weights = [], [], [], {}

    def shape(self, bone, dye, center, axis, rings, sides=14):
        rotation = Vector((0, 0, 1)).rotation_difference(Vector(axis))
        first = len(self.verts)
        rgb = tuple(int(dye[i:i+2], 16)/255 for i in (0, 2, 4)) + (1,)
        for j, (z, w, d) in enumerate(rings):
            start = len(self.verts)
            for i in range(sides):
                a = i*2*pi/sides
                self.verts.append(Vector(center) + rotation @ Vector((w*cos(a), d*sin(a), z)))
                self.colors.append(rgb)
                if j:
                    p, q = start+i, start+(i+1)%sides
                    self.faces.append((p-sides, q-sides, q, p))
        self.faces.extend([tuple(reversed(range(first, first+sides))), tuple(range(start, start+sides))])
        self.weights.setdefault(bone, []).extend(range(first, len(self.verts)))

    def oval(self, bone, dye, center, radii):
        w, d, h = radii
        self.shape(bone, dye, center, (0,0,1),
                   [(h*sin(i*.37),w*cos(i*.37),d*cos(i*.37)) for i in range(-4,5)])

    def limb(self, bone, dye, start, end, r, t):
        a, b = Vector(start), Vector(end)
        length = (b-a).length
        self.shape(bone, dye, a, b-a, [(-r*.6,r*.55,r*.55),(0,r,r),
                   (length*.32,r*.98,r*.98),(length,t,t),(length+t*.55,t*.65,t*.65)])

    def finish(self, name, skin=True):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        col = mesh.color_attributes.new(name='Dye', type='BYTE_COLOR', domain='POINT')
        for datum, rgb in zip(col.data, self.colors):
            datum.color_srgb = rgb
        mesh.materials.append(mat)
        for poly in mesh.polygons:
            poly.use_smooth = len(poly.vertices) == 4
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        if skin:
            obj.parent = rig
            for key, indices in self.weights.items():
                obj.vertex_groups.new(name=key).add(indices, 1, 'REPLACE')
            obj.modifiers.new('Skeleton','ARMATURE').object = rig
        return obj

def mannequin(name, shirt, pants, hair, skin, girth, shoulders, head, style):
    t = Tailor()
    ink, cream = '252937', 'f6ebd4'
    hips, chest = girth*.18, shoulders*.209
    t.oval('pelvis',pants,(0,.03,.927),(hips,.136*girth,.137))
    t.shape('spine_01',shirt,(0,.014,0),(0,0,1),[
        (.948,hips*.94,.137*girth),(.98,hips*1.06,.151*girth),
        (1.13,hips,.154*girth),(1.27,chest*.92,.138*girth)])
    t.shape('spine_03',shirt,(0,.012,0),(0,0,1),[
        (1.17,hips*.98,.155*girth),(1.32,chest,.15*girth),
        (1.435,chest,.13),(1.494,.115,.092)])
    t.oval('neck_01',skin,(0,.003,1.531),(.065,.066,.105))
    t.oval('spine_03',cream,(0,.006,1.483),(.094,.102,.026))
    # Front placket and asymmetric pocket
    t.oval('spine_03',cream,(-.084,-.123*girth,1.349),(.043,.015,.046))
    def face(dye,x,y,z,w,d,h):
        t.oval('Head',dye,(x*head,y*head,1.56+z*head),(w*head,d*head,h*head))
    face(skin,0,-.014,.096,.108,.114,.136)
    face(hair,0,.03,.131,.117,.103,.125)
    face(hair,0,-.022,.197,.116,.122,.073)
    face(hair,-.052,-.087,.177,.064,.05,.043)
    face(skin,0,-.127,.082,.016,.022,.02)
    if style in ('bun','pony'):
        face(hair,0,.125,.178,.068,.068,.065)
        if style == 'pony':
            face(hair,0,.147,.079,.05,.05,.106)
    if style == 'cap':
        face(shirt,0,-.01,.216,.129,.132,.075)
        face(cream,0,-.132,.194,.114,.077,.012)
    if style == 'beard':
        face(hair,0,-.076,.021,.083,.054,.059)
    for side, s in [('l',1),('r',-1)]:
        face(ink,s*.043,-.117,.108,.01,.008,.015)
        face(skin,s*.105,-.004,.099,.021,.018,.031)
        if style == 'braids':
            face(hair,s*.115,.038,.06,.043,.038,.1)
        def joint(key):
            return rig.data.bones[key+'_'+side].head_local.copy()
        a,b,c = [joint(k) for k in ('upperarm','lowerarm','hand')]
        t.oval('upperarm_'+side,shirt,a,(.083*shoulders,.089*shoulders,.082*shoulders))
        t.limb('upperarm_'+side,shirt,a,b,.081*shoulders,.056*girth)
        t.limb('lowerarm_'+side,shirt,b,c,.065*girth,.043*girth)
        t.limb('lowerarm_'+side,cream,b.lerp(c,.91),c,.047*girth,.047*girth)
        t.oval('hand_'+side,skin,c+Vector((s*.065,0,0)),(.088,.045,.036))
        t.oval('hand_'+side,skin,c+Vector((s*.045,-.034,-.014)),(.047,.019,.019))
        a,b,c = [joint(k) for k in ('thigh','calf','foot')]
        t.limb('thigh_'+side,pants,a,b,.099*girth,.073*girth)
        t.limb('calf_'+side,pants,b,c,.078*girth,.055*girth)
        t.oval('foot_'+side,ink,(c.x,-.035,.068),(.07,.145,.066))
        t.oval('foot_'+side,cream,(c.x,-.04,.025),(.073,.149,.025))
    return t.finish(name)

bodies = [
    mannequin('Cedar','137f83','27364c','432e2a','e2a579',1,1.06,1,'short'),
    mannequin('Maple','c85339','353c55','382631','bd7953',.88,.84,1,'pony'),
    mannequin('Oak','41669a','333944','c4c1b8','e5a57c',1.16,1.08,.99,'beard'),
    mannequin('Lilac','885382','313648','ded7cd','c68967',1.08,.9,1,'bun'),
    mannequin('Sun','e99923','375478','543423','b8734b',.97,.94,1.33,'cap'),
    mannequin('Berry','bf4868','36436b','4b3429','e6a77d',.91,.87,1.34,'braids'),
]
bpy.ops.export_scene.gltf(filepath=str(out/'cast.glb'),export_animation_mode='ACTIONS',
                           export_force_sampling=True,export_optimize_animation_size=True)
if save:
    for obj in bodies[1:]:
        obj.hide_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(save[0]).resolve()))
