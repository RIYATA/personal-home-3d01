import { useCallback, useEffect, useRef, useState } from "react";

const EMPTY_SIGNAL = Object.freeze({
  active: false,
  intensity: 0,
  stability: 0,
  source: "none",
});

export function normalizeVoiceLevel(rms, noiseFloor = 0.018) {
  const threshold = Math.max(0.026, noiseFloor * 1.9);
  const ceiling = Math.max(threshold + 0.045, 0.16);
  return Math.max(0, Math.min(1, (rms - threshold) / (ceiling - threshold)));
}

export function useVoiceMagic() {
  const [mode, setMode] = useState("idle");
  const [meter, setMeter] = useState(EMPTY_SIGNAL);
  const signalRef = useRef({ ...EMPTY_SIGNAL });
  const streamRef = useRef(null);
  const contextRef = useRef(null);
  const frameRef = useRef(0);
  const lastUiUpdateRef = useRef(0);

  const stopMicrophone = useCallback(() => {
    window.cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (contextRef.current && contextRef.current.state !== "closed") {
      contextRef.current.close().catch(() => {});
    }
    contextRef.current = null;
  }, []);

  const useKeyboardFallback = useCallback(() => {
    stopMicrophone();
    signalRef.current = { ...EMPTY_SIGNAL, source: "keyboard" };
    setMeter(signalRef.current);
    setMode("fallback");
  }, [stopMicrophone]);

  const disable = useCallback(() => {
    stopMicrophone();
    signalRef.current = { ...EMPTY_SIGNAL };
    setMeter(signalRef.current);
    setMode("idle");
  }, [stopMicrophone]);

  const enableMicrophone = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      stopMicrophone();
      signalRef.current = { ...EMPTY_SIGNAL, source: "keyboard" };
      setMeter(signalRef.current);
      setMode("unsupported");
      return;
    }

    stopMicrophone();
    setMode("requesting");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      streamRef.current = stream;
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const context = new AudioContextClass();
      await context.resume();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      contextRef.current = context;
      setMode("listening");

      const samples = new Float32Array(analyser.fftSize);
      let noiseFloor = 0.018;
      let smoothed = 0;
      let stability = 0;
      let calibrationFrames = 0;

      const sample = (now) => {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (let index = 0; index < samples.length; index += 1) {
          energy += samples[index] * samples[index];
        }
        const rms = Math.sqrt(energy / samples.length);
        if (calibrationFrames < 45) {
          noiseFloor = noiseFloor * 0.92 + rms * 0.08;
          calibrationFrames += 1;
        }

        const raw = normalizeVoiceLevel(rms, noiseFloor);
        smoothed += (raw - smoothed) * (raw > smoothed ? 0.34 : 0.16);
        const active = smoothed > 0.12;
        stability = Math.max(
          0,
          Math.min(1, stability + (active ? 0.026 : -0.055)),
        );
        const next = {
          active,
          intensity: smoothed,
          stability,
          source: "microphone",
        };
        signalRef.current = next;

        if (now - lastUiUpdateRef.current > 80) {
          lastUiUpdateRef.current = now;
          setMeter(next);
        }
        frameRef.current = window.requestAnimationFrame(sample);
      };

      frameRef.current = window.requestAnimationFrame(sample);
    } catch (error) {
      stopMicrophone();
      signalRef.current = { ...EMPTY_SIGNAL, source: "keyboard" };
      setMeter(signalRef.current);
      setMode(error?.name === "NotAllowedError" ? "denied" : "fallback");
    }
  }, [stopMicrophone, useKeyboardFallback]);

  useEffect(() => stopMicrophone, [stopMicrophone]);

  return {
    mode,
    meter,
    signalRef,
    enableMicrophone,
    useKeyboardFallback,
    disable,
  };
}
