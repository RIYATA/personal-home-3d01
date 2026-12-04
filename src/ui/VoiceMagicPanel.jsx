import React from "react";

export function VoiceMagicPanel({
  mode,
  meter,
  songStatus,
  songCueLabel,
  onEnable,
  onFallback,
}) {
  const isListening = mode === "listening";
  const isFallback = mode === "fallback" || mode === "denied" || mode === "unsupported";
  const level = isListening ? Math.max(meter.intensity, 0.025) : 0;
  const status = mode === "requesting"
    ? "正在请求麦克风权限…"
    : isListening
      ? meter.active
        ? meter.stability > 0.58
          ? "声音很稳，白昼正在扩大"
          : "听见了，再稳定一点"
        : "轻轻哼唱就可以"
      : mode === "denied"
        ? "未开启麦克风，已切换键盘"
        : mode === "unsupported"
          ? "当前浏览器不支持，已切换键盘"
          : isFallback
            ? "按住 Space 或长按 ✦ 唱出白昼"
            : "声音只在本地转化成光，不会录制或上传";

  return (
    <aside
      className={`voice-magic-panel is-${mode}`}
      aria-label="声音魔法设置"
      data-voice-mode={mode}
      data-voice-active={meter.active}
    >
      <div className="voice-magic-heading">
        <span aria-hidden="true">◌</span>
        <div>
          <strong>声音魔法</strong>
          <small>{status}</small>
        </div>
      </div>

      <p className={`voice-song-status is-${songStatus}`}>
        {songStatus === "missing"
          ? "当前状态歌声素材未加载"
          : songStatus === "playing"
            ? `小魔女正在唱歌 · ${songCueLabel}`
            : songStatus === "blocked"
              ? "再次按 Space 播放歌声"
              : `当前乐段 · ${songCueLabel}`}
      </p>

      {isListening ? (
        <div className="voice-magic-meter" aria-label={`声音强度 ${Math.round(level * 100)}%`}>
          <i style={{ "--voice-level": level }} />
          <b style={{ "--voice-level": level }} />
          <i style={{ "--voice-level": level }} />
          <i style={{ "--voice-level": level }} />
          <i style={{ "--voice-level": level }} />
        </div>
      ) : null}

      {mode === "idle" ? (
        <div className="voice-magic-actions">
          <button type="button" onClick={onEnable}>开启声音魔法</button>
          <button type="button" onClick={onFallback}>使用键盘</button>
        </div>
      ) : null}

      {isListening ? (
        <button className="voice-magic-switch" type="button" onClick={onFallback}>
          改用键盘
        </button>
      ) : null}

      {isFallback ? (
        <button className="voice-magic-switch" type="button" onClick={onEnable}>
          尝试麦克风
        </button>
      ) : null}
    </aside>
  );
}
