import { useParams } from "wouter";
import { History } from "./History.tsx";
import { Manage } from "./Manage.tsx";
import { Rules } from "./Rules.tsx";
import { RulesTexts } from "./RulesTexts.tsx";

/** What someone does with a character between games. */
export default function Managing() {
  const { view } = useParams<{ view?: string }>();
  switch (view) {
    case "activity":
      return <History />;
    case "rules":
      return <Rules />;
    case "texts":
      return <RulesTexts />;
    default:
      return <Manage />;
  }
}
