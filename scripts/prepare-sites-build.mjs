import {
  access,
  copyFile,
  mkdir,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, resolve } from "node:path";

const root = process.cwd();
const dist = resolve(root, "dist");

const unusedDeploymentAssets = [
  "models/little-witch-rigged.glb",
  "models/dog-animated.glb",
  "models/intro-cozy-room-sleep.glb",
  "models/intro-cozy-room.glb",
  "models/witch-intro.glb",
  "models/witch-walking.glb",
  "models/book-closing.glb",
];

for (const relativePath of unusedDeploymentAssets) {
  await rm(resolve(dist, relativePath), { force: true });
}

// Sites exposes static files from dist/client through the ASSETS binding.
// Vite writes them directly into dist, so move the client build into the
// expected directory before creating the worker entry point.
const clientDirectory = resolve(dist, "client");
await rm(clientDirectory, { recursive: true, force: true });
await mkdir(clientDirectory, { recursive: true });

for (const entry of await readdir(dist, { withFileTypes: true })) {
  if (["client", "server", ".openai"].includes(entry.name)) {
    continue;
  }

  await rename(resolve(dist, entry.name), resolve(clientDirectory, basename(entry.name)));
}

const serverDirectory = resolve(dist, "server");
await mkdir(serverDirectory, { recursive: true });

const workerSource = `const notFound = () =>
  new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

export default {
  async fetch(request, env) {
    if (!env?.ASSETS || !["GET", "HEAD"].includes(request.method)) {
      return notFound();
    }

    const response = await env.ASSETS.fetch(request);
    if (response.status !== 404) {
      return response;
    }

    const url = new URL(request.url);
    const hasFileExtension = /\\.[a-z0-9]+$/i.test(url.pathname);
    if (hasFileExtension) {
      return response;
    }

    const indexUrl = new URL("/index.html", url);
    return env.ASSETS.fetch(new Request(indexUrl, request));
  },
};
`;

await writeFile(resolve(serverDirectory, "index.js"), workerSource);

const hostingSource = resolve(root, ".openai", "hosting.json");
try {
  await access(hostingSource);
  const hostingDirectory = resolve(dist, ".openai");
  await mkdir(hostingDirectory, { recursive: true });
  await copyFile(hostingSource, resolve(hostingDirectory, "hosting.json"));
} catch {
  // 本地普通预览不要求 Sites 配置。
}
