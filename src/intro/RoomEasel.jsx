import React, { memo, useLayoutEffect, useRef } from "react";
import { createEaselModel } from "./easel/createEasel";

// Room coordinates: Y up, metres approximately. Keep the prop in front of the
// right bookshelf, beside the desk and behind the sleeping characters.
export const ROOM_EASEL_PLACEMENT = Object.freeze({
  position: [2.4, 0.112, -1.55],
  rotation: [0, -0.12, 0],
  scale: 1.4,
});

/** Model only: uses the room's renderer, lights and OrbitControls. */
const RoomEasel = memo(function RoomEasel() {
  const mount = useRef(null);

  useLayoutEffect(() => {
    // Build after commit, not inside render/useMemo: StrictMode's setup/cleanup
    // cycle must dispose the old instance before creating the replacement.
    const model = createEaselModel();
    model.name = "画架_三渲二_模型";
    mount.current.add(model);
    return () => model.userData.dispose();
  }, []);

  return (
    <group
      ref={mount}
      name="网页道具_三渲二画架"
      position={ROOM_EASEL_PLACEMENT.position}
      rotation={ROOM_EASEL_PLACEMENT.rotation}
      scale={ROOM_EASEL_PLACEMENT.scale}
      dispose={null}
    />
  );
});

export default RoomEasel;
