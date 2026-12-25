# Using notes with an AI app

Status: approved 2026-12-25. Replaces `2026-12-24-agent-access-design.md`.

## Why

People want an AI app to find, restructure and create notes for them, from a computer or a phone, with
Noetic closed. An AI that corrects what someone wrote is a failure: it may only restructure their notes,
and create new ones when asked.

## What it is

- **A skill** (`skills/noetic`) in the open `SKILL.md` format, for any AI app that can reach GitHub, take
  skills and run code. It works on the user's `noetic-notes` repository through GitHub's own tools. A script
  refuses a restructured note whose words differ from the original. Changes go to a draft first.
- **A guide in Noetic** for adding it, written for people with no technical knowledge. Optional, and it
  starts with a privacy notice. General steps name no provider; "Show me where" gives the exact clicks for
  AI apps someone has tested. Claude is the first.
- **Drafts are hidden** from the workspace list: branches ending in `-agent-draft`, or that and a number.
  Those names can't be used for a workspace. One that is already open stays listed.

## Approaches

1. **GitHub's MCP server and a skill (chosen).** Nothing to host, and works with Noetic closed. The rules
   are instructions: an AI can break them.
2. **An MCP server inside the app.** Enforces the rules, but the app has to be open, and phones can't be
   reached.
3. **A hosted Noetic MCP server.** Enforces the rules everywhere, but someone has to run it and it handles
   everyone's notes.

## Non-goals

- Checking incoming changes in Noetic. The only protection is the AI app following the skill.
- Any connection between Noetic and an AI app. Noetic sends nothing to one.
- Exact steps for AI apps nobody has tested.

## Release

The skill is attached to each GitHub release as `noetic-skill.zip`; the guide downloads it from the latest.
