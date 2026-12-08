# CI Pulse

Your GitHub CI at a glance on the CORSAIR XENEON EDGE.

![CI Pulse at size S (840×344)](docs/preview-s.png)

The widget is laid out like a stage race:

- **Top:** a strip per repository with the checks of its default branch, so an image built after a merge shows up there.
- **Below:** every open pull request is a rider. Its bib carries the PR number, and its CI checks are the stages: green passed, red failed. A red flag marks the stage that is running.
- **NEW** marks a pull request that appeared since you last looked, until you tap it.
- **YOUR REVIEW** marks the pull requests waiting for you. Reviews requested in other repositories are counted at the bottom.
- Rows are sorted by what needs you first: failed, your review, waiting, running, passed.
- Tap a row to open the pull request, or its checks when something failed or is running.

Stage names come from your own workflows. CI Pulse works with any pipeline, from `lint / test / build` to a 20-job matrix. Pipelines with more than four checks show as a bar of segments.

## Install

- **iCUE Edge Companion:** find CI Pulse under Community → GitHub.
- **By hand:** download `ci-pulse.icuewidget` from the [latest release](../../releases/latest) and open it with iCUE.

## Settings

| Setting | |
|---|---|
| Repositories | Up to four `owner/repo`, separated by commas. |
| GitHub user | Your login, for the YOUR REVIEW mark and the review count. Optional. |
| GitHub token | Optional. Public repositories need none and update every 5 minutes. A fine-grained token with read-only **Checks**, **Contents** and **Pull requests** access allows private repositories and updates every minute. |
| Colors | Text, accent and background colors, and background transparency. |

CI Pulse fits every XENEON EDGE size, from 840×344 to 2536×696.

![CI Pulse at size M (840×696)](docs/preview-m.png)

## Build

Requires the iCUE WidgetBuilder CLI.

```powershell
./build.ps1
```

This writes `dist/ci-pulse.icuewidget`. To preview the widget with sample data, serve the repository and open `widget/index.html?demo`.

## Credits

CI Pulse is derived from CI Radar in [icue-edge-widgets](https://github.com/inerthel-agi/icue-edge-widgets) by inerthel-agi, under the Apache License 2.0. See [NOTICE](NOTICE) for what changed.

The typeface is [Barlow Condensed](https://fonts.google.com/specimen/Barlow+Condensed), under the SIL Open Font License 1.1.

## License

[Apache License 2.0](LICENSE)
