import { EyeOff, TriangleAlert } from "lucide-react";
import { Badge } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";

const t = texts("builderMarks", { problem: "Problem" });

/** What stands on the row of something that needs a look: that it is wrong, or else that nobody sees it. */
export const Mark = ({ wrong, hidden }: { wrong: boolean; hidden?: string | false | undefined }) =>
  wrong ? (
    <Badge tone="danger" icon={TriangleAlert}>
      {t("problem")}
    </Badge>
  ) : (
    hidden && (
      <Badge tone="warn" icon={EyeOff}>
        {hidden}
      </Badge>
    )
  );
