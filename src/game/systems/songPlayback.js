import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_SONG_URL = "/audio/witch-song.mp3?v=2";

function fadeVolume(audio, target, durationMs) {
  const startVolume = audio.volume;
  const startedAt = performance.now();

  const tick = (now) => {
    const progress = Math.min(1, (now - startedAt) / Math.max(durationMs, 1));
    audio.volume = startVolume + (target - startVolume) * progress;
    if (progress < 1) window.requestAnimationFrame(tick);
  };

  window.requestAnimationFrame(tick);
}

export function useSongSamplePlayback({
  active,
  enabled,
  url = DEFAULT_SONG_URL,
  volume = 0.34,
}) {
  const audioRef = useRef(null);
  const armedRef = useRef(true);
  const activeRef = useRef(active);
  const enabledRef = useRef(enabled);
  const manualActiveRef = useRef(false);
  const triggerRef = useRef(null);
  const statusRef = useRef("loading");
  const [status, setStatus] = useState("loading");

  const updateStatus = useCallback((nextStatus) => {
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, []);

  const trigger = useCallback(() => {
    const audio = audioRef.current;
    if (!enabled || !armedRef.current || !audio || statusRef.current === "missing") return;
    if (statusRef.current !== "ready") return;

    armedRef.current = false;
    audio.currentTime = 0;
    audio.volume = 0;
    const playPromise = audio.play();
    if (!playPromise) return;

    playPromise.then(() => {
      updateStatus("playing");
      fadeVolume(audio, volume, 180);
    }).catch(() => {
      armedRef.current = true;
      updateStatus("blocked");
    });
  }, [enabled, updateStatus, volume]);
  activeRef.current = active;
  enabledRef.current = enabled;
  triggerRef.current = trigger;

  const unlock = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || statusRef.current === "missing") return;
    const previousMuted = audio.muted;
    audio.muted = true;
    const promise = audio.play();
    promise?.then(() => {
      audio.pause();
      audio.currentTime = 0;
      audio.muted = previousMuted;
    }).catch(() => {
      audio.muted = previousMuted;
    });
  }, []);

  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    audio.loop = false;
    audio.volume = volume;
    audioRef.current = audio;
    armedRef.current = true;
    updateStatus("loading");

    const onReady = () => {
      updateStatus("ready");
      if (enabledRef.current && (activeRef.current || manualActiveRef.current)) {
        window.setTimeout(() => triggerRef.current?.(), 0);
      }
    };
    const onEnded = () => {
      audio.currentTime = 0;
      armedRef.current = true;
      updateStatus("ready");
    };
    const onError = () => updateStatus("missing");

    audio.addEventListener("canplaythrough", onReady, { once: true });
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError, { once: true });
    audio.src = url;
    audio.load();

    return () => {
      audio.pause();
      audio.removeEventListener("canplaythrough", onReady);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, [updateStatus, url, volume]);

  useEffect(() => {
    if (!enabled) {
      audioRef.current?.pause();
      armedRef.current = true;
      return;
    }
    if (active) trigger();
    if (!active && statusRef.current !== "playing") armedRef.current = true;
  }, [active, enabled, trigger]);

  useEffect(() => {
    const onKeyboardSong = (event) => {
      if (!enabled || event.code !== "Space" || event.repeat) return;
      manualActiveRef.current = true;
      trigger();
    };
    const onKeyboardSongEnd = (event) => {
      if (event.code !== "Space") return;
      manualActiveRef.current = false;
      if (statusRef.current !== "playing") armedRef.current = true;
    };
    window.addEventListener("keydown", onKeyboardSong);
    window.addEventListener("keyup", onKeyboardSongEnd);
    return () => {
      window.removeEventListener("keydown", onKeyboardSong);
      window.removeEventListener("keyup", onKeyboardSongEnd);
    };
  }, [enabled, trigger]);

  return { status, trigger, unlock };
}
