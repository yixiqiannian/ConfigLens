import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const base = process.argv[2] || "HEAD";
if (!/^(HEAD|[a-f0-9]{7,40})$/.test(base))
  throw Error("Use HEAD or a commit SHA");
const changes = git("diff", "--name-only", base, "--").trim().split("\n");
if (
  changes.some((p) =>
    /^(src\/|scripts\/|Dockerfile|compose\.yaml|package|server\.mjs|build\.mjs|tests\/)/.test(
      p,
    ),
  )
) {
  const now = readFileSync("CHANGELOG.md", "utf8");
  const prior = git("ls-tree", "--name-only", base, "--", "CHANGELOG.md")
    ? git("show", base + ":CHANGELOG.md")
    : "";
  const lines = prior.split("\n").filter((l) => l.trim());
  const next = now.split("\n");
  let i = 0;
  for (const line of next) if (line === lines[i]) i++;
  if (
    i < lines.length ||
    !next.some((l) => l.startsWith("- ") && !lines.includes(l))
  )
    throw Error("请保留原有更新记录并追加一条新的列表项");
}
