---
owner: platform-team
updated: 2026-11-18
tags: runbook, deploy
---

# Deploying a service

Every service ships through the same pipeline, defined in `deploy.yml`. If a release goes bad, follow [Rolling back](./Rolling-back.md) instead.

[[_TOC_]]

## Before you start

- [x] Build is green on `main`
- [ ] Release notes drafted

## Run the release

```bash
git tag v2.4.0
git push origin v2.4.0
```

## How a release flows

::: mermaid
graph LR
  Tag --> Staging --> Verify --> Production
:::

## Verify

![Release calendar](/.attachments/release-calendar.png "Releases this month, with the change freeze shaded.")

Consumers drain on the [Message bus](/Architecture/Message-bus).

## If something goes wrong

Follow [Rolling back](Rolling-back) and read the [on-call handbook](On%2Dcall-handbook.md).
