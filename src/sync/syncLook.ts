import type { LucideIcon } from "lucide-react";
import { AlertTriangle, ArrowDownToLine, CheckCircle2, CloudOff, UploadCloud } from "lucide-react";
import type { RepoStatusPayload } from "../platform/types";
import { describeSync, type SyncKind, type SyncProblem } from "./syncStatus";

/** What to tell the user about syncing, and the one action to offer. */
type SyncTone = "ok" | "warn" | "info" | "ahead" | "off";
type SyncAction = "sync" | "connect" | "conflicts";

interface SyncSummary {
  kind: SyncKind;
  tone: SyncTone;
  chip: string;
  headline: string;
  detail: string;
  action: SyncAction;
  actionLabel: string;
  icon: LucideIcon;
}

const SYNC_LOOK: Record<SyncKind, { tone: SyncTone; icon: LucideIcon }> = {
  synced: { tone: "ok", icon: CheckCircle2 },
  waiting: { tone: "warn", icon: UploadCloud },
  updates: { tone: "info", icon: ArrowDownToLine },
  conflict: { tone: "warn", icon: AlertTriangle },
  offline: { tone: "ahead", icon: CloudOff },
  "sign-in": { tone: "warn", icon: AlertTriangle },
  "signed-out": { tone: "off", icon: CloudOff },
};

export function summarizeSync(status: RepoStatusPayload | null, problem: SyncProblem | null): SyncSummary {
  const { kind, label, headline, detail } = describeSync(status, problem);
  const needsSignIn = kind === "signed-out" || kind === "sign-in";
  return {
    kind,
    ...SYNC_LOOK[kind],
    chip: label,
    headline,
    detail,
    action: needsSignIn ? "connect" : kind === "conflict" ? "conflicts" : "sync",
    actionLabel: needsSignIn ? "Sign in" : kind === "conflict" ? "Choose versions" : "Sync now",
  };
}

export const TONE: Record<SyncTone, { text: string; dot: string; chip: string; iconWrap: string }> = {
  ok: {
    text: "text-emerald-400",
    dot: "bg-emerald-400",
    chip: "bg-emerald-500/10 border-emerald-500/25 text-emerald-300",
    iconWrap: "bg-emerald-500/10 text-emerald-400",
  },
  warn: {
    text: "text-amber-400",
    dot: "bg-amber-400",
    chip: "bg-amber-500/10 border-amber-500/25 text-amber-300",
    iconWrap: "bg-amber-500/10 text-amber-400",
  },
  info: {
    text: "text-sky-400",
    dot: "bg-sky-400",
    chip: "bg-sky-500/10 border-sky-500/25 text-sky-300",
    iconWrap: "bg-sky-500/10 text-sky-400",
  },
  ahead: {
    text: "text-purple-300",
    dot: "bg-purple-400",
    chip: "bg-purple-500/10 border-purple-500/25 text-purple-300",
    iconWrap: "bg-purple-500/10 text-purple-300",
  },
  off: {
    text: "text-soft",
    dot: "bg-muted",
    chip: "bg-rule border-rule-2 text-ink-2",
    iconWrap: "bg-rule text-soft",
  },
};
