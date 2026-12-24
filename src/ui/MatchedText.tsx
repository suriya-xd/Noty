import type { FC } from "react";
import type { Range } from "../notes/search/textSearch";

/** Text with the words that were searched for marked. */
export const MatchedText: FC<{ text: string; matches: Range[] }> = ({ text, matches }) => (
  <>
    {matches.map((m, i) => (
      <span key={m.from}>
        {text.slice(matches[i - 1]?.to ?? 0, m.from)}
        <mark className="search-match">{text.slice(m.from, m.to)}</mark>
      </span>
    ))}
    {text.slice(matches[matches.length - 1]?.to ?? 0)}
  </>
);
