import React, { useEffect, useMemo, useRef, useState } from 'react';
import './bookReader.css';

// Keep every character; the page body also scrolls on short screens or at high zoom.
function paginate(note) {
  const characters = Array.from(note || '还没有写下阅读感想。');
  const pages = [];
  for (let offset = 0; offset < characters.length; offset += 240) pages.push(characters.slice(offset, offset + 240).join(''));
  return pages;
}

export default function BookReader({ item, phase, returning, onReturn }) {
  const pages = useMemo(() => paginate(item.note), [item.note]);
  const [page, setPage] = useState(0);
  const [turn, setTurn] = useState(0);
  const timer = useRef(null), gesture = useRef(null), turning = useRef(false);
  const volume = useRef(null);
  const ready = phase === 'reading' && !returning;
  const shown = ['presenting', 'opening', 'reading', 'closing'].includes(phase);
  const open = phase === 'opening' || phase === 'reading';
  useEffect(() => () => { clearTimeout(timer.current); }, []);
  useEffect(() => { if (ready) volume.current?.focus({ preventScroll: true }); }, [ready]);
  const flip = (direction) => {
    const next = page + direction;
    if (!ready || turning.current || next < 0 || next >= pages.length) return;
    turning.current = true;
    setTurn(direction);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    timer.current = window.setTimeout(() => {
      setPage(next); setTurn(0); turning.current = false;
    }, reduced ? 0 : 420);
  };
  return <div className="book-reader" data-phase={phase} data-shown={shown}>
    <div className="book-reader-scrim" aria-hidden="true" />
    <div className="book-reader-stage">
      <article ref={volume} className="reading-volume" data-open={open} aria-label={`${item.title} · 阅读笔记`}
        tabIndex={ready ? 0 : -1} onKeyDown={(event) => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); flip(event.key === 'ArrowRight' ? 1 : -1); }
        }}
        onPointerDown={(event) => {
          if (!ready || event.target.closest('a,button') || event.button !== 0) return;
          gesture.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          const start = gesture.current; gesture.current = null;
          if (!start) return;
          const dx = event.clientX - start.x, dy = event.clientY - start.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) flip(dx < 0 ? 1 : -1);
        }} onPointerCancel={() => { gesture.current = null; }}>
        <div className="reading-leaf reading-leaf-left">
          <div className="reading-paper reading-title-page">
            <span className="reading-imprint">雪线的书架</span>
            <div className="reading-title-body">
              {item.image && <img className="reading-cover-image" src={item.image} alt="" draggable="false" />}
              <span className="reading-ornament" aria-hidden="true">✧</span>
              <h2 id="room-content-title">{item.title}</h2>
              <p className="reading-author">{item.author || '我的藏书'}</p>
              {item.date && <p className="reading-date">读于 {item.date}</p>}
            </div>
            <div className="reading-colophon">{item.link ? <a href={item.link} target="_blank" rel="noopener noreferrer">在微信读书中阅读 ↗</a> : <span>留下一些读过的痕迹</span>}</div>
          </div>
          <div className="reading-cover-back" aria-hidden="true"><span>✧</span></div>
        </div>
        <div className="reading-leaf reading-leaf-right">
          <div className="reading-paper reading-notes-page">
            <div className="reading-running-head"><span>阅读手记</span><span>{item.date?.slice(0, 4) || 'NOTES'}</span></div>
            <div className="reading-note-body" tabIndex={ready ? 0 : -1} aria-label="阅读感想" aria-live="polite" key={page}>{pages[page]}</div>
            <div className="reading-pagination">
              <button type="button" aria-label="上一页笔记" title="上一页 · ←" disabled={!ready || page === 0 || Boolean(turn)} onClick={() => flip(-1)}>‹</button>
              <span aria-label={`第 ${page + 1} 页，共 ${pages.length} 页`}>{String(page + 1).padStart(2, '0')}<i> / {String(pages.length).padStart(2, '0')}</i></span>
              <button type="button" aria-label="下一页笔记" title="下一页 · →" disabled={!ready || page === pages.length - 1 || Boolean(turn)} onClick={() => flip(1)}>›</button>
            </div>
          </div>
          <div className="reading-cover-back" aria-hidden="true"><span>✧</span></div>
        </div>
        <div className="reading-gutter" aria-hidden="true" />
        <div className="reading-ribbon" aria-hidden="true" />
        {turn !== 0 && <div className="reading-turn-sheet" data-direction={turn} aria-hidden="true"><div>{pages[page]}</div></div>}
      </article>
    </div>
    <div className="book-reader-return">
      <button type="button" onClick={onReturn} disabled={!ready} aria-label="合上书本并放回书架">放回书架 <span aria-hidden="true">↗</span></button>
    </div>
  </div>;
}
