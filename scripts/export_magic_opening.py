import bpy, os, json, math
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bpy.ops.wm.open_mainfile(filepath=ROOT+'/角色设定+分镜/场景/开头/魔法书_风起与旅程展开.blend')
scene=bpy.context.scene
camera=scene.camera
lenses=[]
for frame in range(1,221):
    scene.frame_set(frame)
    lenses.append(camera.data.lens)
scene.frame_set(1)
for image in bpy.data.images:
    if image.name.startswith('texture_pbr_20250901'):
        limit=2048 if image.name == 'texture_pbr_20250901' else 1024
        w,h=image.size
        if max(w,h)>limit:
            factor=limit/max(w,h)
            image.scale(round(w*factor),round(h*factor))
            image.pack()
bpy.ops.object.select_all(action='DESELECT')
stage=set(bpy.data.collections['04_预览摄影棚_网页不必导出'].all_objects)
for obj in scene.objects:
    if obj not in stage or obj==camera: obj.select_set(True)
out=ROOT+'/public/models/magic-opening'
os.makedirs(out,exist_ok=True)
# Export a unified scene animation, not unrelated actions left in the source file.
props=bpy.ops.export_scene.gltf.get_rna_type().properties
args=dict(filepath=out+'/magic-opening.glb',export_format='GLB',use_selection=True,
    export_cameras=True,export_animations=True,export_frame_range=True,
    export_force_sampling=True,export_animation_mode='SCENE',export_yup=True)
if 'export_image_quality' in props: args['export_image_quality']=85
bpy.ops.export_scene.gltf(**args)
with open(out+'/camera.json','w') as f:
    json.dump({'fps':30,'lastFrame':220,'openFrame':30,'holdFrame':204,
               'sensorWidth':camera.data.sensor_width,'lenses':lenses}, f)
print('EXPORTED',out)
