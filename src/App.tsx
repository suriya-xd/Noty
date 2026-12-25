import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { GitHubService } from "./account/githubService";
import { useSession } from "./account/useSession";
import { useAndroidApp } from "./android/useAndroidApp";
import type { PreviewImage } from "./editor/NotePage";
import { assetFiles } from "./notes/assets";
import { useNotes } from "./notes/useNotes";
import { currentLayout } from "./platform/layoutMode";
import type { LayoutMode } from "./platform/layoutMode";
import type { RoughNotesRequest } from "./rough-notes/RoughNotesScreen";
import { useRoughNotes } from "./rough-notes/useRoughNotes";
import type { ShellProps } from "./shells/shellProps";
import { NoteSyncBanner } from "./sync/NoteSyncBanner";
import { useSync } from "./sync/useSync";
import { Toast, useToast } from "./ui/Toast";

// Only what every start needs is in the first script: a device uses one of the shells, and the
// dialogs are fetched the first time each is opened.
const SHELLS = {
  phone: lazy(() => import("./shells/phone/MobileShell").then((m) => ({ default: m.MobileShell }))),
  tablet: lazy(() => import("./shells/tablet/TabletShell").then((m) => ({ default: m.TabletShell }))),
  desktop: lazy(() => import("./shells/desktop/DesktopShell").then((m) => ({ default: m.DesktopShell }))),
};
const ConflictResolverModal = lazy(() =>
  import("./shells/desktop/ConflictResolverModal").then((m) => ({ default: m.ConflictResolverModal }))
);
const MobileConflictView = lazy(() =>
  import("./shells/phone/MobileConflictView").then((m) => ({ default: m.MobileConflictView }))
);
const OnboardingModal = lazy(() => import("./shells/desktop/OnboardingModal").then((m) => ({ default: m.OnboardingModal })));
const MobileOnboardingView = lazy(() =>
  import("./shells/phone/MobileOnboardingView").then((m) => ({ default: m.MobileOnboardingView }))
);
const AccountSettingsModal = lazy(() =>
  import("./account/AccountSettingsModal").then((m) => ({ default: m.AccountSettingsModal }))
);
const WorkspaceModal = lazy(() => import("./account/WorkspaceModal").then((m) => ({ default: m.WorkspaceModal })));
const ImagePreviewModal = lazy(() => import("./ui/ImagePreviewModal").then((m) => ({ default: m.ImagePreviewModal })));
const AssetsModal = lazy(() => import("./notes/AssetsModal").then((m) => ({ default: m.AssetsModal })));
const AiGuideModal = lazy(() => import("./ai-guide/AiGuideModal").then((m) => ({ default: m.AiGuideModal })));
const RoughNotesScreen = lazy(() => import("./rough-notes/RoughNotesScreen").then((m) => ({ default: m.RoughNotesScreen })));
const InboxPage = lazy(() => import("./rough-notes/RoughNotesScreen").then((m) => ({ default: m.InboxPage })));

/** A dialog's script is fetched when it is first opened; the dialog then stays, to close itself. */
function OnceOpened({ open, children }: { open: boolean; children: ReactNode }) {
  const opened = useRef(false);
  if (open) opened.current = true;
  return opened.current ? <Suspense fallback={null}>{children}</Suspense> : null;
}

function useLayout(): LayoutMode {
  const [layout, setLayout] = useState<LayoutMode>(currentLayout);
  useEffect(() => {
    const update = () => setLayout(currentLayout());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  // The phone and tablet each have their own palette and type (index.css).
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("m-theme", layout === "phone");
    document.documentElement.classList.toggle("t-theme", layout === "tablet");
  }, [layout]);
  return layout;
}

export default function App() {
  const layout = useLayout();
  const isPhone = layout === "phone";
  const { toast, showToast } = useToast();
  const notes = useNotes(showToast);
  const session = useSession(notes, showToast);
  const sync = useSync(notes, { showToast, paused: session.isSignInOpen });
  const rough = useRoughNotes(notes, sync.finished);

  const [preview, setPreview] = useState<{ src: string; alt?: string; title?: string } | null>(null);
  const previewImage: PreviewImage = (src, alt, title) => setPreview({ src, alt, title });
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const [isAssetsOpen, setAssetsOpen] = useState(false);
  const [isAiGuideOpen, setAiGuideOpen] = useState(false);
  const [roughRequest, setRoughRequest] = useState<RoughNotesRequest | null>(null);
  const inboxIsPage = layout !== "desktop";
  const [inboxRequest, setInboxRequest] = useState<object | null>(null);
  const openInbox = () => (inboxIsPage ? setInboxRequest({}) : setRoughRequest({ view: "inbox" }));

  const folderRequest = useAndroidApp(notes, rough, {
    ready: notes.isOpened && notes.status !== null,
    openInbox,
    closeRoughNotes: () => setRoughRequest(null),
    showToast,
  });

  const { openPath } = notes;
  const shell: ShellProps = {
    notes,
    sync,
    noteBanner: openPath && (
      <NoteSyncBanner
        status={notes.status?.files.find((f) => f.path === openPath)}
        busy={sync.busy}
        onApplyUpdate={() => void sync.applyUpdate(openPath)}
        onChooseVersion={() => void sync.openConflicts(openPath)}
        onUndoMerge={() => void sync.settleMerge(openPath, true)}
        onKeepMerge={() => void sync.settleMerge(openPath, false)}
      />
    ),
    inboxPage: (
      <Suspense fallback={null}>
        <InboxPage
          rough={rough}
          files={notes.listed}
          onNew={() => setRoughRequest({ view: "capture" })}
          onEdit={(path) => setRoughRequest({ view: "capture", path })}
          onFile={(path) => setRoughRequest({ view: "file", path })}
          onOpenNote={(path) => void notes.openNote(path)}
          showToast={showToast}
        />
      </Suspense>
    ),
    inboxCount: rough.pendingCount,
    inboxRequest,
    folderRequest,
    openWorkspaces: notes.status && !notes.status.remote_url ? session.openSignIn : session.openWorkspaces,
    openSignIn: session.openSignIn,
    openSettings: () => setSettingsOpen(true),
    openAssets: () => setAssetsOpen(true),
    openAiGuide: () => setAiGuideOpen(true),
    openInbox,
    newRoughNote: () => setRoughRequest({ view: "capture" }),
    previewImage,
  };

  const Shell = SHELLS[layout];
  const VersionChooser = isPhone ? MobileConflictView : ConflictResolverModal;
  const SignIn = isPhone ? MobileOnboardingView : OnboardingModal;

  return (
    <div className="flex flex-col h-app w-screen overflow-hidden bg-page text-white select-none">
      <Suspense fallback={null}>
        <Shell {...shell} />
      </Suspense>

      {sync.conflicts && (
        <Suspense fallback={null}>
          <VersionChooser
            conflicts={sync.conflicts}
            onClose={sync.closeConflicts}
            onApplyResolutions={sync.resolveConflicts}
          />
        </Suspense>
      )}
      <OnceOpened open={session.isSignInOpen}>
        <SignIn
          isOpen={session.isSignInOpen}
          onAuthenticated={() => {
            sync.signedIn();
            session.signedIn();
          }}
          onCancel={session.closeSignIn}
        />
      </OnceOpened>
      <OnceOpened open={isSettingsOpen}>
        <AccountSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setSettingsOpen(false)}
          vaultPath={notes.vaultPath}
          onAccountChanged={() => {
            if (GitHubService.getStoredGitHubAuth()) sync.signedIn();
            void session.accountChanged();
          }}
          assetCount={assetFiles(notes.files).length}
          onOpenAssets={() => setAssetsOpen(true)}
          onOpenAiGuide={() => setAiGuideOpen(true)}
        />
      </OnceOpened>
      <OnceOpened open={isAiGuideOpen}>
        <AiGuideModal
          isOpen={isAiGuideOpen}
          onClose={() => setAiGuideOpen(false)}
          isSignedIn={!!notes.status?.remote_url}
          onSignIn={() => {
            setAiGuideOpen(false);
            setSettingsOpen(false);
            session.openSignIn();
          }}
        />
      </OnceOpened>
      <OnceOpened open={isAssetsOpen}>
        <AssetsModal
          isOpen={isAssetsOpen}
          onClose={() => setAssetsOpen(false)}
          vaultPath={notes.vaultPath}
          files={notes.files}
          onPreviewImage={previewImage}
          onDeleteFile={notes.remove}
        />
      </OnceOpened>
      <OnceOpened open={session.isWorkspacesOpen}>
        <WorkspaceModal
          isOpen={session.isWorkspacesOpen}
          onClose={session.closeWorkspaces}
          vaultPath={notes.vaultPath}
          isConnected={!!notes.status?.remote_url}
          onSwitched={async (workspace, status, created) => {
            await notes.showWorkspace(status);
            showToast(created ? `Workspace "${workspace}" created.` : `Switched to "${workspace}".`, "success");
          }}
        />
      </OnceOpened>
      {roughRequest && (
        <Suspense fallback={null}>
          <RoughNotesScreen
            request={roughRequest}
            rough={rough}
            files={notes.listed}
            isMobile={isPhone}
            inboxIsPage={inboxIsPage}
            onClose={() => setRoughRequest(null)}
            onOpenNote={(path) => void notes.openNote(path)}
            showToast={showToast}
          />
        </Suspense>
      )}
      <OnceOpened open={preview !== null}>
        <ImagePreviewModal
          isOpen={preview !== null}
          src={preview?.src ?? ""}
          alt={preview?.alt}
          title={preview?.title}
          onClose={() => setPreview(null)}
        />
      </OnceOpened>

      {toast && <Toast toast={toast} atTop={isPhone} />}
    </div>
  );
}
