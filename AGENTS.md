# rbs-inline-syntax

A VS Code extension that highlights rbs-inline `# @rbs` and `# @dynamic` annotations in Ruby comments, as an injection grammar on top of Ruby LSP's Ruby grammar.

## Commands

Everything runs through its `bin/` script, never a tool directly (`rake`, `rubocop`, `steep`, `vitest`, `oxlint`, `tsc`, `vite`, `playwright`).

Don't edit AGENTS.md unless the task asks for it. Its shared sections come from blueprint and change only there.

| Script                               | What it does                                                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `bin/setup`                          | Install dependencies on a fresh checkout                                                                                |
| `bin/test [paths]`                   | Run the tests; pass files to run only those                                                                             |
| `bin/lint [--fix] [paths]`           | Check lint and formatting; `--fix` fixes what it can                                                                    |
| `bin/suppressions [--report] [base]` | List the lines the branch adds that suppress a lint or type check, failing if there are any; `--report` only lists them |
| `bin/check`                          | `bin/lint --fix`, `bin/typecheck`, `bin/test`: run before calling a change done                                         |
| `bin/ci`                             | Run exactly what CI runs, without fixes: run before pushing                                                             |

## Layout

- `syntaxes/rbs-inline.injection.json` is the extension: a TextMate grammar that `package.json`'s `contributes.grammars` injects into `source.ruby`. It only adds scopes, so it works alongside Ruby LSP. There is no JavaScript to ship.
- Type tokens use the same scopes as Ruby LSP's `#:` signature highlighting (`*.rbs`), so both annotation styles look alike. Reuse those scopes rather than inventing new ones.
- `test/grammar.test.js` tokenizes Ruby with `vscode-textmate` against Ruby LSP's own grammars. Every grammar change gets a test there.
- `test/ruby-lsp.js` pins the Ruby LSP release those grammars come from (`rubyLspVersion`), downloads them once into `node_modules/.cache/`, and hands the directory to the tests. Its download and cache take `fetch` and the file system as parameters, so `test/ruby-lsp.test.js` drives them with fakes. Renovate bumps the pin through the custom manager in `renovate.json`.
- `.vscodeignore` decides what goes into the `.vsix`: add every new development-only file to it.

## Releasing

release-please opens a release PR from the Conventional Commit PR titles on `main`; merging it tags the release. `.github/workflows/release.yml` then packages the `.vsix` with the locked `vsce` in an unprivileged job, publishes that file to the VS Code Marketplace and Open VSX from the `release` environment (OIDC trusted publishing, no stored tokens), and attaches it to the GitHub release. The trusted publishers are tied to the file name `release.yml` and the `release` environment, so never rename either. Never edit the version or `CHANGELOG.md` by hand (`oxfmt` ignores it).

## Differences from blueprint

Deliberate, because the extension ships a JSON grammar and no code:

- **Tests live in `test/`**, not beside the source: the source is `syntaxes/rbs-inline.injection.json`, which has no module for a test to sit beside.
- **Coverage measures every `.js` file**, not a `src/` folder. vitest leaves out test files and its own config, which leaves `test/ruby-lsp.js`, held to blueprint's per-file thresholds (100% of branches) by `test/ruby-lsp.test.js`.
- **Plain JavaScript, no TypeScript**, so no `tsconfig.json` and no `bin/typecheck`.
- **No `bin/build`.** The shared script builds Vite bundles only; the `.vsix` is packaged by `pnpm exec vsce package` in `release.yml`'s `package` job.
- **`renovate.json` adds a custom manager** for the Ruby LSP pin in `test/ruby-lsp.js`, which no shared manager reads.
- **`pnpm-workspace.yaml` denies `@vscode/vsce-sign`'s install script** (`allowBuilds`): it only installs the signing binary for `vsce --signTool`, which isn't used.

## Code style

- Prefer functional style: enumerable / array methods (`map`, `filter`, `reduce`) over manual loops.
- Favor immutability — return new values rather than mutating arguments. `Bottrall/NoArgumentMutation` and `bottrall/no-argument-mutation` flag the mutating calls they can see.
- Write pure functions where possible; isolate side effects (I/O, DB, network) behind clear boundaries.
- Use a class only when an instance has identity, lifecycle, or mutable state. Otherwise use a module of pure functions. A class whose methods are all static (`self.foo`) is a module wearing pants (`Style/StaticClass` flags it).
- Default to composition — pass collaborators ("has-a") rather than inheriting from a parent ("is-a"). For shared _shape_, use an interface, structural type, or duck typing. Reserve inheritance for genuine "is-a" with shared _implementation_, or framework-mandated parents (`ApplicationRecord`, `Sidekiq::Worker`, custom `Error` subclasses).
- Don't use thrown exceptions for control flow — return an explicit result type, or follow the pattern this repo already uses. Reserve `throw` / `raise` for truly exceptional circumstances: programmer errors, unrecoverable state, framework-level boundaries.
- Never add a lint or type suppression (`rubocop:disable`, `steep:ignore`, `oxlint-disable`, `@ts-expect-error`) without the owner's approval: restructure the code, or stop and ask. CI fails on a new one until the PR carries `suppression-approved`.
- Ruby idioms: use `partition` rather than `any?` plus `reject`. `Bottrall/EnumeratorShapes` flags `each_with_index.map`, `[*a, *b]` and `[x].compact`. Inline a single-use constant unless its name explains something. Extract a `let` once it has two users.

### Dependency injection

Don't construct or reach for collaborators inside a function or class — accept them as constructor or function parameters, typed as the **smallest interface** that captures what the function actually uses (`Emailer` with a `send` method, not `SendgridEmailService` with its 40-method API). Wire concrete implementations at the **application edge** — `main`, the entry point, a composition root.

Process-wide state (the clock, randomness, `ENV`, globals, `$LOADED_FEATURES`, `ObjectSpace`) is a collaborator: read it at the entry point and pass it in; a parameter's default value may read it. The same goes for data: take the field you read, not the record that holds it. `Bottrall/AmbientState` and `bottrall/ambient-state` flag reads of it outside entry points.

**Smell:** a long parameter list is a sign the unit does too much. Treat it as a question, not a limit: when you add a parameter to a list that's already long, or meet one, work out why it grew. Usually some parameters are only passed through to another call, different parts of the body use different groups of them, or callers always pass some together. Fix the cause: split the unit by responsibility, pass the collaborator that owns the passed-through values, or, if callers already treat a group as one thing, name it as a real concept. Never hide the count in a hash, a `Data` bag or `**options` that exists only to carry the parameters.

**Exempt:** framework globals that ship first-class test seams — Rails `ActiveRecord` (`User.find`, `user.save`), `ActionMailer` (`UserMailer.welcome(user).deliver_later`), `ActiveJob`. The test database, `ActionMailer::TestHelper`, and `perform_enqueued_jobs` already provide the seam DI exists to create, so calling them in place costs none of the testability or swappability the rule protects. The rule still binds collaborators that lack such a seam: third-party clients (`Stripe::Client`, an HTTP or S3 SDK) and this repo's own service objects — inject those.

## Testing

- Every module of behaviour gets a test file, even if it's only a smoke test. A unit needs no test file if it has no behaviour (pure constants, data definitions, types), is a script that doesn't ship, or is a wrapper over stdlib. `Bottrall/RequireTestFile` and `bottrall/require-colocated-test` check that a file defining behaviour has one.
- Only test what can change. Static code — generated files, constants, trivial accessors — gets at most a smoke test. Generated code is pinned at its generator: test the generator, not each generated output.
- A test that pins a why is a last resort, for when a better name and a better design can't make the code obvious. It's for a fact outside the code that a change could break unseen, such as a caller that relies on the behaviour or another tool's quirk, and its name states that fact ("keeps in-flight handlers running after the input ends, because embedders rely on it"). Every other test name states the behaviour only.
- A test file tests only the concerns of the unit it's mapped to. If testing X requires driving Y's entry point, either the behaviour belongs in X's own file with collaborators injected, or Y's file is covering for a missing X test. A behaviour belongs to the unit whose contract it is, even when observing it means calling through an object that unit returns. A composer's tests assert the composer's outcomes only — never a collaborator's branches, which are pinned in the collaborator's own file.
- Order tests the way the code is ordered: `describe` blocks follow the order of the methods in the source. `Bottrall/TestOrder` and `bottrall/test-order` check this. Inside one, refusals and early returns come first, in the order the code checks them, then the main path, then whole-result tests. In Ruby, `bin/ci` prints the order a `describe`'s tests should follow, by how far into its method each one runs, when they differ. Put a new test where its branch sits, not at the end.
- Test all branches in reason: every early return, conditional, and error path gets a test — unless the branch is dead or a programmer-error tripwire.
- Branch coverage is gated at 100%; a tripwire branch takes `# simplecov:disable branch -- <reason>`.
- A test must fail when you delete the branch it covers: build the input so every earlier guard passes, and give each operand of `a && b` a test where it alone decides.
- When you move behaviour into a new unit, move its tests in the same commit; the old caller keeps one test showing it's wired up.
- One assertion per test: each `it` makes exactly one `assert_*` or `expect`. A test that wants two is two tests.
- In Ruby, to check an error's message, use `assert_raises_with_message`; capturing the error and asserting on it is two assertions.
- Never mock code you own. Don't patch a module, method or import to change what it does (`vi.mock`, `vi.spyOn`, `Minitest::Mock`, `stub`); pass the unit a fake through the parameters it already takes its collaborators by.

## Comments and documentation

No comments (`Bottrall/NoComments`, `bottrall/no-comments`) except machine annotations, directives with their reasons and license notices. Code should be obvious on its own. When it isn't, fix the code: first a better name, so it says what a thing is or does; then a better design, because code that needs explaining is often a design smell, such as a fact kept in two places, a hidden dependency, or a function doing two things. Only when neither can carry it is a why pinned in a test (see testing.md).

Documentation lives in the guides, not in comments. What a signature can't express — what a method raises, ordering guarantees, what an implementer must honour — is documented there.

## Making a change

These are mistakes no check can decide. Read them before you write and again before you hand back.

Before writing:

- Before adding a constant, regex, formula or helper, grep for one that already exists and call it, making it public if you must, rather than writing a second copy that can drift.
- Before writing a loop, format string or helper over a core type or a gem's objects, check that type's methods and use the built-in when one does the job.
- Before adding a new type, entry kind or file, check whether an existing one can carry the change. Write only what this change uses: a hook, ignore or config entry for something that doesn't exist yet belongs to the change that adds it.

While writing:

- When you branch on a value a library defines (an RBS type, a parser node, a Rack callable), list every variant, including wrappers, aliases and bare generics, and handle each one or send it to the documented "unsupported" result.
- A method that promises a domain error or result converts only the failures it expects into that result, by naming their classes. Anything unexpected propagates: never `rescue StandardError` or a bare `rescue` to keep a contract. Code in `rescue` and `ensure` must not raise. A loop that must survive a user's edit (a dev server, a watcher) rescues only the errors that edit can cause, reports them, and lets anything else crash.
- A size limit on input doesn't limit the work. For each parser of untrusted input, name what grows with it (error count, copied strings, digits, retries) and cap each one before doing the work.
- When one side writes a value and another reads it back, test the awkward values round-trip, and run any generator or diff twice to show the second run changes nothing.
- Don't add a fallback (`|| {}`, `&.`, a default) for a case no real input reaches; use `fetch` so a broken assumption fails loudly.

After a change:

- When behaviour changes, find every sentence in the README and guides about it and make each one match what the code checks.
- Docs describe the code as it is. What changed, since which version and how to upgrade go in the PR title and body, which become the changelog, never in a README, guide or comment. A breaking change gets a `!` in its title and a `BREAKING CHANGE:` footer saying what users must do.
- When a review finds a bug, fix its class: search the diff for the same shape and test each instance.
- A follow-up you mention in a PR body is an issue you file before merging.
