import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { describe, expect, inject, it } from "vitest";
import oniguruma from "vscode-oniguruma";
import textmate from "vscode-textmate";

const require = createRequire(import.meta.url);

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function grammarFiles() {
  const rubyLspDir = inject("rubyLspGrammars");
  return {
    "source.ruby": path.join(rubyLspDir, "ruby.cson.json"),
    "rbs-comment.injection": path.join(rubyLspDir, "rbs.injection.json"),
    "rbs-inline.injection": new URL("../syntaxes/rbs-inline.injection.json", import.meta.url),
  };
}

async function loadRuby() {
  const wasm = readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm")).buffer;
  await oniguruma.loadWASM(wasm);
  const files = grammarFiles();
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (string) => new oniguruma.OnigString(string),
    }),
    loadGrammar: (scopeName) =>
      Promise.resolve(files[scopeName] ? readJson(files[scopeName]) : null),
    getInjections: (scopeName) =>
      scopeName === "source.ruby" ? ["rbs-comment.injection", "rbs-inline.injection"] : [],
  });
  return registry.loadGrammar("source.ruby");
}

const ruby = await loadRuby();

function tokenize(source) {
  const tokens = [];
  let stack = textmate.INITIAL;
  for (const line of source.split("\n")) {
    const result = ruby.tokenizeLine(line, stack);
    tokens.push(
      ...result.tokens.map((token) => ({
        text: line.slice(token.startIndex, token.endIndex),
        scopes: token.scopes,
      })),
    );
    stack = result.ruleStack;
  }
  return tokens;
}

function scopesOf(source, text) {
  const token = tokenize(source).find((candidate) => candidate.text === text);
  expect(token, `no token ${JSON.stringify(text)} in ${JSON.stringify(source)}`).toBeDefined();
  return token.scopes;
}

function assertScope(source, text, scope) {
  const scopes = scopesOf(source, text);
  expect(scopes, `${JSON.stringify(text)} lacks ${scope}: ${scopes.join(" ")}`).toContain(scope);
}

function refuteScope(source, text, scope) {
  expect(scopesOf(source, text), `${JSON.stringify(text)} has ${scope}`).not.toContain(scope);
}

function refuteScopeAnywhere(source, scope) {
  const token = tokenize(source).find((candidate) => candidate.scopes.includes(scope));
  expect(
    token,
    `${JSON.stringify(token?.text)} has ${scope} in ${JSON.stringify(source)}`,
  ).toBeUndefined();
}

describe("@rbs annotations", () => {
  it("scopes the @rbs keyword", () => {
    assertScope("# @rbs name: String", "@rbs", "storage.type.annotation.rbs");
  });

  it("scopes the annotation when the comment is indented", () => {
    assertScope("    # @rbs name: String", "@rbs", "storage.type.annotation.rbs");
  });

  it("leaves the annotation out of the plain comment scope", () => {
    refuteScope("  # @rbs name: String", "String", "comment.line.number-sign.ruby");
  });

  it("does not match a longer word starting with @rbs", () => {
    refuteScopeAnywhere("# @rbsx name: String", "meta.annotation.rbs-inline");
  });

  it("ignores @rbs inside a string", () => {
    refuteScopeAnywhere('x = "# @rbs name: String"', "meta.annotation.rbs-inline");
  });

  it("ignores @rbs inside a plain-text heredoc", () => {
    refuteScopeAnywhere("x = <<~TEXT\n  # @rbs name: String\nTEXT", "meta.annotation.rbs-inline");
  });
});

describe("@rbs directives", () => {
  it("scopes module-self", () => {
    assertScope(
      "# @rbs module-self Riffer::Rig::Runtime",
      "module-self",
      "keyword.other.directive.rbs",
    );
  });

  it("scopes generic", () => {
    assertScope("# @rbs generic T", "generic", "keyword.other.directive.rbs");
  });

  it("scopes a variance modifier", () => {
    assertScope("# @rbs generic out T < Object", "out", "storage.modifier.variance.rbs");
  });
});

describe("@rbs return", () => {
  it("scopes return as a keyword", () => {
    assertScope("# @rbs return: void", "return", "keyword.other.return.rbs");
  });

  it("scopes the return type", () => {
    assertScope("# @rbs return: void", "void", "support.type.builtin.rbs");
  });
});

describe("@rbs parameters", () => {
  it("scopes a plain parameter name", () => {
    assertScope("# @rbs name: String", "name", "variable.parameter.function.rbs");
  });

  it("scopes a splat parameter name", () => {
    assertScope("# @rbs *chunks: String", "*chunks", "variable.parameter.function.rbs");
  });

  it("scopes a double-splat parameter name", () => {
    assertScope("# @rbs **opts: untyped", "**opts", "variable.parameter.function.rbs");
  });

  it("scopes a block parameter name", () => {
    assertScope("# @rbs &block: () -> void", "&block", "variable.parameter.function.rbs");
  });

  it("scopes an anonymous block parameter", () => {
    assertScope("# @rbs &: () -> void", "&", "variable.parameter.function.rbs");
  });

  it("scopes an optional block parameter", () => {
    assertScope("# @rbs &?block: () -> void", "&?block", "variable.parameter.function.rbs");
  });
});

describe("@rbs variables", () => {
  it("scopes an instance variable", () => {
    assertScope("# @rbs @mutex: Thread::Mutex", "@mutex", "variable.other.readwrite.instance.rbs");
  });

  it("scopes a class-level instance variable", () => {
    assertScope(
      "# @rbs self.@extensions: Hash[String, Integer]",
      "self.@extensions",
      "variable.other.readwrite.instance.rbs",
    );
  });

  it("scopes a class variable", () => {
    assertScope(
      "# @rbs!\n#   @@count: Integer",
      "@@count",
      "variable.other.readwrite.instance.rbs",
    );
  });
});

describe("@rbs descriptions", () => {
  it("scopes text after -- as a description", () => {
    assertScope(
      "# @rbs name: String -- the display name",
      "-- the display name",
      "comment.line.description.rbs",
    );
  });
});

describe("@rbs types", () => {
  it("scopes a constant", () => {
    assertScope("# @rbs host: Riffer::Rig::Host", "Host", "variable.other.constant.rbs");
  });

  it("scopes an interface", () => {
    assertScope("# @rbs host: Hosts::_Host", "_Host", "variable.other.constant.rbs");
  });

  it("scopes a builtin type", () => {
    assertScope("# @rbs ok: bool", "bool", "support.type.builtin.rbs");
  });

  it("scopes generic brackets", () => {
    assertScope("# @rbs values: Array[String]", "[", "punctuation.section.type_parameters.rbs");
  });

  it("scopes a proc arrow", () => {
    assertScope(
      "# @rbs fn: ^(Integer) -> String",
      "->",
      "punctuation.section.signature.return.rbs",
    );
  });

  it("scopes a proc caret", () => {
    assertScope("# @rbs fn: ^(Integer) -> String", "^", "punctuation.section.signature.rbs");
  });

  it("scopes a symbol literal", () => {
    assertScope("# @rbs level: :low | :high", ":low", "constant.other.symbol.rbs");
  });

  it("scopes a string literal", () => {
    assertScope('# @rbs mode: "r" | "w"', '"r"', "string.quoted.rbs");
  });

  it("scopes an integer literal", () => {
    assertScope("# @rbs code: 0 | 1", "0", "constant.numeric.rbs");
  });

  it("scopes a record key", () => {
    assertScope(
      "# @rbs opts: { url: String }",
      "url",
      "constant.other.symbol.hashkey.parameter.function.rbs",
    );
  });
});

describe("@rbs! blocks", () => {
  it("ends at a comment starting in another column", () => {
    refuteScopeAnywhere("# @rbs!\n  #   type id = String", "variable.other.constant.rbs");
  });

  it("ends at a line of code", () => {
    refuteScope("# @rbs!\n#   type id = String\n  Foo", "Foo", "meta.annotation.rbs-inline");
  });

  it("ends at a line indented no deeper than @rbs!", () => {
    refuteScope(
      "# @rbs!\n#   type id = String\n# Integer",
      " Integer",
      "meta.annotation.rbs-inline",
    );
  });

  it("ends at the next annotation", () => {
    assertScope(
      "# @rbs!\n#   type id = String\n# @rbs skip",
      "skip",
      "keyword.other.directive.rbs",
    );
  });

  it("scopes the @rbs! keyword", () => {
    assertScope("# @rbs!", "@rbs!", "storage.type.annotation.rbs");
  });

  it("scopes RBS on the @rbs! line", () => {
    assertScope("# @rbs! type id = String", "type", "keyword.other.directive.rbs");
  });

  it("scopes RBS on the lines below", () => {
    assertScope(
      "  # @rbs!\n  #   type signed_in = Household::Entities::User",
      "User",
      "variable.other.constant.rbs",
    );
  });

  it("scopes RBS after an empty comment line", () => {
    assertScope(
      "# @rbs!\n#   type id = String\n#\n#   type code = Integer",
      "Integer",
      "variable.other.constant.rbs",
    );
  });

  it("leaves the lines below out of the plain comment scope", () => {
    refuteScope("# @rbs!\n#   type id = String", "String", "comment.line.number-sign.ruby");
  });

  it("scopes a comment inside the RBS", () => {
    assertScope(
      "# @rbs!\n#   # The user's String\n#   type id = String",
      "# The user's String",
      "comment.line.number-sign.rbs",
    );
  });

  it("scopes a parameter named like a declaration keyword as a parameter", () => {
    assertScope(
      "# @rbs!\n#   def id: (String end) -> void",
      "end",
      "variable.parameter.function.rbs",
    );
  });

  it("scopes a record key starting with a declaration keyword as a key", () => {
    assertScope(
      "# @rbs!\n#   type event = {\n#     type_name: Integer\n#   }",
      "type_name",
      "constant.other.symbol.hashkey.parameter.function.rbs",
    );
  });

  it("scopes a record key named like a declaration keyword as a key", () => {
    assertScope(
      "# @rbs!\n#   type event = {\n#     end: Integer\n#   }",
      "end",
      "constant.other.symbol.hashkey.parameter.function.rbs",
    );
  });

  it("scopes a declaration keyword", () => {
    assertScope("# @rbs!\n#   type id = String", "type", "keyword.other.directive.rbs");
  });

  it("scopes a visibility modifier before a declaration", () => {
    assertScope(
      "# @rbs!\n#   private def id: () -> String",
      "private",
      "keyword.other.directive.rbs",
    );
  });

  it("scopes a declaration keyword after a visibility modifier", () => {
    assertScope("# @rbs!\n#   private def id: () -> String", "def", "keyword.other.directive.rbs");
  });

  it("scopes a method name", () => {
    assertScope(
      "# @rbs!\n#   def self.valid?: () -> bool",
      "self.valid?",
      "entity.name.function.rbs",
    );
  });

  it("scopes an instance variable", () => {
    assertScope("# @rbs!\n#   @id: String", "@id", "variable.other.readwrite.instance.rbs");
  });
});

describe("@dynamic annotations", () => {
  it("scopes the @dynamic keyword", () => {
    assertScope("  # @dynamic url, chain", "@dynamic", "storage.type.annotation.rbs");
  });

  it("scopes each method name", () => {
    assertScope("  # @dynamic url, chain", "chain", "entity.name.function.rbs");
  });
});

describe("coexistence with Ruby LSP", () => {
  it("keeps Ruby LSP's #: highlighting", () => {
    assertScope("NAME = 1 #: Integer", "Integer", "variable.other.constant.rbs");
  });

  it("leaves ordinary comments alone", () => {
    refuteScopeAnywhere("# a plain String comment", "meta.annotation.rbs-inline");
  });
});
