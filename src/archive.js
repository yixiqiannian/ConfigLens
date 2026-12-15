import { unzipSync } from "fflate";
export const supported = (p) =>
  /\.(conf|ya?ml|json|inc)$|(^|\/)nginx$/i.test(p);
export function unpack(bytes, remaining = 8000000, slots = 150) {
  if (bytes.length > 10000000) throw Error("ZIP 文件超过 10 MB");
  const paths = new Set();
  let entries = 0;
  const result = unzipSync(bytes, {
    filter: (item) => {
      if (++entries > 2000) throw Error("ZIP 条目过多");
      const path = item.name;
      if (!supported(path) || path.endsWith("/")) return false;
      if (
        path.length > 512 ||
        /[\\:\x00-\x1f]/.test(path) ||
        path.split("/").some((p) => !p || p === "." || p === "..")
      )
        throw Error("ZIP 含无效路径");
      if (
        path
          .split("/")
          .some(
            (p) =>
              p.startsWith(".") ||
              ["__MACOSX", "node_modules", "vendor"].includes(p),
          )
      )
        return false;
      if (paths.has(path)) throw Error("ZIP 内有重名文件");
      if (
        item.originalSize > 1000000 ||
        item.originalSize > remaining ||
        paths.size >= slots
      )
        throw Error("解压后超过单文件 1 MB、每批 150 份或 8 MB 限制");
      paths.add(path);
      remaining -= item.originalSize;
      return true;
    },
  });
  if (!paths.size) throw Error("ZIP 中没有支持的配置文件");
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  return [...paths].map((p) => {
    const text = decoder.decode(result[p]);
    if (text.includes("\0")) throw Error("ZIP 含非文本配置");
    return [p, text, result[p].length];
  });
}
