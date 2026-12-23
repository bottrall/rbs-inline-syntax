import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const rubyLspVersion = "0.10.8";

const grammarNames = ["ruby.cson.json", "rbs.injection.json"];

function grammarUrl(version, name) {
  return `https://raw.githubusercontent.com/Shopify/ruby-lsp/vscode-ruby-lsp-v${version}/vscode/grammars/${name}`;
}

async function download(fetchUrl, version, name) {
  const url = grammarUrl(version, name);
  const response = await fetchUrl(url);
  if (!response.ok) {
    throw new Error(`${url}: ${response.status} ${response.statusText}`);
  }
  return { name, body: await response.text() };
}

export async function cacheRubyLspGrammars({ version, dir, fetchUrl, files }) {
  if (grammarNames.every((name) => files.exists(path.join(dir, name)))) {
    return dir;
  }
  const grammars = await Promise.all(grammarNames.map((name) => download(fetchUrl, version, name)));
  await files.mkdir(dir, { recursive: true });
  await Promise.all(grammars.map(({ name, body }) => files.writeFile(path.join(dir, name), body)));
  return dir;
}

export default async function provideCachedRubyLspGrammars(project) {
  const dir = await cacheRubyLspGrammars({
    version: rubyLspVersion,
    dir: path.join(
      import.meta.dirname,
      "..",
      "node_modules",
      ".cache",
      `ruby-lsp-${rubyLspVersion}`,
    ),
    fetchUrl: fetch,
    files: { exists: existsSync, mkdir, writeFile },
  });
  project.provide("rubyLspGrammars", dir);
}
