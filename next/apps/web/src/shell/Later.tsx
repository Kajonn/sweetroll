import { useLocation } from "wouter";
import { Empty } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { isWithin, PLACES } from "./places.ts";
import { Screen } from "./Screen.tsx";

const t = texts("later", { title: "This part is not built yet" });

/** Holds a place in the app until its screens are built. */
export default function Later() {
  const [path] = useLocation();
  const place = PLACES.find((place) => isWithin(path, place.path));
  return (
    <Screen title={place?.name() ?? ""}>
      <Empty title={t("title")} />
    </Screen>
  );
}
