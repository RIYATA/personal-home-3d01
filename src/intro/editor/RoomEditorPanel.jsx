import React, { useRef, useSyncExternalStore } from "react";
import ItemGlyph from "./ItemGlyph.jsx";
import { ROOM_SCENES } from "../scenes/renovatedRoom.js";
import "./roomEditor.css";
import { treeProjectUrl } from './treeProject.js';
import { roomTreeEditorUrl, useRoomTreeSettings } from '../seasons/roomTreeSettings.js';

export default function RoomEditorPanel({ editor, onBegin }) {
  useRoomTreeSettings();
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const scene = ROOM_SCENES.find((entry) => entry.id === state.sceneId);
  const fileInput = useRef(null);
  const item = state.items.find((entry) => entry.id === state.selected);
  const placedItems = state.items.filter((entry) => !entry.stored);
  const storedItems = state.items.filter((entry) => entry.stored);
  const stop = (event) => event.stopPropagation();
  const exportFile = () => {
    editor.finishGesture?.();
    const url = URL.createObjectURL(new Blob([JSON.stringify(editor.exportLayout(), null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "我的房间布局.json"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (!state.active) return (
    <button className="room-editor-toggle" type="button" disabled={!state.ready} onPointerDown={stop} onClick={(event) => { stop(event); onBegin(); editor.begin(); }}>
      <span aria-hidden="true">✎</span> 编辑房间
    </button>
  );
  return (
    <aside className="room-editor" aria-label="房间摆放编辑器" aria-busy={state.busy} onPointerDown={stop} onPointerMove={stop} onPointerUp={stop} onWheel={stop}>
      <header>
        <div><small>MAKE YOURSELF AT HOME</small><h2>布置我的房间</h2></div>
        <span className="room-editor__badge">编辑中</span>
      </header>
      <div className="room-editor__scroll" role="region" aria-label="房间编辑内容，可上下滚动" tabIndex={0}>
      <p className="room-editor__intro">拖动物件搬家，拖动空白处环看。<br />滚轮缩放 · R 旋转 · Esc 取消选择</p>
      {treeProjectUrl(import.meta.env.VITE_TREE_PROJECT_URL, window.location.hostname) && <p className="room-editor__intro">点击窗外树木，打开独立的「树」项目。<br /><a href={roomTreeEditorUrl(treeProjectUrl(import.meta.env.VITE_TREE_PROJECT_URL, window.location.hostname))} target="_blank" rel="noopener noreferrer">打开树木编辑器 ↗</a><br /><small>调好后点击「保存并应用到房间」。树形单独保存，不随房间布局的取消操作撤销。</small></p>}
      <fieldset className="room-editor__controls" disabled={state.busy}>
      <section className="room-editor__scenes" aria-label="场景">
        <div><small>当前场景 · 独立保存</small><h3>{scene.name}</h3><p>{scene.description}</p></div>
        <button type="button" onClick={() => editor.resetCurrentScene()}>恢复本场景布局</button>
      </section>
      <div className="room-editor__history">
        <button type="button" disabled={!state.canUndo} onClick={() => editor.undo()}>↶ 撤销</button>
        <button type="button" disabled={!state.canRedo} onClick={() => editor.redo()}>↷ 重做</button>
        <button type="button" aria-pressed={state.snap} onClick={() => editor.toggleSnap()}>吸附 {state.snap ? "开" : "关"}</button>
      </div>
      <label className="room-editor__select">房间里的物件 · {placedItems.length} 件
        <select aria-label="选择房间物件" value={state.selected || ""} onChange={(event) => editor.select(event.target.value || null)}>
          <option value="">点击物件，或在这里选择</option>
          {placedItems.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
      </label>
      {item ? (
        <section className="room-editor__item">
          <h3>{item.label}</h3>
          <p>{item.surface === "wall" ? "沿墙面左右、上下移动" : item.support ? "随承托家具移动，也可以单独微调" : "沿地面移动，保持原来的高度"}</p>
          <div className="room-editor__arrows" aria-label="位置微调">
            <button type="button" aria-label="向左移动" onClick={() => editor.nudge("x", -0.1)}>←</button>
            <button type="button" aria-label={item.surface === "wall" ? "向上移动" : "向后移动"} onClick={() => editor.nudge(item.surface === "wall" ? "y" : "z", item.surface === "wall" ? 0.1 : -0.1)}>↑</button>
            <button type="button" aria-label={item.surface === "wall" ? "向下移动" : "向前移动"} onClick={() => editor.nudge(item.surface === "wall" ? "y" : "z", item.surface === "wall" ? -0.1 : 0.1)}>↓</button>
            <button type="button" aria-label="向右移动" onClick={() => editor.nudge("x", 0.1)}>→</button>
          </div>
          <div className="room-editor__rotations">
            <button type="button" disabled={item.rotate === false} onClick={() => editor.rotate(-15)}>↶ 左转 15°</button>
            <output aria-label="物件旋转角度">{Math.round((state.placement?.angle || 0) * 180 / Math.PI)}°</output>
            <button type="button" disabled={item.rotate === false} onClick={() => editor.rotate(15)}>右转 15° ↷</button>
          </div>
          <button className="room-editor__reset" type="button" onClick={() => editor.resetSelected()}>恢复这件物品的初始位置</button>
          <button className="room-editor__stash" type="button" onClick={() => editor.stash()}>删除物件 · 收进背包</button>
        </section>
      ) : <div className="room-editor__empty">✦<p>先挑一件想挪动的小物</p></div>}
      <p className="room-editor__status" role="status">{state.status}</p>
      <section className="room-editor__backpack" aria-label="物件背包">
        <div className="room-editor__bag-heading"><h3>物件背包 <span>{storedItems.length}</span></h3><small>收起来，随时再摆回来</small></div>
        <div className="room-editor__bag-tools">
          <button type="button" onClick={() => fileInput.current?.click()}>＋ 从文件导入 GLB</button>
          <button type="button" disabled={!storedItems.length} onClick={() => editor.restoreAll()}>全部放回</button>
          <input ref={fileInput} className="room-editor__file" type="file" accept=".glb,model/gltf-binary" aria-label="导入 GLB 模型文件" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void editor.importFile(file); }} />
        </div>
        <div className="room-editor__bag-grid">
          {storedItems.map((entry) => (
            <button type="button" className="room-editor__bag-card" key={entry.id} aria-label={`放回${entry.label}`} title={entry.storedWith ? `随${entry.storedWith}收纳，放回时会一起恢复承托家具` : `将${entry.label}放回房间`} onClick={() => editor.restore(entry.id)}>
              <ItemGlyph id={entry.id} imported={entry.imported} />
              <strong>{entry.label}</strong><small>{entry.storedWith ? `随${entry.storedWith}收纳` : entry.imported ? "导入模型 · 放入房间" : "放回房间"}</small>
            </button>
          ))}
          {!storedItems.length && Array.from({ length: 6 }, (_, i) => <div key={i} className="room-editor__bag-slot" aria-hidden="true">＋</div>)}
        </div>
        {!storedItems.length && <p className="room-editor__bag-empty">背包还是空的。选中物件收纳，<br />或导入自己的 GLB 模型。</p>}
      </section>
      <details className="room-editor__notes"><summary>摆放规则与保存说明</summary><p>默认场景和房间改造版独立保存；退出编辑后可切换场景。改造版在布置时暂时隐藏前墙、左墙和屋顶，进入漫游会恢复完整外壳。</p><p>“删除”只收进背包，不销毁模型；放回保留收纳前的位置。承托家具与上面的物件一起收纳。墙、地板、屋顶和窗框已锁定。</p><p>重叠是包围范围提醒，不是精确碰撞阻挡；不自动换桌或重新贴地。</p><p>导入支持包含贴图的未压缩 GLB，每个最多 30 MB、最多 20 个。模型会缩放到约 1.8 米以内，带动画时循环第一个片段，不启用导入灯光。</p><p>保存后模型与背包只保留在此浏览器，不上传、不修改 Blender。清除站点数据会移除保存，请保留原 GLB；导出的布局 JSON 不包含模型文件。</p><button type="button" onClick={exportFile}>导出布局 JSON</button></details>
      </fieldset>
      </div>
      <footer>
        <button type="button" disabled={state.busy} onClick={() => editor.cancel()}>取消修改</button>
        <button className="is-primary" type="button" disabled={state.busy} onClick={() => void editor.save()}>{state.busy ? "处理中…" : "保存并退出"}</button>
      </footer>
    </aside>
  );
}
