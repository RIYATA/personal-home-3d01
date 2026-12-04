import React from 'react';
import { SEASONS } from './config.js';
import { calendarLabel, dateForDayOfYear, dateFromIso, dayOfYear, daysInYear, isoFromDate, seasonStartDate, todayIso } from './calendar.js';
import './seasons.css';
import { RoomWindPanel } from '../wind/RoomWind.jsx';

export default function SeasonPicker({ season, onChange, date, onDateChange, followingToday, onFollowToday, windControls }) {
  const stop = event => event.stopPropagation();
  const selected = dateFromIso(date);
  const year = selected.getFullYear();
  const dateDay = dayOfYear(selected);
  const updateDay = event => onDateChange(isoFromDate(dateForDayOfYear(year, event.target.value)));
  return <aside className="room-seasons room-calendar" aria-label="房间时令日历" onPointerDown={stop} onPointerUp={stop} onPointerMove={stop} onWheel={stop} onKeyDown={stop}>
    <div className="room-seasons__heading"><span>时令日历</span><small>{SEASONS[season]?.description || '原来夜景'}</small></div>
    <div className="room-calendar__date-row">
      <div><b>{calendarLabel(selected)}</b><small>{followingToday ? '正在跟随今天' : '翻阅中的一天'}</small></div>
      <button className="room-calendar__today" aria-pressed={followingToday} onClick={onFollowToday}>今日</button>
    </div>
    <input className="room-calendar__track" aria-label="在一年里翻阅日期" type="range" min="1" max={daysInYear(year)} value={dateDay} onChange={updateDay} />
    <div className="room-calendar__ticks" aria-hidden="true"><i>春</i><i>夏</i><i>秋</i><i>冬</i></div>
    <div className="room-seasons__choices room-calendar__seasons" role="group" aria-label="跳到季节开始">
      {Object.entries(SEASONS).map(([id, item]) => <button key={id} aria-label={`跳到${item.label}季开始`} aria-pressed={season === id} onClick={() => onDateChange(seasonStartDate(id, year))} style={{ '--season-color': item.particle }}>{item.label}</button>)}
      <button className="room-seasons__night" aria-label="恢复原来夜景" aria-pressed={season === 'night'} onClick={() => onChange('night')}>夜</button>
    </div>
    <p className="room-calendar__hint">拖动日期先预览；松开后，窗外会跟着季候慢慢换景。</p>
    {windControls && <RoomWindPanel controls={windControls} />}
  </aside>;
}
