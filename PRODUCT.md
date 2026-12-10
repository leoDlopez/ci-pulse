# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers with a CORSAIR XENEON EDGE (a 2560 × 720 touch strip under the main monitor) running iCUE on Windows. They glance at the widget from the corner of the eye while they work on the main screen, and tap it now and then.

The owner's own case, confirmed with them and used as the reference user:

- **Several owners at once.** They work at the same time on repositories in different organizations and in their personal account. They want every relevant pull request and post-merge workflow in one widget.
- **Every open pull request counts.** Not only those that request their review: pull requests from coding agents, Dependabot and other developers matter too.
- **Pipelines differ per repository.** One runs three PR checks (a build, a Docker image build, a Conventional Commit title check). Others run two. Some have no CI at all.
- **A merge to the default branch can start more work.** For example, a workflow that builds and publishes a Docker image. The person cannot deploy until that image is published.

## Product Purpose

CI Pulse tells the person when they can take the next step in their development flow, without opening GitHub. One glance answers three questions:

1. Which pull request needs my attention?
2. Which pull request can I merge now?
3. Which build is ready to deploy?

Success means the person stops refreshing GitHub tabs. They merge when CI Pulse says a pull request is ready to merge, and deploy when it says the image is ready.

## Positioning

Not a generic GitHub Actions monitor. CI Pulse reads the whole path from pull request to deployable image:

- the progress of each pull request's checks;
- GitHub's own merge state (required checks, reviews, conflicts, branch protection, draft);
- the post-merge workflow that actually publishes the image.

It reports readiness to act, not just whether jobs ran.

## Operating Context

- **Slots on the XENEON EDGE:** 840 × 344 (S), 696 × 416, 840 × 696 (M), 696 × 840, 1688 × 696 (L), 696 × 1688, 2536 × 696 (XL), 696 × 2536. The iCUE editor shows a widget scaled down.
- **The owner uses S.** At S the widget shows the most relevant events and summarized states. At M it shows a compact list of pull requests and workflows. At L and XL it adds the detail of checks and jobs.
- **Viewing conditions:** seen at arm's length, often at an angle, over the user's wallpaper with background transparency, next to RGB lighting.
- **Settings:** they live in iCUE's property panel, which offers text fields, colour pickers, a transparency slider, comboboxes and tab buttons. There is no in-widget settings screen.
- **Touch:** tapping a pull request or workflow opens its GitHub page through the iCUE Linkprovider plugin. The widget never merges or deploys.

## Capabilities and Constraints

### Pull request states

Each pull request shows the progress of its checks (0/3, 1/3, 2/3, 3/3), which check is running, and a failure the moment one happens.

- **The number of checks is dynamic.** It comes from each repository's own runs.
- **"All checks passed" is distinct from "ready to merge".** Ready to merge accounts for:
  - required checks;
  - pending approvals;
  - merge conflicts;
  - branch protection rules;
  - draft status;
  - GitHub's merge state, whenever GitHub provides it.
- **Pull requests in repositories without CI still appear.** They show as "No CI", with their merge readiness, never as pending or failed.
- **Three conditions that must not look alike:**
  - the repository has no CI;
  - checks have not started yet;
  - the API failed.

### Post-merge workflows

Configurable per repository: which branches and which workflows to watch after a merge, even after the pull request is closed. States:

- pending;
- building, with the progress of its jobs and relevant steps;
- build or publish failed;
- completed;
- image ready to deploy.

When available, CI Pulse shows the commit, version or tag of the image. An image counts as ready only when the job or step that publishes it succeeded, not because some workflow finished.

### States, in priority order

| State | Note |
|---|---|
| CI failed | |
| Review requested | |
| Ready to merge | |
| Image ready / Ready to deploy | |
| New PR | Until the person opens it |
| CI running | With progress |
| Waiting for approval | A check or deployment awaiting approval |
| Merge blocked | |
| No CI | |
| Draft | |

What needs attention comes first, and recent state changes stand out.

### Platform and API constraints

- **Access:** one fine-grained, read-only token per organization or owner, with minimal permissions. Public repositories work without one.
- **Rate limits:** the GitHub API allows 60 requests an hour without a token and 5000 with one, per token.
- **Settings (decided by the owner):**
  - **Repositories:** up to eight `owner/repo`, separated by commas.
  - **Deploy watch:** optional, per repository: `owner/repo@branch: workflow > job`, where the job is the one that publishes the image. Without that job a watch never says Ready to deploy: a successful workflow does not prove an image was published.
  - **Tokens:** `owner=token`, one per organization or account.
  - Every invalid repository, workflow, job or token shows a clear error in the widget, and a token is never echoed back.
  - Default Style: Apple.
- **Shared style system:** CI Pulse uses the Style system of icue-edge-widgets (`shared/widget-styles.css`, the `widgetStyle` setting, the `--x-*` tokens). It must keep the iCUE text, accent and background colours and the background transparency working, like the other widgets in that ecosystem.
- **Page constraints:** plain HTML, CSS and JavaScript with a strict Content Security Policy (no inline script or style; `connect-src` limited to the GitHub API).
- **Touch and text floors:** labels of at least 18 px; touch targets of 60 px or more; nothing depends on hover.

## Brand Commitments

- **Name:** CI Pulse.
- **Identity:** ID `com.leodlopez.cipulse`, author `leoDlopez`. Distributed through GitHub releases and the iCUE Edge Companion community list.
- **Licensing:** derived from CI Radar (icue-edge-widgets, Apache 2.0); the NOTICE file must keep that attribution.
- **Copy:** English.

## Evidence on Hand

- Demo data only (`?demo`).
- The owner's real repositories, including those of their employer, must never appear in the public repository, screenshots or demo data. Demo data uses invented repositories.

## Product Principles

- Readiness to act, not only status: say "can merge" or "can deploy" only when GitHub guarantees it.
- Honest states: no CI, not started yet and could not read are three different things, and none of them is shown as green.
- Attention first: what needs the person, and what just changed, leads. Everything else stays quiet.
- One glance answers the three questions. Detail is there for a second look on larger slots, never in the way of the first.
- Touch-native on a secondary screen: large targets, no hover, a tap goes straight to the right GitHub page.
