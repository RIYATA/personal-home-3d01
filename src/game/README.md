# Snowline R3F game architecture

The project is being split into small runtime boundaries without changing the
existing player-facing flow.

## Current boundaries

- `config/journey.js`: authored chapter, checkpoint, and HUD copy.
- `state/forestMachine.js`: pure forest progression rules.
- `state/useJourneyDirector.js`: top-level chapter and map-transition reducer.
- `systems/camera.js`: authored camera targets, orbit offsets, and personal rigs.
- `systems/input.jsx`: keyboard intent collection and mobile controls.
- `systems/save.js`: versioned local preferences and progress snapshots.
- `entities/WorldEntities.jsx`: reusable GLB actors and dog companions.
- `core/diagnostics.js`: browser-readable QA state.

## Runtime order

```text
input -> gameplay state -> animation / world feedback -> camera -> HUD -> render
```

## Next extraction phase

1. Split forest, mountain, meadow, and camp world components into `scenes/`.
2. Route interactions through explicit intent events instead of direct mode mutations.
3. Move live animation control to GLB clips and `AnimationMixer` boundaries.
4. Add an audio event bus only when real SFX and ambience are connected.
5. Add Rapier only when authored trigger volumes are no longer sufficient.

The visual GLB meshes should stay independent from future collision proxies.
