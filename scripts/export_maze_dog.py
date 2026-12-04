from pathlib import Path

import bpy


PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_PATH = PROJECT_ROOT / "public" / "models" / "my-dog" / "my-dog-animations.glb"
TEXTURE_SIZE = 1024


def main():
    dog_mesh = bpy.data.objects.get("node_0")
    rig = bpy.data.objects.get("rig")
    if dog_mesh is None or rig is None:
        raise RuntimeError("Expected node_0 mesh and rig armature in the source blend file")

    expected_actions = {"Dog_Walk", "Dog_Sit", "Dog_Sleep"}
    missing_actions = expected_actions.difference(bpy.data.actions.keys())
    if missing_actions:
        raise RuntimeError(f"Missing dog actions: {sorted(missing_actions)}")

    # The source textures are 4096px. The dog occupies only a small part of the
    # browser scene, so a 1024px runtime copy keeps its coat readable while
    # avoiding four oversized embedded textures in the GLB.
    for image in bpy.data.images:
        if image.name.startswith("texture_pbr_"):
            image.scale(TEXTURE_SIZE, TEXTURE_SIZE)

    bpy.ops.object.select_all(action="DESELECT")
    dog_mesh.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT_PATH),
        export_format="GLB",
        use_selection=True,
        export_cameras=False,
        export_lights=False,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_extra_animations=True,
        export_force_sampling=True,
        export_def_bones=True,
        export_leaf_bone=False,
        export_skins=True,
        export_morph=False,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=True,
        export_anim_single_armature=True,
        export_reset_pose_bones=True,
    )
    print(f"DOG_GLB={OUTPUT_PATH}")
    print(f"DOG_GLB_BYTES={OUTPUT_PATH.stat().st_size}")
    print("DOG_ACTIONS=Dog_Walk,Dog_Sit,Dog_Sleep")


if __name__ == "__main__":
    main()
