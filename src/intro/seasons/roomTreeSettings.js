import { useEffect, useState } from 'react';
import { TREE_SETTINGS_KEY, parseSnapshot, withSnapshot } from './treeSettings.ts';

export const TREE_CHANGED = 'snowline-tree-changed';
export function loadRoomTree() {
  try { return parseSnapshot(window.localStorage.getItem(TREE_SETTINGS_KEY)); } catch { return null; }
}
export function useRoomTreeSettings() {
  const [data, setData] = useState(loadRoomTree);
  useEffect(() => {
    const reload = () => setData(loadRoomTree());
    const storage = event => { if (event.key === TREE_SETTINGS_KEY || event.key === null) reload(); };
    window.addEventListener(TREE_CHANGED, reload); window.addEventListener('storage', storage);
    return () => { window.removeEventListener(TREE_CHANGED, reload); window.removeEventListener('storage', storage); };
  }, []);
  return data;
}
export function roomTreeEditorUrl(base) {
  if (!base) return null;
  const url = new URL(base); const back = new URL(window.location.href);
  back.hash = '';
  url.searchParams.set('roomReturn', back.href);
  const data = loadRoomTree();
  return data ? withSnapshot(url.href, data) : url.href;
}
