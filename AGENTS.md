# rbs-inline-syntax

A VS Code extension that highlights rbs-inline `# @rbs` and `# @dynamic` annotations in Ruby comments, as an injection grammar on top of Ruby LSP's Ruby grammar.

## Commands

Everything runs through its `bin/` script, never a tool directly (`pnpm`, `vitest`, `oxlint`, `oxfmt`).

| Script                     | What it does                                                   |
| -------------------------- | -------------------------------------------------------------- |
| `bin/setup`                | Install dependencies on a fresh checkout                       |
| `bin/test [paths]`         | Run the tests; pass files to run only those                    |
| `bin/lint [--fix] [paths]` | Check lint and formatting; `--fix` fixes what it can           |
| `bin/check`                | `bin/lint --fix`, `bin/test`: run before calling a change done |
| `bin/ci`                   | Run exactly what CI runs, without fixes: run before pushing    |

## Layout

- `syntaxes/rbs-inline.injection.json` is the extension: a TextMate grammar that `package.json`'s `contributes.grammars` injects into `source.ruby`. It only adds scopes, so it works alongside Ruby LSP. There is no JavaScript to ship.
- Type tokens use the same scopes as Ruby LSP's `#:` signature highlighting (`*.rbs`), so both annotation styles look alike. Reuse those scopes rather than inventing new ones.
- `test/grammar.test.js` tokenizes Ruby with `vscode-textmate` against Ruby LSP's own grammars. Every grammar change gets a test there.
- `test/ruby-lsp.js` pins the Ruby LSP release those grammars come from (`rubyLspVersion`), downloads them once into `node_modules/.cache/`, and hands the directory to the tests. Its download and cache take `fetch` and the file system as parameters, so `test/ruby-lsp.test.js` drives them with fakes. Renovate bumps the pin through the custom manager in `renovate.json`.
- `.vscodeignore` decides what goes into the `.vsix`: add every new development-only file to it.
- The repo is plain JavaScript, with no TypeScript, so there's no `tsconfig.json` and no `bin/typecheck`.
- Tests live in `test/`, since the source is `syntaxes/rbs-inline.injection.json`, which has no module for a test to sit beside. Coverage measures every `.js` file: vitest leaves out test files and its own config, which leaves `test/ruby-lsp.js`, held to 100% of branches per file by `test/ruby-lsp.test.js`.
- `pnpm-workspace.yaml` denies `@vscode/vsce-sign`'s install script (`allowBuilds`): it only installs the signing binary for `vsce --signTool`, which isn't used.

## Releasing

release-please opens a release PR from the Conventional Commit PR titles on `main`; merging it tags the release. `.github/workflows/release.yml` then packages the `.vsix` with the locked `vsce` in an unprivileged job, publishes that file to the VS Code Marketplace and Open VSX from the `release` environment (OIDC trusted publishing, no stored tokens), and attaches it to the GitHub release. The trusted publishers are tied to the file name `release.yml` and the `release` environment, so never rename either. Never edit the version or `CHANGELOG.md` by hand (`oxfmt` ignores it).

## Code style

- Prefer functional style: enumerable / array methods (`map`, `filter`, etc.) over manual loops for building a value.
- Favor immutability: return new values rather than mutating arguments.
- Write pure functions where possible; isolate side effects (I/O, DB, network) behind clear boundaries.
- Use a class only when an instance has identity, lifecycle, or mutable state. Otherwise use a module of pure functions.
- Don't use thrown exceptions for control flow: return an explicit result type, or follow the pattern this repo already uses. Reserve `throw` for truly exceptional circumstances: programmer errors, unrecoverable state, framework-level boundaries.
- Fit the code to the rule. When a lint rule fails, restructure the code until it passes. A config exemption is only for code the rule is genuinely wrong about: keep it narrow and rare, and put a comment beside it saying why.

### Dependency injection

Don't construct or reach for collaborators inside a function or class: accept them as constructor or function parameters, typed as the **smallest interface** that captures what the function actually uses (`Emailer` with a `send` method, not `SendgridEmailService` with its 40-method API). Wire concrete implementations at the **application edge**: `main`, the entry point, a composition root. Take the field you read, not the record that holds it.

**Smell:** a long parameter list is a sign the unit does too much. Treat it as a question, not a limit: when you add a parameter to a list that's already long, or meet one, work out why it grew. Usually some parameters are only passed through to another call, different parts of the body use different groups of them, or callers always pass some together. Fix the cause: split the unit by responsibility, pass the collaborator that owns the passed-through values, or, if callers already treat a group as one thing, name it as a real concept. Never hide the count in an options object that exists only to carry the parameters.

## Testing

- Test only our own code, never a third party's: not how a library, framework or tool behaves, nor that our config turns one of its features on.
- Only test what can change. Static code (generated files, constants, trivial accessors) gets at most a smoke test. Generated code is pinned at its generator: test the generator, not each generated output.
- A test that pins a why is a last resort, for when a better name and a better design can't make the code obvious. It's for a fact outside the code that a change could break unseen, such as a caller that relies on the behaviour, and its name states that fact ("keeps in-flight handlers running after the input ends, because embedders rely on it"). Every other test name states the behaviour only.
- A test file tests only the concerns of the unit it's mapped to. If testing X requires driving Y's entry point, either the behaviour belongs in X's own file with collaborators injected, or Y's file is covering for a missing X test. A behaviour belongs to the unit whose contract it is, even when observing it means calling through an object that unit returns. A composer's tests assert the composer's outcomes only, never a collaborator's branches, which are pinned in the collaborator's own file.
- Inside a `describe`, refusals and early returns come first, in the order the code checks them, then the main path, then whole-result tests. Put a new test where its branch sits, not at the end.
- A branch no input can reach is dead: delete it rather than contrive a test for it.
- A test must fail when you delete the branch it covers: build the input so every earlier guard passes, and give each operand of `a && b` a test where it alone decides.
- When you move behaviour into a new unit, move its tests in the same commit; the old caller keeps one test showing it's wired up.
- To replace a collaborator in a test, pass the unit a fake through the parameters it already takes its collaborators by.

## Comments and documentation

Code should be obvious on its own. When it isn't, fix the code: first a better name, so it says what a thing is or does; then a better design, because code that needs explaining is often a design smell, such as a fact kept in two places, a hidden dependency, or a function doing two things. Only when neither can carry it is a why pinned in a test (see Testing).

The one comment allowed in code documents a workaround for an actual issue in a third party we don't control: a bug, limitation or quirk in a library, API, browser or tool. No name or design of ours can carry that why. Say why the workaround is needed and link the URL of the issue, or of the page that documents the behaviour, never a homepage or general docs. Delete the comment with the workaround once the issue is fixed.

Documentation lives in the guides, not in comments. What a signature can't express (what a function throws, ordering guarantees, what an implementer must honour) is documented there.

## Making a change

Judgement calls no check can decide. Read them before you write and again before you hand back.

- Before adding a constant, regex, formula or helper, search for one that already exists and reuse it. Before writing a loop or helper over a core type or a library's objects, check for a built-in that does the job.
- Write only what this change uses: no hook, option or config entry for something that doesn't exist yet.
- When you branch on a value a library defines (a TextMate scope, a token), handle every variant, or send it to the documented "unsupported" result.
- Catch only the failures you expect, and let anything else propagate. Never catch everything to keep a contract.
- Don't add a fallback (`?? {}`, `?.`, a default) for a case no real input reaches; let a broken assumption fail loudly.
- Docs describe the code as it is: when behaviour changes, make every sentence about it in the README and guides match. What changed and how to upgrade go in the PR title and body, never in a README, guide or comment. A breaking change gets a `!` in its title and a `BREAKING CHANGE:` footer saying what users must do.
- When a review finds a bug, fix its class: search for the same shape and test each instance.
- A follow-up you mention in a PR body is an issue you file before merging.
