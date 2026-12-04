import React from 'react';

// Original narration. Keep the copy separate from the per-letter visual treatment.
export const MEMORY_LINES = ['我醒来时，风还没有停。', '而书里的世界，已经醒了。'];

export default function MemoryNarration() {
  return <div className="magic-memory" role="status" aria-label={MEMORY_LINES.join('')}>
    <div className="magic-memory__wind" aria-hidden="true">
      {[0, 1, 2].map(index => <i key={index} style={{ '--gust-delay': `${1.4 + index * .65}s`, '--gust-top': `${20 + index * 26}%` }} />)}
    </div>
    <div className="magic-memory__perspective" aria-hidden="true">
      {MEMORY_LINES.map((line, lineIndex) => <div className="magic-memory__line" key={line}>
        {Array.from(line).map((letter, index) => {
          // The gust reaches the right-hand letters first, then travels left.
          const order = MEMORY_LINES.slice(0, lineIndex).join('').length + line.length - 1 - index;
          return <span className="magic-memory__letter" key={index} style={{
            '--reveal-delay': `${1.6 + order * .085 + lineIndex * .5}s`,
            '--settle-y': `${Math.sin(index * .45 + lineIndex) * 1.6}px`,
            '--arrival-x': `${56 + (index % 3) * 8}px`,
            '--lift-y': `${32 + (index % 4) * 4}px`,
          }}>{letter}</span>;
        })}
      </div>)}
    </div>
  </div>;
}
