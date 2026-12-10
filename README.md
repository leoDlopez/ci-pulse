# CI Pulse

Pull requests and Docker builds on your CORSAIR XENEON EDGE: what needs you, what you can merge, and which image is ready to deploy.

![CI Pulse filling a XENEON EDGE, over a wallpaper](docs/hero.png)

CI Pulse answers three questions:

- **What needs me?** Failed checks, reviews requested of you, workflows waiting for approval, and blocked merges.
- **What can I merge?** Pull requests that GitHub itself would let you merge: required checks, approvals, conflicts and branch rules all count, not only green checks.
- **What can I deploy?** Builds that run after a merge, such as a Docker image, once the job that publishes the image has succeeded.

It only reads. CI Pulse never merges, approves, re-runs or deploys anything: tapping an item opens it on GitHub.

<p align="center"><img src="docs/preview-s.png" width="640" alt="CI Pulse at size S (840×344), Apple Style"></p>

The background is translucent, so your EDGE wallpaper stays visible behind the cards. Transparency, colors and Style are settings.

## Install

1. Download `ci-pulse.icuewidget` from the [latest release](../../releases/latest) and open it with iCUE. (With the iCUE Edge Companion, CI Pulse is also under Community → GitHub.)
2. Add CI Pulse to a XENEON EDGE dashboard and fill in its settings (see [Settings](#settings)).
3. The first time CI Pulse reaches GitHub, iCUE asks whether it may connect to `api.github.com`. **Allow it.** Until you do, iCUE blocks every request and the widget shows *No connection to GitHub*. The prompt is a short-lived notification: if you missed it, remove the widget from the dashboard and add it again.

## How it reads

- **Counts on top:** *need you*, *can merge*, *can deploy*, and *elsewhere* (reviews requested of you in repositories you do not follow). Tap a count to show only those items; tap it again to show everything. When there are more pull requests than fit, a page count such as **1/2 ›** appears; tap it to page.
- **Pull request tiles:** an icon for the state, the title, the reason in one line (`build failed`, `Merge conflicts`, `Your review is requested`, `No CI`), the repository and number, and the checks as a count such as 2/3. **New** marks a pull request that appeared since you last looked, until you tap it.
- **Order:** failed, your review, ready to merge, new, running, waiting for approval, blocked, no CI, draft.
- **Build cards:** one card per Deploy watch, showing the latest run of that workflow on that branch: building (with the job and step that run), failed, or image ready, plus the commit.

CI Pulse tells apart a repository with no CI, a pull request whose checks have not started yet, and one whose checks could not be read (**Unread**).

## Settings

| Setting | What to write |
|---|---|
| Repositories | Up to eight `owner/repo`, separated by commas. Every open pull request of each one gets a tile. |
| Deploy watch (optional) | `owner/repo@branch: workflow > job`, separated by commas. See [Deploy watch](#deploy-watch). |
| GitHub tokens | `owner=token`, one per organization or account, separated by commas. See [Tokens](#tokens). |
| GitHub user | Your GitHub login, without `@`. Used for *Your review is requested* and the *elsewhere* count. Optional. |
| Style | One of the shared Style presets: Apple by default; also Instrument, OpenAI, Google, Anthropic, Terminal, Corsair, Brutalist, Synthwave and more. |
| Colors and transparency | Text, accent and background colors, and background transparency. |

A complete example, for a user `ana-r` who follows two repositories of the `northwind` organization and one of her own:

```text
Repositories    northwind/api-gateway, northwind/web-app, ana-r/notes
Deploy watch    northwind/api-gateway@main: CI > Docker image
GitHub tokens   northwind=github_pat_11AAAA…, ana-r=github_pat_11BBBB…
GitHub user     ana-r
```

Mistakes in the settings (a malformed repository, an unknown workflow or job, a refused token) show up in the widget as an item that says what to fix.

### Repositories

- Pull requests show their checks, their review state and GitHub's merge state. A pull request is called **ready to merge** only when GitHub says it can be merged.
- A repository without CI works too: its pull requests show **No CI** and are judged on reviews, conflicts and branch rules alone.
- Only the repositories listed here get tiles. A pull request elsewhere that asks for your review is only counted, under *elsewhere*, and only if one of your tokens can read that repository.

### Deploy watch

A Deploy watch follows one workflow on one branch, usually the one that builds and publishes a Docker image after a merge. It is optional, and only for the repositories that publish something.

```text
owner/repo@branch: workflow > job
```

- **owner/repo:** the repository.
- **branch:** the branch whose pushes run the workflow, such as `main`.
- **workflow:** the workflow's `name:` as GitHub shows it in the Actions tab, or its file name, such as `docker.yml`. Not case-sensitive.
- **job:** the name of the job that publishes the image, as GitHub shows it in the run: the job's `name:`, or its id when it has none. For a matrix job, the full name, such as `publish (linux/amd64)`.

For this workflow in `northwind/api-gateway`:

```yaml
# .github/workflows/ci.yml
name: CI
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    steps: [...]
  docker:
    name: Docker image
    needs: build
    runs-on: ubuntu-latest
    steps: [...]   # builds and pushes the image
```

the watch is:

```text
northwind/api-gateway@main: CI > Docker image
```

Separate several watches with commas:

```text
northwind/api-gateway@main: CI > Docker image, northwind/web-app@release: Publish > push
```

What the card shows for the latest run:

| Card | When |
|---|---|
| **Building image** | The run is in progress. It shows the job and step that run, and the jobs done so far. |
| **Image ready** | The run succeeded and the named job succeeded. Counts under *can deploy*. |
| **Publishing failed** / **build failed** | The named job failed, or another job did. |
| **Waiting for approval** / **Waiting to start** | The run waits for an environment approval or a runner. |
| **Workflow passed** | The run succeeded but no job was named, so CI Pulse cannot know that an image was published. Name the job to get *Image ready*. |
| **Docker image was skipped: no image** | The run succeeded but the publishing job did not run, for example because of an `if:` condition. |
| An error | The workflow, the job or the repository does not exist, or the token cannot read Actions. The card says which. |

A successful workflow alone never counts as ready to deploy: only the job you name does.

### Tokens

CI Pulse uses one GitHub token per owner (an organization or a user account), written as `owner=token`:

```text
northwind=github_pat_11AAAA…, ana-r=github_pat_11BBBB…
```

- The owner is the part before the `/` in `owner/repo`, the same for Repositories and Deploy watch.
- A fine-grained token belongs to a single owner, so each organization you follow needs its own token.
- A token written without `owner=` serves every owner that has none of its own.
- Public repositories work without a token, but update every 5 minutes instead of every minute, and never show *ready to merge*: GitHub only gives the merge state to an authenticated request.

#### Creating the token

Use a **fine-grained personal access token** with read-only permissions:

1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Resource owner:** the organization (or your account) that owns the repositories.
3. **Expiration:** any. When it expires, CI Pulse says that GitHub refused the token.
4. **Repository access:** *Only select repositories* and pick every repository you put in Repositories and Deploy watch for that owner, or *All repositories*. To have reviews in other repositories counted under *elsewhere*, the token must be able to read them too.
5. **Repository permissions**, all **Read-only**:

   | Permission | Why |
   |---|---|
   | Pull requests | Open pull requests, reviews and merge state. |
   | Actions | The checks of each pull request, and Deploy watch. |
   | Commit statuses | Checks reported as commit statuses by services outside GitHub Actions. |
   | Contents | Optional. Lets CI Pulse tell a repository without CI from one whose checks have not started. |
   | Metadata | Required by GitHub; it is added on its own. |

   No account or organization permissions are needed. Leave everything else as *No access*.
6. **Generate token**, copy it, and paste it in the GitHub tokens setting as `owner=token`.

If the organization requires approval for fine-grained tokens, the token works only after an owner of the organization approves it. Until then, CI Pulse says that GitHub denied access.

GitHub does not offer the Checks permission to fine-grained tokens, so CI Pulse reads the checks that GitHub Actions runs from the jobs of each pull request's workflow runs, with the Actions permission. Checks posted by other apps cannot be read with a fine-grained token, and their pull requests show **Unread**.

The tokens are kept in the widget's iCUE settings, on your PC, and are only sent to `api.github.com`.

## Troubleshooting

| The widget shows | What to do |
|---|---|
| *No connection to GitHub* | Allow CI Pulse to use `api.github.com` when iCUE asks (see [Install](#install)). Otherwise, check the network. |
| *GitHub refused the token for owner* | The token expired or was revoked. Create a new one. |
| *GitHub denied access to owner/repo* | The organization blocks fine-grained tokens, or has not approved yours yet. |
| *owner/repo not found* | Check the name, and that the owner's token has that repository selected. |
| *The token cannot read all of repo* | Add the missing permission from the table above; GitHub's message says which data was refused. |
| **Unread** on a pull request | Its checks come from an app other than GitHub Actions, or the token lacks Actions access. |
| *No workflow named …* / *No job … in this run* | Check the Deploy watch names against the Actions tab of the repository. |
| *GitHub rate limit reached* | Without a token, GitHub allows 60 requests an hour. Add a token. |

## Sizes and Styles

CI Pulse fits every XENEON EDGE size, from 840×344 to 2536×696. The larger sizes add each pull request's check names and each build's jobs; on a tall slot the builds move to the top.

<p align="center"><img src="docs/preview-m.png" width="560" alt="CI Pulse at size M (840×696), Terminal Style"></p>

It follows the shared Style presets of the XENEON EDGE widgets, so it can match the rest of your dashboard:

| Google | Synthwave | Corsair |
|---|---|---|
| ![Google Style](docs/style-google.png) | ![Synthwave Style](docs/style-synthwave.png) | ![Corsair Style](docs/style-corsair.png) |

The pull requests and repositories in these pictures are made up.

## Build

Requires the iCUE WidgetBuilder CLI.

```powershell
./build.ps1
```

This writes `dist/ci-pulse.icuewidget`.

To preview the widget with sample data, serve the repository and open `widget/index.html?demo`. Add `&style=terminal&t=70` to try a Style and a transparency.

Run the tests with `node --test tests/core.test.js`.

## Credits

CI Pulse is derived from CI Radar in [icue-edge-widgets](https://github.com/inerthel-agi/icue-edge-widgets) by inerthel-agi, under the Apache License 2.0. See [NOTICE](NOTICE) for what changed.

## License

[Apache License 2.0](LICENSE)
