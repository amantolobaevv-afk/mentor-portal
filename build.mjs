import { readFile, mkdir, writeFile } from "node:fs/promises";

const types = {
  "index.html": "text/html; charset=utf-8",
  "style.css": "text/css; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "shared.js": "text/javascript; charset=utf-8",
  "i18n.js": "text/javascript; charset=utf-8",
  "hero-mentor.jpg": "image/jpeg",
  "mentor-0.jpg": "image/jpeg",
  "mentor-1.jpg": "image/jpeg",
  "mentor-2.jpg": "image/jpeg",
  "portfolio-0.jpg": "image/jpeg",
  "portfolio-1.jpg": "image/jpeg",
};

const assets = Object.fromEntries(await Promise.all(Object.entries(types).map(async ([name, type]) => {
  return ["/" + name, [type, (await readFile("dist/" + name)).toString("base64")]];
})));
const shared = (await readFile("dist/shared.js", "utf8")).replace(/^export /gm, "");
const worker = await readFile("worker.mjs", "utf8");
await mkdir("dist/server", { recursive: true });
await writeFile("dist/server/index.js", "const assets = " + JSON.stringify(assets) + ";\n" + shared + "\n" + worker);
