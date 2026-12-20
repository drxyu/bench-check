# Bench Check Documentation

This folder documents Bench Check, a hands-free reagent check for a school chemistry practical on Rokid Glasses.
For an introduction, the requirements and the list of commands, see the [repository README](../README.md).

## Contents

| Document | Subject |
| --- | --- |
| [Architecture](architecture.md) | How the shared core, the glasses application, the local server and the laptop page fit together, and how data moves between them. |
| [Scenario and rules](scenario-and-rules.md) | The fictitious practical and its containers, the checking rules and their outcomes, the voice commands and the spoken lines. |
| [Glasses application](glasses-app.md) | The AIUI application: its page, its device capabilities (camera, AI label check, voice, speaker, link) and its settings. |
| [Laptop page and tools](stage.md) | The laptop page, the local server and its link endpoints, the phone run record, the bench tool and the asset generators. |
| [Build and deploy](build-and-deploy.md) | Building the glasses application, uploading it to AIUI Studio, installing it on the glasses and confirming the build. |
| [Demo runbook](demo-runbook.md) | Preparing and running the live demonstration, step by step, with recovery actions. |
| [Testing](testing.md) | The unit tests, the static check, and what to run before building. |
| [Troubleshooting](troubleshooting.md) | Known problems, their causes and their remedies. |

## Suggested reading order

1. Read [Architecture](architecture.md) and [Scenario and rules](scenario-and-rules.md) to understand the design.
2. Read [Build and deploy](build-and-deploy.md) before installing the application on the glasses.
3. Read [Demo runbook](demo-runbook.md) and [Troubleshooting](troubleshooting.md) before a live demonstration.
