import React, { useSyncExternalStore } from 'react';
import { ROOM_SCENES, RENOVATED_ROOM_ID } from '../scenes/renovatedRoom.js';
import './roomNavigation.css';

export default function RoomNavigation({ editor, walking, onWalk, onOverview, onEntry, input }) {
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const renovated = state.sceneId === RENOVATED_ROOM_ID;
  const stop = (event) => event.stopPropagation();
  const release = () => { input.current = null; };
  return <>
    {!state.active && <div className="room-scene-picker" onPointerDown={stop} onWheel={stop}>
      <label>场景 <select aria-label="切换房间场景" disabled={!state.ready || state.busy} value={state.sceneId} onChange={(event) => void editor.switchScene(event.target.value)}>
        {ROOM_SCENES.map((scene) => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
      </select></label><span>{renovated ? '原房间改造 · 独立存档' : '原始布局 · 已保留'}</span>
    </div>}
    {renovated && !state.active && state.ready && <nav className="room-walk-nav" aria-label="室内查看方式" onPointerDown={stop} onPointerMove={stop} onPointerUp={stop} onWheel={stop}>
      <div className="room-walk-nav__modes">
        <button type="button" aria-pressed={walking} onClick={onWalk}>走进房间</button>
        <button type="button" aria-pressed={!walking} onClick={onOverview}>俯瞰布局</button>
        {walking && <button type="button" onClick={onEntry}>回到门口</button>}
      </div>
      <p>{walking ? '拖动转头 · WASD / 方向键行走 · 滚轮前后移动' : '拖动旋转 · 右键平移 · 滚轮缩放'}</p>
      <small>{walking ? '也可点击地面走近；遇到家具会停下，请绕行。Esc 停止。' : '布局剖视：临时隐藏前墙、左墙和屋顶；漫游时恢复。'}</small>
      {walking && <div className="room-walk-nav__pad" aria-label="按住方向按钮行走">
        {[['左移', '←', [-1, 0]], ['前进', '↑', [0, 1]], ['后退', '↓', [0, -1]], ['右移', '→', [1, 0]]].map(([label, glyph, vector]) => <button key={label} type="button" aria-label={label}
          onPointerDown={(event) => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); input.current = vector; }}
          onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onBlur={release}
          onKeyDown={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); input.current = vector; } }} onKeyUp={release}>{glyph}</button>)}
      </div>}
    </nav>}
  </>;
}
