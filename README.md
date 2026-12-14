# ci-fixtures

A small JavaScript project with seeded fixtures and a dispatch-only check workflow.

## Contents

- `src/`: two small modules, `slugify` (turns a title into a URL slug) and `parseKey` (parses a key
  such as `DEMO-7` into its project and number).
- `test/`: unit tests of the modules and of the tools.
- `checks/required.js`: the required check, plain `node:test` with no dependency.
- `fixtures/registry.json`: the seeded fixtures. Each one is a change to `src/` only, kept as a
  candidate commit on `candidate/<fixture>` whose parent is on `main`, with the result the required
  check is expected to give.
- `tools/`: the helpers the workflow calls (candidate base, candidate validation, the sandboxed runner).
- `.github/workflows/verify.yml`: the only workflow.

## The workflow

`verify.yml` starts on `workflow_dispatch` only, with three inputs: `fixture`, `candidate_sha` and
`nonce`. It has read-only permissions and its one action is pinned by commit sha. Inputs reach the
steps through environment variables and are checked before use. It confirms that the candidate is the
commit its branch names, that the candidate's parent is on `main` and that it changes `src/` only, then
runs the required check on the parent and on the candidate in a container with no network. A run prints
one result line.

## Running locally

Node 20 or later.

    npm test
    npm run required

`tools/run-required.sh` needs Docker.
