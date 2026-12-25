# Agent access (MCP)

Status: superseded 2026-12-24, not to be built. Replaced by a Noetic skill used with GitHub's own MCP server
(`skills/noetic`); a new design follows once that has been tried on a phone.

## Why

People already work with AI agents such as Claude Code. An agent should be able to find, read, write
and reorganize someone's Noetic notes when they want that, without weakening what Noetic promises:
notes stay private unless the user decides otherwise, and nothing is lost.

## Goals

- Anyone who installs the desktop app can connect an agent, with nothing else to install.
- It is off until the user turns it on, after reading a privacy notice.
- Nothing an agent changed is uploaded until the user has reviewed it.
- The user can tell an agent to sync, and to switch workspace.
- Every agent change can be undone.

## Non-goals

- Android. Agents connect to the desktop app on the same computer.
- Working while Noetic is closed, or over the network.
- Editing canvas cards, pins and custom order. Possible later; canvases can be listed, read and moved.
- Creating or deleting workspaces, or resolving sync conflicts.
- Reading a workspace without opening it.

## What would make it a failure

- An agent change reaches the cloud unreviewed.
- An agent overwrites something the user typed, or writes into the wrong workspace.
- Someone's notes reach an AI provider without them having agreed to it.

## Decided by the user

- Optional, with a privacy notice before it is enabled.
- For everyone who installs Noetic.
- Agents don't sync without human review, but there is a sync tool for when the user asks for it.
- A tool switches workspace, to use information across workspaces.

Everything else below is a proposal.

## Approaches

1. **Inside the running app (chosen).** The agent starts a small connector that ships with Noetic; the
   open app does the work. Reuses the app's search, links, renaming and sync queue, and knows what is
   being typed. Noetic has to be open.
2. **A separate program shipped with Noetic.** Works while the app is closed, but search, links and
   renaming are rewritten in Rust, and the app and the program need protection from each other.
3. **A TypeScript server run with Node.** The least work, but every user would have to install Node.

## Turning it on

Account & Settings gets an **Agent access** section, on desktop only, off by default. Turning it on
shows this first, and nothing can connect until it is accepted:

    Let AI agents use your notes?

    Agents you connect can read and change notes in the workspaces you choose.
    - What an agent reads is sent to the company that runs it. Noetic can't control what
      they do with it.
    - Text in a note could mislead an agent, so check what it changed.
    - Changes stay on this device until you review them.

    Workspaces agents can use:   [x] Personal (open now)   [ ] Work
    [ ] Also let agents read and file my rough notes

                                   [Cancel]  [Turn on agent access]

- Only the open workspace starts ticked. Rough notes start unticked: the app says they never leave the
  device. Both can be changed later in the same section. A workspace added later starts unticked.
- Once on, the section shows how to connect (a command to copy for Claude Code, and the JSON other
  agents take), which agents are connected, and the switch to turn it off. Noetic doesn't edit other
  apps' settings files.
- Turning it off, or signing out, disconnects every agent at once. Changes waiting for review stay.
- It needs a workspace, and so a GitHub sign-in: review and undo are built on the workspace's record
  of saved notes.

## Tools

Find and read:

- `get_status`: open workspace, notes waiting for upload or review, conflicts
- `list_notes`: notes, canvases and folders
- `read_notes`: one or more notes, each with a version stamp
- `search_notes`: the app's own ranked search, with the best passage of each result
- `get_links`: links out, backlinks, parents and children of a note
- `find_problems`: broken links, notes nothing links to, empty notes, duplicate titles

Change:

- `create_note`, `edit_note` (replaces an exact passage), `append_to_note`
- `move_note`: moves or renames a note or folder, and updates the links to it
- `create_folder`, `delete_note`
- `organize_notes`: several of these as one change, or, with `preview`, a list of what would happen

Rough notes, only when allowed:

- `list_rough_notes`, `file_rough_note`

Workspaces, review and sync:

- `list_workspaces`: the ones agents may use, and which is open
- `switch_workspace`: opens another allowed workspace
- `list_agent_changes`, `undo_agent_change`
- `sync_notes`

There is no tool that approves a change. Approval happens only in the app.

## Rules for changes

- Every changing call names its workspace. If another one is open by then, it is refused.
- Changing an existing note needs the version stamp from reading it. Pending typing is saved first; if
  the note is then different, the call is refused and the agent has to read it again.
- A note in conflict, or with an update waiting, can't be changed by an agent.
- A taken name is refused, never overwritten.
- A folder holding anything but notes and canvases can't be moved or deleted by an agent.
- Agents reach only what the notes list shows: no hidden folders, no `.git`, nothing outside.
- `organize_notes` happens completely or not at all.

## Review

- An agent change is written to disk at once, so it shows in the app, and is marked **Waiting for
  review**. It stays out of every commit and upload. The user's own edits keep syncing.
- Before an agent first changes a note, the user's own unsaved edits are committed. Review then shows
  exactly what differs from the user's version.
- The top bar shows "3 to review". It opens a list of changes with the agent's name, the time, and
  before and after for each note, with **Approve** and **Undo** on each and **Approve all**.
- Changes that touch the same note are grouped, and approved or undone together. Moving a note is one
  change together with the links it updated.
- If the user edits a waiting note, their edits wait with it and are shown in the review.
- Undo takes out what the agent did and keeps what the user typed since. If both are in the same lines,
  nothing is undone and the app says why.
- An update from another device to a waiting note is combined on approval by the usual rules (SPEC 4.3).
- Approved changes go up with the next normal sync.
- Filing a rough note is reviewed like any change. Undoing it, there or in the inbox, returns the rough
  note to pending.

## Syncing

`sync_notes` does what **Sync now** does. If changes are waiting for review, it syncs nothing: the app
opens the review with an **Approve and sync** button, and the agent is told the user has to finish it
there. The app can't check an agent's claim that the user said yes.

## Switching workspace

- `switch_workspace` works as switching in the app does: pending typing is saved, the user's own edits
  are committed and uploaded, and the other workspace opens and is brought up to date. Waiting changes
  are put aside, not uploaded, and are back when the workspace is opened again.
- The user's screen changes too, so the app says "Claude Code switched to Work". It isn't asked about
  each time: ticking the workspace in settings was the permission.
- To use information across workspaces an agent reads in one, switches, and writes in the other. Images
  don't come along.
- It is refused while a sync, the review or the conflict chooser is open.

## How it fits together

    agent  <-- stdin/stdout -->  Noetic --mcp  <-- this computer only -->  open Noetic app

- The connector is the app's own program started with `--mcp`, so nothing extra is shipped. It opens no
  window. If Noetic is closed or agent access is off, every tool answers with how to fix that.
- The app listens on 127.0.0.1 on a random port, only while access is on. The port and a secret, new at
  every start, are in a file in the app's data folder that only this user can read.
- The Rust side checks the setting, the secret and the workspace, then hands the call to the page, which
  has the search, links and pending typing. The setting is kept on the Rust side.
- Writing goes through one new backend command that, inside the sync queue, commits the user's edits,
  records the change with its before and after, and only then writes the files. Written in any other
  order, a sync in between could upload an unreviewed change.

## Constraints

- Builds on the held notes in `git_engine/held.rs`, which already keep a note out of commits, status
  counts and workspace switches. The review record is a separate file: an older build that can't read a
  new kind of held note would drop the whole record and upload everything in it.
- Settings, the review list and its records are per device and never sync.
- Not available in the browser dev server.
- The interface says "workspace" and "sync", never "repository" or "commit". Users see "agent access";
  "MCP" appears only in the connection instructions.

## To check first

- Whether the page still answers promptly while the window is minimized or covered, on macOS, Windows and
  Linux. If not, the calls need the webview kept awake.
- Whether `--mcp` can use stdin and stdout from the Windows release build, which has no console.

## Tests

- Rust: an unreviewed change is never in a commit, across sync, workspace switch, restart and a crash
  between recording and writing; approve, undo, grouping, and updates arriving meanwhile.
- TypeScript: each tool, its refusals, and `find_problems`.
- End to end: a real MCP client against the desktop app, with access off, on, and turned off midway.

## Left to the builder

MCP library or hand-written protocol, the message format between connector and app, exact tool
parameters and wording, and styling within the existing look.
