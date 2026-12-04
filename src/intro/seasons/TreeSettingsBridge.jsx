import React, { useEffect, useState } from 'react';
import { fromHash, TREE_HASH_KEY, TREE_SETTINGS_KEY } from './treeSettings.ts';
import { TREE_CHANGED } from './roomTreeSettings.js';

export default function TreeSettingsBridge() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    const receive = () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      if (!hash.has(TREE_HASH_KEY)) return;
      const data = fromHash(window.location.hash);
      if (!data) { setMessage('树木参数无效，原来的树已保留。'); return; }
      try {
        window.localStorage.setItem(TREE_SETTINGS_KEY, JSON.stringify(data));
        window.dispatchEvent(new Event(TREE_CHANGED));
        hash.delete(TREE_HASH_KEY);
        const url = new URL(window.location.href); url.hash = hash.toString();
        window.history.replaceState(window.history.state, '', url.href);
        setMessage('树木造型已保存并应用；当前房间季节保持不变。');
      } catch { setMessage('浏览器无法保存树木。请允许站点存储后重试；参数仍保留在地址栏。'); }
    };
    const storage = event => { if (event.key === TREE_SETTINGS_KEY) setMessage('窗外树木已更新为刚刚保存的造型。'); };
    const error = () => setMessage('树干模型加载失败，请刷新重试；保存的树形参数未丢失。');
    receive(); window.addEventListener('hashchange', receive); window.addEventListener('storage', storage);
    window.addEventListener('snowline-tree-load-error', error);
    return () => { window.removeEventListener('hashchange', receive); window.removeEventListener('storage', storage); window.removeEventListener('snowline-tree-load-error', error); };
  }, []);
  return message ? <div role="status" style={{position:'absolute',bottom:20,left:20,maxWidth:'min(480px,80vw)',zIndex:80,background:'#f4eddf',color:'#514633',padding:'12px 18px',borderRadius:12}}>
    {message} <button type="button" aria-label="关闭树木更新提示" onClick={()=>setMessage('')}>×</button>
  </div> : null;
}
