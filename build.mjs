import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const bundle = await build({
  entryPoints: ["src/main.js"],
  minify: true,
  write: false,
  bundle: true,
  outdir: "dist",
  legalComments: "inline",
});
const get = (ext) => bundle.outputFiles.find((x) => x.path.endsWith(ext)).text;
const licenses = ["codemirror", "diff", "yaml", "fflate"]
  .map((n) => n + "\n" + readFileSync("node_modules/" + n + "/LICENSE", "utf8"))
  .join("\n");
mkdirSync("dist", { recursive: true });
writeFileSync(
  "dist/index.html",
  readFileSync("src/index.html", "utf8")
    .replaceAll(
      "MOON_QR_DATA",
      "data:image/webp;base64," +
        readFileSync("docs/images/moon.webp").toString("base64"),
    )
    .replace("/*CSS*/", () => get(".css"))
    .replace(
      "/*JS*/",
      () =>
        get(".js").replace(/<\/script/gi, "<\\/script") +
        "\n/*\n" +
        licenses +
        "*/",
    ),
);
