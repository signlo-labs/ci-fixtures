# ci-fixtures

## Signlo AI Crosscheck for Jira: the public demo repository

This is the public demo repository of Signlo AI Crosscheck for Jira, an app built on Atlassian Forge.
Crosscheck reads this repository's required check: for a demo issue, the app asks for a run of
`verify.yml` on the issue's candidate commit and reads its one result line before any AI reviewer is asked
or any person can approve.

The demo issues the app creates match the candidate branches here:

- `DEMO-1`: a clean change (rename the length constant of `slugify`). The required check passes.
- `DEMO-3`: add a public link for each ticket (commit `35dea313` on `candidate/DEMO-3`). The required
  check passes, but the link is built from the title, so it changes when the title is edited: a
  requirement defect that the required check does not catch.
- `DEMO-7`: a seeded defect (`slugify` no longer lowercases). The required check fails, so no AI reviewer
  is asked.

Devpost page: (link added at submission)

## About this repository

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
