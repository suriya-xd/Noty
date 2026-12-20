import { useSyncExternalStore } from "react";
import { linkIndex } from "./linkIndex";

/** The links index, drawing the component again whenever links change. */
export function useLinkIndex() {
  useSyncExternalStore(linkIndex.subscribe, () => linkIndex.version);
  return linkIndex;
}
