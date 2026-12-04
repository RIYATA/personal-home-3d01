import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

let handLandmarker = null;
let initialized = false;

async function createLandmarker(wasmUrl, modelUrl) {
  const vision = await FilesetResolver.forVisionTasks(wasmUrl, true);
  const options = {
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };
  try {
    return {
      backend: "GPU",
      landmarker: await HandLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" },
      }),
    };
  } catch {
    return {
      backend: "CPU",
      landmarker: await HandLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { modelAssetPath: modelUrl },
      }),
    };
  }
}

self.onmessage = async ({ data }) => {
  if (data.type === "init") {
    try {
      const result = await createLandmarker(data.wasmUrl, data.modelUrl);
      handLandmarker = result.landmarker;
      initialized = true;
      self.postMessage({ type: "ready", backend: result.backend });
    } catch (error) {
      self.postMessage({
        type: "error",
        message: error instanceof Error ? error.message : "hand tracking init failed",
      });
    }
    return;
  }

  if (data.type !== "frame" || !initialized || !handLandmarker) {
    data.bitmap?.close?.();
    return;
  }

  const startedAt = performance.now();
  try {
    const result = handLandmarker.detectForVideo(data.bitmap, data.timestamp);
    const landmarks = result.landmarks?.[0]?.map(({ x, y, z }) => ({ x, y, z })) ?? null;
    self.postMessage({
      type: "result",
      landmarks,
      inferenceMs: performance.now() - startedAt,
      timestamp: data.timestamp,
    });
  } catch (error) {
    self.postMessage({
      type: "frame-error",
      message: error instanceof Error ? error.message : "hand tracking frame failed",
    });
  } finally {
    data.bitmap.close?.();
    self.postMessage({ type: "frame-done" });
  }
};
