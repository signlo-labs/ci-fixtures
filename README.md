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

**Who reviews your AI reviewers?** Measure AI reviews. Trust human decisions.

## The problem

Teams now get code review findings from several AI reviewers. Nobody measures which reviewer is
right, what each one costs, or whether a person actually decided before work was marked Done. An AI
verdict can end up acting like an approval without anyone owning it.

## The solution

Crosscheck puts the review inside the Jira issue, where the team already decides that work is done:

1. A required script runs first (this repository's `verify.yml`). If it fails, no AI reviewer is
   asked and nothing is spent.
2. Optionally, AI reviewers give findings, shown side by side with what each one cost. Their findings
   count as useful or as false alarms only when a person labels them.
3. A person with the project's decide permission chooses Approve, Revise or Stop, with a written
   reason. Apps and bots are refused. Each decision writes a receipt, linked by sha-256 hash to the
   one before.
4. A Jira workflow validator, "Crosscheck approved", refuses Done unless the latest round is approved
   and its evidence has not changed.

## Architecture

- A Forge app (runtime `nodejs22.x`) on Jira Cloud. The app keeps its rounds, decisions, receipts and
  review setups in Forge storage on the customer's site.
- Two outside hosts only: `api.github.com`, to request the required-script run in this repository and
  read its result line, and `api.anthropic.com`, only when a review setup lists AI reviewers. Before
  any AI call, the app checks spend caps of 100 cents a run, 100 cents a day per installation and
  6000 cents in total.
- This repository is the sandbox of the required check. Its workflow runs on dispatch only, with
  read-only permissions, and runs the check in a container with no network.

## Forge integration

Modules: `jira:issuePanel` (the review panel), `jira:projectPage` (set-up), `jira:workflowValidator`
("Crosscheck approved" on transitions into Done), `jira:dashboardGadget`, `rovo:agent` and `rovo:mcp`
(read-only status tools), plus a "Connected work" card that reads the Teamwork Graph as the viewing
user. Storage uses conditional transactions and create-if-absent writes.

## Testing

Judges follow the testing instructions on the Devpost submission (the judge guide). They are not
repeated here. You need Administer Projects on a company-managed Jira project. On the Jira Free
plan nobody can be given it (Jira refuses role and permission-scheme changes), so use a Standard or
Premium site, or a site where your account already holds Administer Projects. In short: install the
app on a site where you are an organization admin, open "AI Crosscheck" in a disposable
company-managed project, choose "Scripts only", add "Crosscheck
approved" to the transitions into Done, then use `DEMO-7` (the check fails, Done is refused) and
`DEMO-1` (the check passes, a person approves, Done is allowed). This repository's own tests: see
"Running locally" below.

## Verified capabilities and their evidence

- Required check before any AI call: built and tested. `DEMO-7` is seeded to fail and `DEMO-1` to
  pass (`fixtures/registry.json`); a failed check asks no AI reviewer.
- Two AI reviewers on `DEMO-3`: measured on our development site on 20 December 2026 (commit
  `35dea313`, verified run 49850911749). Both returned Revise, 0.01 USD each. No person has labelled
  those findings yet.
- Done enforcement: measured on staging on 21 December 2026, on build `0b68d22e`, in a
  company-managed project on the simplified workflow. Jira refused Done with no round, with an open
  round, after Stop or Revise, after a review setup change and after a newer round. It allowed Done
  after a current Approve. The decisions in that test were scripted demo input, not a person's own
  judgment.
- Receipt chain: "Verify the chain" checks every stored receipt against its hash and its link to the
  one before.

## Known limitations

- Install as an organization admin. The app reads Teamwork Graph, which Atlassian lets only
  organization admins install.
- Not live: the Rovo agent, the MCP tools and the Teamwork Graph card are built and tested offline.
  No live Rovo question, MCP client session or Teamwork Graph read has been shown.
- Done enforcement was measured on staging only, not on the production install.
- Administer Projects is required. Crosscheck needs it on a company-managed project to set up and
  to record decisions; without it the panel shows only "Set up this project". On the Jira Free plan
  nobody can be given it: on our own Jira Software Free site (22 December) Jira refused a role
  change ("You can't update role actors for this project as it's on the Jira Software Free plan",
  http 400) and a permission-scheme change ("Changing permission schemes is not allowed on the Jira
  free plan.", http 403). Use a Standard or Premium site, or a site where your account already
  holds Administer Projects. A Jira developer site has not been tested.
- Production AI runtime: measured on the production install on 22 December, on our own Jira
  Standard site where our account holds Administer Projects: the set-up card offered both choices,
  "Quick demo" and "Scripts only". Quick demo (the required script plus two AI reviewers) is offered
  only when the AI runtime is ready, so the runtime was ready. We set up a project with Quick demo
  and read back, through the Jira API, the "Crosscheck approved" validator on its transition into
  Done. We have not run an AI review, a decision or a Done move on the production install: the AI
  review result we show is the development test of 20 December above, and Jira refusing Done was
  measured on staging on 21 December.
- The validator works on company-managed projects only. Team-managed projects offer no workflow
  validator.
- Each installation makes at most 8 new verify runs. After that, the panel shows the previously
  verified result of the same commit, labelled as such.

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
