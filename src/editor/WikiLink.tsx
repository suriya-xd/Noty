import type { FC, MouseEvent } from "react";
import { FilePlus, Hash } from "lucide-react";
import { linkLabel } from "../notes/links/pageLinks";
import { useLinkIndex } from "../notes/links/useLinkIndex";
import { asPage } from "../notes/paths";

interface WikiLinkProps {
  target: string;
  header?: string;
  alias?: string;
  sourcePath: string;
  onNavigate: (path: string) => void;
  onCreate: (path: string) => void;
}

export const WikiLink: FC<WikiLinkProps> = ({
  target,
  header,
  alias,
  sourcePath,
  onNavigate,
  onCreate,
}) => {
  const resolved = useLinkIndex().resolve(target, sourcePath);
  const displayText = linkLabel({ target, header, alias });

  const handleClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (resolved) {
      onNavigate(resolved);
    } else {
      onCreate(asPage(target));
    }
  };

  if (resolved) {
    return (
      <a
        href={`#${resolved}`}
        onClick={handleClick}
        title={`Open "${resolved}"${header ? ` (Section: ${header})` : ""}`}
        className="wikilink is-resolved inline-flex items-center gap-1 font-medium text-sky-400 hover:text-sky-300 underline underline-offset-2 decoration-sky-500/40 hover:decoration-sky-300 transition-all cursor-pointer"
      >
        <span>{displayText}</span>
        {header && <Hash className="w-3 h-3 text-sky-400/70 inline-block" />}
      </a>
    );
  }

  // Unresolved link (Obsidian ghost link)
  return (
    <a
      href="#"
      onClick={handleClick}
      title={`Note "${target}" does not exist yet. Click to create it.`}
      className="wikilink is-unresolved inline-flex items-center gap-1 font-medium text-zinc-400 hover:text-amber-300 border-b border-dashed border-zinc-500/80 hover:border-amber-400/80 transition-colors opacity-80 hover:opacity-100 cursor-pointer"
    >
      <FilePlus className="w-3 h-3 text-amber-400/90 inline-block shrink-0" />
      <span>{displayText}</span>
    </a>
  );
};
