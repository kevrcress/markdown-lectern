---
owner: platform-team
updated: 2026-11-18
tags: [runbook, deploy]
---

# Rendering sample

Every element the viewer supports, in one page. This paragraph has **bold**, *italic*, `inline code`, a [link to another page](./other-page.md), an [external link](https://example.com/docs) and a footnote.[^1]

[[_TOC_]]

> [!NOTE]
> Deploys are blocked during a change freeze. Check the release calendar before you tag.

> [!TIP]
> Use `--dry-run` first.

> [!IMPORTANT]
> Production needs sign-off.

> [!WARNING]
> Never promote to production straight from a tag.

> [!CAUTION]
> Rolling back drops in-flight messages.

## Lists

1. Tag the release commit.
2. Push the tag.
   - Wait for the pipeline.
   - Watch the dashboard.
3. Promote to staging.

- Unordered item
  - Nested item
    - Deeper item

### Task list

- [x] Build is green on `main`
- [x] Database migration reviewed
- [ ] Release notes drafted

## Code

```bash
# tag and push
git tag v2.4.0
git push origin v2.4.0
./scripts/deploy.sh --env staging --soak 5m
```

```yaml
service: orders-api
stages:
  - name: staging
    soak: 5m # never shorten without sign-off
```

```
plain text block with no language
```

#### Environment flags

| Flag | Default | Staging | Production | Type | Owner | Notes |
|---|---|---|---|---|---|---|
| `--env` | staging | staging | production | string | platform | Target environment for the run |
| `--soak` | 5m | 5m | 30m | duration | platform | Time to hold before promoting further |

## Diagrams

```mermaid
graph LR
  Tag --> Staging --> Verify --> Production
```

::: mermaid
graph TD
  A[Staging checks] -->|pass| B[Promote]
  A -->|fail| C[Roll back]
:::

## Quotes and images

> If you are unsure, stop and ask in the release channel. A late release is cheaper than a bad one.

![Release calendar with the change freeze shaded](./images/release-calendar.png "Releases this month, with the change freeze shaded.")

---

Back to the [top](#rendering-sample).

[^1]: Hotfixes use the same pipeline with a shorter staging soak.
