import path from "node:path";

import { describe, expect, inject, it } from "vitest";

import provideCachedRubyLspGrammars, { cacheRubyLspGrammars } from "./ruby-lsp.js";

const dir = "/cache/ruby-lsp-1.2.3";

const rubyUrl =
  "https://raw.githubusercontent.com/Shopify/ruby-lsp/vscode-ruby-lsp-v1.2.3/vscode/grammars/ruby.cson.json";
const rbsUrl =
  "https://raw.githubusercontent.com/Shopify/ruby-lsp/vscode-ruby-lsp-v1.2.3/vscode/grammars/rbs.injection.json";

function fakeFetch(failingUrl = "") {
  const fetched = [];
  function fetchUrl(url) {
    fetched.push(url);
    return Promise.resolve(
      url === failingUrl
        ? { ok: false, status: 404, statusText: "Not Found", text: () => Promise.resolve("") }
        : {
            ok: true,
            status: 200,
            statusText: "OK",
            text: () => Promise.resolve(`body of ${url}`),
          },
    );
  }
  return { fetchUrl, fetched };
}

function fakeFiles(existing = []) {
  const made = [];
  const written = [];
  const files = {
    exists: (file) => existing.includes(file),
    mkdir: (directory, options) => {
      made.push([directory, options]);
      return Promise.resolve();
    },
    writeFile: (file, body) => {
      written.push([file, body]);
      return Promise.resolve();
    },
  };
  return { files, made, written };
}

const cachedPaths = [path.join(dir, "ruby.cson.json"), path.join(dir, "rbs.injection.json")];

function cache({ fetchUrl = fakeFetch().fetchUrl, files = fakeFiles().files } = {}) {
  return cacheRubyLspGrammars({ version: "1.2.3", dir, fetchUrl, files });
}

describe(cacheRubyLspGrammars, () => {
  it("doesn't download when every grammar is cached", async () => {
    const { fetchUrl, fetched } = fakeFetch();
    await cache({ fetchUrl, files: fakeFiles(cachedPaths).files });
    expect(fetched).toEqual([]);
  });

  it("returns the directory when every grammar is cached", async () => {
    await expect(cache({ files: fakeFiles(cachedPaths).files })).resolves.toBe(dir);
  });

  it("downloads every grammar when only some are cached", async () => {
    const { fetchUrl, fetched } = fakeFetch();
    await cache({ fetchUrl, files: fakeFiles([cachedPaths[0]]).files });
    expect(fetched).toEqual([rubyUrl, rbsUrl]);
  });

  it("rejects with the URL and status when a download fails", async () => {
    await expect(cache({ fetchUrl: fakeFetch(rbsUrl).fetchUrl })).rejects.toThrow(
      `${rbsUrl}: 404 Not Found`,
    );
  });

  it("downloads each grammar from the Ruby LSP release's tag", async () => {
    const { fetchUrl, fetched } = fakeFetch();
    await cache({ fetchUrl });
    expect(fetched).toEqual([rubyUrl, rbsUrl]);
  });

  it("creates the directory with its parents", async () => {
    const { files, made } = fakeFiles();
    await cache({ files });
    expect(made).toEqual([[dir, { recursive: true }]]);
  });

  it("writes each grammar's body into the directory", async () => {
    const { files, written } = fakeFiles();
    await cache({ files });
    expect(written).toEqual([
      [cachedPaths[0], `body of ${rubyUrl}`],
      [cachedPaths[1], `body of ${rbsUrl}`],
    ]);
  });

  it("returns the directory after downloading", async () => {
    await expect(cache()).resolves.toBe(dir);
  });
});

describe(provideCachedRubyLspGrammars, () => {
  it("provides the cached grammars' directory to the tests", async () => {
    const provided = [];
    await provideCachedRubyLspGrammars({ provide: (key, value) => provided.push([key, value]) });
    expect(provided).toEqual([["rubyLspGrammars", inject("rubyLspGrammars")]]);
  });
});
