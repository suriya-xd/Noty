import type { FileMark } from "../../sync/fileMark";
import type { NoteHierarchy } from "../../notes/noteHierarchy";
import type { ArrangedTree } from "../../notes/useArrangedTree";
import type { ShellProps } from "../shellProps";
import type { ItemSheets } from "../useItemSheets";
import type { PhoneNavigation } from "./usePhoneNavigation";

/** A note or folder whose actions are asked for. */
export interface MenuItem {
  path: string;
  isDirectory: boolean;
  /** Its row is a place in a folder, so it can move up and down there. */
  canReorder: boolean;
}

/** What MobileShell gives each of its screens. */
export interface Phone {
  shell: ShellProps;
  nav: PhoneNavigation;
  arranged: ArrangedTree;
  hierarchy: NoteHierarchy;
  marks: ReadonlyMap<string, FileMark>;
  sheets: ItemSheets;
  openSettings: () => void;
  openItemMenu: (item: MenuItem) => void;
  openSortMenu: () => void;
}
