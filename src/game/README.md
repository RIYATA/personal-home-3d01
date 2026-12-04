# Snowline R3F game architecture

The project is being split into small runtime boundaries without changing the
existing player-facing flow.

## Product boundary

This repository currently ships the interactive portfolio, not the future full
game. The runtime therefore has three top-level experiences:

```text
room -> bookIntro -> journey
```

- `room`: free orbit inspection and room-object interactions.
- `bookIntro`: the controlled handoff from the room into the story map.
- `journey`: map, lightweight chapters, and portfolio content triggers.

`src/app/experienceMachine.js` owns only this top-level handoff. Chapter state,
room state, lighting state, and frame-rate animation values remain inside their
own modules.

## Current boundaries

- `app/experienceMachine.js`: room, intro, and journey ownership.
- `app/appRoute.js`: isolates visual experiments from the portfolio runtime.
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

Per-frame camera, microphone, wind, particle, and animation values belong in
refs or `useFrame`. React state is reserved for meaningful state transitions.

## Debug entry points

```text
?debug=room
?debug=intro
?debug=map
?debug=forest
```

Legacy experiment routes remain available through `?level=grass` and
`?level=witch`.

## Next extraction phase

1. Split forest, mountain, meadow, and camp world components into `scenes/`.
2. Route interactions through explicit intent events instead of direct mode mutations.
3. Move live animation control to GLB clips and `AnimationMixer` boundaries.
4. Add an audio event bus only when real SFX and ambience are connected.
5. Add Rapier only when authored trigger volumes are no longer sufficient.

The visual GLB meshes should stay independent from future collision proxies.
