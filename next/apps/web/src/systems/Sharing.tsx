import type { Access } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { useState } from "react";
import { useUpdate } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { SelectField, TextField } from "../design/Field.tsx";
import { Stack } from "../design/Frame.tsx";
import { Dialog } from "../design/Overlay.tsx";
import { texts } from "../i18n/texts.ts";
import { Problem } from "../shell/Problem.tsx";
import { RULES_TO_CHOOSE, SYSTEMS, systemKey } from "./data.ts";

const t = texts("sharing", {
  title: "Who can use {name}?",
  who: "Who can use it",
  private: "Only you",
  link: "Anyone with the link",
  public: "Everyone",
  privateText: "Characters that others made on it already keep working.",
  linkText: "Whoever has the link can make characters on the published versions. It is in no list.",
  publicText: "Everyone who is signed in finds it and can make characters on the published versions.",
  draftText: "The draft stays yours alone.",
  address: "Link to make a character on version {version}",
  unpublished: "Publish a version first. Then there is a link here.",
  copy: "Copy the link",
  copied: "Copied",
  save: "Save",
  cancel: "Cancel",
});

const ACCESS: readonly Access[] = ["private", "link", "public"];
export const accessName = (access: Access): string => t(access);

type Shared = { readonly systemId: string; readonly name: string; readonly access: Access };

/** Says who may use the published versions of a system or an extension. */
export function Sharing({
  shared,
  isExtension = false,
  onClose,
}: {
  shared: Shared | undefined;
  isExtension?: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog title={t("title", { name: shared?.name ?? "" })} open={shared !== undefined} onClose={onClose}>
      {shared && <Form shared={shared} isExtension={isExtension} onClose={onClose} />}
    </Dialog>
  );
}

function Form({
  shared: { systemId, access },
  isExtension,
  onClose,
}: {
  shared: Shared;
  isExtension: boolean;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState(access);
  const share = useUpdate("PUT /systems/{systemId}/sharing", {
    touches: [SYSTEMS, systemKey(systemId), RULES_TO_CHOOSE, ["extensions"], ["extension", systemId]],
    onDone: onClose,
  });
  return (
    <Stack>
      <SelectField
        label={t("who")}
        hint={`${t(`${chosen}Text`)} ${t("draftText")}`}
        value={chosen}
        onChange={(event) => setChosen(event.target.value as Access)}
      >
        {ACCESS.map((one) => (
          <option key={one} value={one}>
            {t(one)}
          </option>
        ))}
      </SelectField>
      {access !== "private" && !isExtension && <Link systemId={systemId} />}
      {share.error && <Problem error={share.error} />}
      <Button
        look="primary"
        busy={share.isPending}
        onClick={() =>
          chosen === access ? onClose() : share.mutate({ params: { systemId }, body: { access: chosen } })
        }
      >
        {t("save")}
      </Button>
      <Button onClick={onClose}>{t("cancel")}</Button>
    </Stack>
  );
}

function Link({ systemId }: { systemId: string }) {
  const call = useCall();
  const [copied, setCopied] = useState(false);
  const { data } = useQuery({
    queryKey: [...systemKey(systemId), "versions"],
    queryFn: ({ signal }) => call("GET /systems/{systemId}/versions", { params: { systemId } }, { signal }),
  });
  if (data === undefined) return null;
  const latest = data.versions.find(({ lifecycle }) => lifecycle === "published");
  if (latest === undefined) return <p>{t("unpublished")}</p>;
  const address = `${location.origin}/characters/new?version=${latest.versionId}`;
  return (
    <>
      <TextField
        label={t("address", { version: latest.semanticVersion })}
        value={address}
        readOnly
        onFocus={(event) => event.target.select()}
      />
      <Button
        icon={Copy}
        onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}
      >
        {t(copied ? "copied" : "copy")}
      </Button>
    </>
  );
}
