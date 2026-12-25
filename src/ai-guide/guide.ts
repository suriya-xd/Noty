/**
 * What the guide to using notes with an AI app says. The steps fit any app that can reach GitHub, take
 * skills and run code, and name none. Exact clicks are given only for apps someone has tried.
 */

export interface GuideStep {
  id: "connect" | "share" | "teach" | "try";
  title: string;
  text: string[];
  /** Something to copy, and what it is. */
  copy?: { label: string; value: string };
  /** The main button. */
  open?: { label: string; url: string };
  /** What to do when it doesn't work. */
  trouble?: { question: string; answer: string };
}

export const SKILL_URL = "https://github.com/suriya-xd/Noty/releases/latest/download/noetic-skill.zip";

export const GUIDE_STEPS: GuideStep[] = [
  {
    id: "connect",
    title: "Connect your AI app to GitHub",
    text: [
      "GitHub is where Noetic keeps the backup of your notes.",
      "In your AI app, open its settings and look for Connectors, Apps or Plugins. Add GitHub, and sign in with the account you use for Noetic.",
      "If it asks for an address, paste this one:",
    ],
    copy: { label: "Address", value: "https://api.githubcopilot.com/mcp/" },
  },
  {
    id: "share",
    title: "Share only your notes",
    text: [
      "GitHub asks what your AI app may see. Choose “Only select repositories”, then pick “noetic-notes”. That is your notes.",
      "If GitHub didn't ask, open the list of apps on GitHub. Press Configure next to your AI app and choose the same there.",
    ],
    open: { label: "Open the list on GitHub", url: "https://github.com/settings/installations" },
    trouble: {
      question: "My AI app isn't in the list",
      answer:
        "It is signed in, but can't see your notes yet. Look in your AI app's help for how to install its GitHub app, or remove GitHub from the AI app and add it again.",
    },
  },
  {
    id: "teach",
    title: "Teach it how Noetic works",
    text: [
      "Download this small file. It tells your AI app to keep your words exactly as you wrote them, and to ask before it changes your notes.",
      "You don't need to open it. In your AI app, look for Skills, choose Upload, and pick the file “noetic-skill” from your downloads.",
    ],
    open: { label: "Download the file", url: SKILL_URL },
    trouble: {
      question: "It won't take the file",
      answer:
        "Some computers unpack the file by themselves and leave a folder. Download it again in another browser, and upload the file ending in .zip. If your AI app has no Skills, it can't be used with Noetic yet.",
    },
  },
  {
    id: "try",
    title: "Try it",
    text: ["Start a new chat in your AI app and send this:"],
    copy: { label: "Message", value: "Use Noetic to list my notes" },
    trouble: {
      question: "It can't find my notes",
      answer: "Go back to step 2 and check that “noetic-notes” is picked. Then remove GitHub from your AI app, add it again, and start a new chat.",
    },
  },
];

/** The exact clicks for a step in one AI app, and the page they start on. */
interface Clicks {
  lines: string[];
  url?: string;
}

interface AiApp {
  name: string;
  clicks: Partial<Record<GuideStep["id"], Clicks>>;
}

export const AI_APPS: AiApp[] = [
  {
    name: "Claude",
    clicks: {
      connect: {
        lines: [
          "Use Claude in a web browser for this. Afterwards it works in the phone app too.",
          "Press Add, then “Add custom connector”.",
          "Paste the address and press Continue, then Add.",
          "Press Connect and sign in to GitHub.",
        ],
        url: "https://claude.ai/customize/connectors",
      },
      share: {
        lines: [
          "Press Install. If it says Configure, press that instead.",
          "Choose “Only select repositories” and pick “noetic-notes”.",
          "Press Install or Save.",
          "In Claude, disconnect GitHub and connect it again.",
        ],
        url: "https://github.com/apps/claude-github-mcp-connector",
      },
      teach: {
        lines: [
          "In Claude's settings, under Capabilities, turn on “Code execution and file creation”. It may be called “Create and edit files”.",
          "Open the Skills page, press Add, then “Upload skill”, and pick the file.",
          "Check that the switch next to “noetic” is on.",
        ],
        url: "https://claude.ai/customize/skills/yours",
      },
      try: {
        lines: ["Press + next to the message box, open Connectors, and check that GitHub is on.", "When Claude asks to use GitHub, allow it for this time only."],
        url: "https://claude.ai/new",
      },
    },
  },
];

/** The page the guide was left on: 0 is the notice, then the steps. The notice again if unreadable. */
export function savedStep(saved: string | null): number {
  const step = Number(saved ?? 0);
  return Number.isInteger(step) && step >= 0 && step <= GUIDE_STEPS.length ? step : 0;
}
