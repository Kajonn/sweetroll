import { useRef, useState } from "react";
import { useAddress } from "./use-address.ts";
import { type Prepared, prepare } from "./prepare.ts";

/** A picture from a file that someone chooses, made ready for the server. */
export function useFile() {
  const [chosen, setChosen] = useState<{ picture: Prepared | undefined; name: string }>();
  // The answer for a file that was replaced meanwhile is of no use.
  const latest = useRef<File>(undefined);
  const preview = useAddress(chosen?.picture?.blob);
  const choose = async (file: File | undefined): Promise<void> => {
    latest.current = file;
    setChosen(undefined);
    if (file === undefined) return;
    const picture = await prepare(file);
    if (latest.current === file) setChosen({ picture, name: nameOf(file) });
  };
  return {
    picture: chosen?.picture,
    /** What the file is called, as people write it. */
    name: chosen?.name,
    preview,
    unreadable: chosen !== undefined && chosen.picture === undefined,
    choose,
  };
}

/** "the_old-mill.png" is a name for a file. For people it is "The old mill". */
const nameOf = ({ name }: File) =>
  name
    .replace(/\.[^.]*$/, "")
    .replaceAll(/[_-]+/g, " ")
    .trim()
    .replace(/^./u, (first) => first.toUpperCase());
