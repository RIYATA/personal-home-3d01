const AUDIO_DIAGNOSTICS_KEY = "__GRASS_AUDIO_DIAGNOSTICS__";
const AUDIO_SETTINGS_KEY = "grass-shader-lab:audio-v1";

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function getAudioContextConstructor() {
  if (typeof window === "undefined") return null;
  return window.AudioContext ?? window.webkitAudioContext ?? null;
}

function readAudioSettings() {
  if (typeof window === "undefined") return { volume: 0.72, muted: false };
  try {
    const stored = JSON.parse(window.localStorage.getItem(AUDIO_SETTINGS_KEY));
    const volume = Number.isFinite(stored?.volume)
      ? clamp(stored.volume)
      : 0.72;
    return {
      volume,
      muted: Boolean(stored?.muted) || volume === 0,
    };
  } catch {
    return { volume: 0.72, muted: false };
  }
}

function createNoiseBuffer(context, duration = 2) {
  const frameCount = Math.max(1, Math.floor(context.sampleRate * duration));
  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const channel = buffer.getChannelData(0);
  let last = 0;

  for (let index = 0; index < frameCount; index += 1) {
    const white = Math.random() * 2 - 1;
    last = last * 0.985 + white * 0.015;
    channel[index] = white * 0.32 + last * 1.8;
  }
  return buffer;
}

class GrassAudioEngine {
  constructor() {
    const storedSettings = readAudioSettings();
    this.context = null;
    this.masterGain = null;
    this.ambienceGain = null;
    this.interactionGain = null;
    this.feedbackGain = null;
    this.noiseBuffer = null;
    this.ambienceNodes = [];
    this.ambienceWanted = true;
    this.volume = storedSettings.volume;
    this.lastAudibleVolume = storedSettings.volume > 0
      ? storedSettings.volume
      : 0.72;
    this.muted = storedSettings.muted;
    this.unlocked = false;
    this.lastGrassSoundAt = 0;
    this.eventCount = 0;
    this.visibilityHandlerInstalled = false;
    this.updateDiagnostics("idle");
  }

  updateDiagnostics(lastEvent, extra = {}) {
    if (typeof window === "undefined") return;
    window[AUDIO_DIAGNOSTICS_KEY] = {
      supported: Boolean(getAudioContextConstructor()),
      unlocked: this.unlocked,
      muted: this.muted,
      masterVolume: Number(this.volume.toFixed(2)),
      contextState: this.context?.state ?? "not-created",
      ambience: this.ambienceNodes.length > 0 ? "playing" : "stopped",
      groups: {
        ambience: 0.52,
        interaction: 0.74,
        feedback: 0.82,
      },
      eventCount: this.eventCount,
      lastEvent,
      ...extra,
    };
  }

  ensureContext() {
    if (this.context && this.context.state !== "closed") return true;
    const AudioContextConstructor = getAudioContextConstructor();
    if (!AudioContextConstructor) {
      this.updateDiagnostics("unsupported");
      return false;
    }

    this.context = new AudioContextConstructor({ latencyHint: "interactive" });
    this.masterGain = this.context.createGain();
    this.ambienceGain = this.context.createGain();
    this.interactionGain = this.context.createGain();
    this.feedbackGain = this.context.createGain();

    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.ambienceGain.gain.value = 0.52;
    this.interactionGain.gain.value = 0.74;
    this.feedbackGain.gain.value = 0.82;
    this.ambienceGain.connect(this.masterGain);
    this.interactionGain.connect(this.masterGain);
    this.feedbackGain.connect(this.masterGain);
    this.masterGain.connect(this.context.destination);
    this.noiseBuffer = createNoiseBuffer(this.context, 4);
    this.installVisibilityHandler();
    return true;
  }

  installVisibilityHandler() {
    if (this.visibilityHandlerInstalled || typeof document === "undefined") return;
    this.visibilityHandlerInstalled = true;
    document.addEventListener("visibilitychange", () => {
      if (!this.context || !this.unlocked) return;
      if (document.hidden) {
        this.context.suspend().catch(() => {});
        this.updateDiagnostics("page-hidden");
      } else if (!this.muted) {
        this.context.resume().then(() => {
          if (this.ambienceWanted) this.startMeadowAmbience();
          this.updateDiagnostics("page-visible");
        }).catch(() => {});
      }
    });
  }

  async unlock() {
    if (!this.ensureContext()) return false;
    try {
      if (this.context.state === "suspended") await this.context.resume();
      this.unlocked = this.context.state === "running";
      if (this.unlocked && this.ambienceWanted) this.startMeadowAmbience();
      this.updateDiagnostics(this.unlocked ? "unlocked" : "unlock-pending");
      return this.unlocked;
    } catch (error) {
      this.updateDiagnostics("unlock-failed", { error: error?.message ?? String(error) });
      return false;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.muted && this.volume === 0) {
      this.volume = this.lastAudibleVolume;
    }
    if (this.masterGain && this.context) {
      const now = this.context.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(
        this.muted ? 0 : this.volume,
        now + 0.08,
      );
    }
    if (!this.muted && this.unlocked && this.ambienceWanted) {
      this.context?.resume().then(() => this.startMeadowAmbience()).catch(() => {});
    }
    this.storeSettings();
    this.updateDiagnostics(this.muted ? "muted" : "unmuted");
  }

  setVolume(volume) {
    const nextVolume = clamp(Number(volume) || 0);
    this.volume = nextVolume;
    if (nextVolume > 0) {
      this.lastAudibleVolume = nextVolume;
      this.muted = false;
    } else {
      this.muted = true;
    }
    if (this.masterGain && this.context) {
      const now = this.context.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(
        this.muted ? 0 : this.volume,
        now + 0.06,
      );
    }
    this.storeSettings();
    this.updateDiagnostics("volume-changed");
  }

  storeSettings() {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify({
        volume: this.volume,
        muted: this.muted,
      }));
    } catch {
      // Storage can be unavailable in private browsing; audio still works.
    }
  }

  setAmbienceEnabled(enabled) {
    this.ambienceWanted = Boolean(enabled);
    if (!this.ambienceWanted) this.stopMeadowAmbience();
    else if (this.unlocked && !this.muted) this.startMeadowAmbience();
  }

  startMeadowAmbience() {
    if (
      !this.unlocked
      || this.muted
      || !this.ambienceWanted
      || !this.context
      || !this.noiseBuffer
      || this.ambienceNodes.length > 0
    ) return;

    const now = this.context.currentTime;
    const breeze = this.context.createBufferSource();
    const breezeFilter = this.context.createBiquadFilter();
    const breezeGain = this.context.createGain();
    breeze.buffer = this.noiseBuffer;
    breeze.loop = true;
    breeze.playbackRate.value = 0.72;
    breezeFilter.type = "lowpass";
    breezeFilter.frequency.value = 940;
    breezeFilter.Q.value = 0.4;
    breezeGain.gain.value = 0.035;
    breeze.connect(breezeFilter).connect(breezeGain).connect(this.ambienceGain);

    const leaves = this.context.createBufferSource();
    const leavesFilter = this.context.createBiquadFilter();
    const leavesGain = this.context.createGain();
    leaves.buffer = this.noiseBuffer;
    leaves.loop = true;
    leaves.playbackRate.value = 1.11;
    leavesFilter.type = "bandpass";
    leavesFilter.frequency.value = 2700;
    leavesFilter.Q.value = 0.72;
    leavesGain.gain.value = 0.012;
    leaves.connect(leavesFilter).connect(leavesGain).connect(this.ambienceGain);

    const lfo = this.context.createOscillator();
    const lfoDepth = this.context.createGain();
    lfo.type = "sine";
    lfo.frequency.value = 0.085;
    lfoDepth.gain.value = 0.014;
    lfo.connect(lfoDepth).connect(breezeGain.gain);

    breeze.start(now, Math.random() * 2);
    leaves.start(now, Math.random() * 2);
    lfo.start(now);
    this.ambienceNodes = [
      breeze,
      breezeFilter,
      breezeGain,
      leaves,
      leavesFilter,
      leavesGain,
      lfo,
      lfoDepth,
    ];
    this.updateDiagnostics("ambience-started");
  }

  stopMeadowAmbience() {
    this.ambienceNodes.forEach((node) => {
      try {
        node.stop?.();
      } catch {
        // A source may already have stopped during a rapid page transition.
      }
      try {
        node.disconnect();
      } catch {
        // Disconnection is best-effort for WebKit AudioContext.
      }
    });
    this.ambienceNodes = [];
    this.updateDiagnostics("ambience-stopped");
  }

  playGrassCaress(intensity = 0.5) {
    if (!this.canPlay() || !this.noiseBuffer) return;
    const nowMs = performance.now();
    if (nowMs - this.lastGrassSoundAt < 92) return;
    this.lastGrassSoundAt = nowMs;
    const amount = clamp(intensity, 0.12, 1);
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = 1.18 + Math.random() * 0.42;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1550 + amount * 2100, now);
    filter.frequency.exponentialRampToValueAtTime(850 + amount * 1050, now + 0.24);
    filter.Q.value = 0.72;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.018 + amount * 0.035, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    source.connect(filter).connect(gain).connect(this.interactionGain);
    source.start(now, Math.random() * 2.5, 0.3);
    source.stop(now + 0.31);
    this.recordEvent("grass-caress", { intensity: Number(amount.toFixed(2)) });
  }

  playDogLanding() {
    if (!this.canPlay()) return;
    const now = this.context.currentTime;
    const thump = this.context.createOscillator();
    const thumpGain = this.context.createGain();
    thump.type = "sine";
    thump.frequency.setValueAtTime(118, now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.2);
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.19, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    thump.connect(thumpGain).connect(this.feedbackGain);
    thump.start(now);
    thump.stop(now + 0.25);
    this.playNoiseHit(now, 560, 0.095, 0.34);
    this.recordEvent("dog-landing");
  }

  playDogStopJump() {
    if (!this.canPlay()) return;
    const now = this.context.currentTime;
    const tone = this.context.createOscillator();
    const toneGain = this.context.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(235, now);
    tone.frequency.exponentialRampToValueAtTime(465, now + 0.12);
    tone.frequency.exponentialRampToValueAtTime(330, now + 0.28);
    toneGain.gain.setValueAtTime(0.0001, now);
    toneGain.gain.exponentialRampToValueAtTime(0.075, now + 0.018);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    tone.connect(toneGain).connect(this.feedbackGain);
    tone.start(now);
    tone.stop(now + 0.34);
    this.recordEvent("dog-stop-jump");
  }

  playLevelComplete() {
    if (!this.canPlay()) return;
    const now = this.context.currentTime;
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const tone = this.context.createOscillator();
      const toneGain = this.context.createGain();
      const start = now + index * 0.13;
      tone.type = index === 2 ? "triangle" : "sine";
      tone.frequency.value = frequency;
      toneGain.gain.setValueAtTime(0.0001, start);
      toneGain.gain.exponentialRampToValueAtTime(0.075, start + 0.025);
      toneGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.62);
      tone.connect(toneGain).connect(this.feedbackGain);
      tone.start(start);
      tone.stop(start + 0.65);
    });
    this.recordEvent("level-complete");
  }

  playNoiseHit(startTime, frequency, volume, duration) {
    if (!this.noiseBuffer) return;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = 0.8 + Math.random() * 0.3;
    filter.type = "lowpass";
    filter.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    source.connect(filter).connect(gain).connect(this.feedbackGain);
    source.start(startTime, Math.random() * 2, duration);
    source.stop(startTime + duration + 0.01);
  }

  canPlay() {
    return Boolean(
      this.unlocked
      && !this.muted
      && this.context?.state === "running",
    );
  }

  recordEvent(lastEvent, extra = {}) {
    this.eventCount += 1;
    this.updateDiagnostics(lastEvent, extra);
  }
}

export const grassAudio = new GrassAudioEngine();
