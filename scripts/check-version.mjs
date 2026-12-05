import { readFileSync } from "node:fs";
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const version = json("package.json").version;
const configs = ["src-tauri/Cargo.toml", "core/Cargo.toml"];
const versions = configs.map(
  (path) => readFileSync(path, "utf8").match(/^version = "([^"]+)"$/m)?.[1],
);
versions.push(json("src-tauri/tauri.conf.json").version);
if (versions.some((value) => value !== version))
  throw new Error("The launcher version differs across project manifests");
if (
  process.env.GITHUB_REF_TYPE === "tag" &&
  process.env.GITHUB_REF_NAME !== "v" + version
) {
  throw new Error("The release tag must match the project version v" + version);
}
