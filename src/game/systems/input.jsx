import React, { useEffect, useRef } from "react";

const TRACKED_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]);

function normalizeKey(key) {
  return key === " " ? "Space" : key;
}

export function useKeyboard() {
  const keys = useRef({
    ArrowUp: false,
    ArrowDown: false,
    ArrowLeft: false,
    ArrowRight: false,
    Space: false,
  });

  useEffect(() => {
    const clear = () => {
      for (const key of TRACKED_KEYS) keys.current[key] = false;
    };
    const onKeyDown = (event) => {
      const key = normalizeKey(event.key);
      if (!TRACKED_KEYS.has(key)) return;
      keys.current[key] = true;
      event.preventDefault();
    };
    const onKeyUp = (event) => {
      const key = normalizeKey(event.key);
      if (!TRACKED_KEYS.has(key)) return;
      keys.current[key] = false;
      event.preventDefault();
    };
    const onVisibilityChange = () => {
      if (document.hidden) clear();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clear();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return keys;
}

function sendKey(type, key) {
  window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
}

export function MobileControls() {
  const holdHandlers = (key) => ({
    onPointerDown: (event) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      sendKey("keydown", key);
    },
    onPointerUp: () => sendKey("keyup", key),
    onPointerCancel: () => sendKey("keyup", key),
    onLostPointerCapture: () => sendKey("keyup", key),
  });

  const interact = () => {
    sendKey("keydown", "Enter");
    sendKey("keyup", "Enter");
  };

  return (
    <div className="mobile-controls" aria-label="触控方向键">
      <button className="control-up" type="button" title="向上" aria-label="向上" {...holdHandlers("ArrowUp")}>↑</button>
      <button className="control-left" type="button" title="向左" aria-label="向左" {...holdHandlers("ArrowLeft")}>←</button>
      <button
        className="control-action"
        type="button"
        title="按住施法，点击互动"
        aria-label="按住施法，点击互动"
        {...holdHandlers(" ")}
        onClick={interact}
      >
        ✦
      </button>
      <button className="control-right" type="button" title="向右" aria-label="向右" {...holdHandlers("ArrowRight")}>→</button>
      <button className="control-down" type="button" title="向下" aria-label="向下" {...holdHandlers("ArrowDown")}>↓</button>
    </div>
  );
}
