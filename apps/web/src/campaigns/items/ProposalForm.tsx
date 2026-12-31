import type { Proposal } from "@sweetroll/contracts";
import { type FormEvent, useState } from "react";
import { useChange } from "../../api/change.ts";
import { Button } from "../../design/Button.tsx";
import { Group, Stack } from "../../design/Frame.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { useUnsaved } from "../../shell/unsaved.ts";
import { useCampaign } from "../CampaignContext.ts";
import { EMPTY, type ItemText, readWords, type Wrong } from "./filling.ts";
import { useTouched } from "./items.ts";
import { showFirstWrong } from "./wrong.ts";
import { KindField, WordFields } from "./WordFields.tsx";

const t = texts("proposalForm", {
  about: "Your GM gets it and decides. A picture can be added after you sent it.",
  send: "Send",
  cancel: "Cancel",
});

/** Something that a player wants in the campaign. */
export function ProposalForm({
  onSent,
  onCancel,
}: {
  onSent: (proposal: Proposal) => void;
  onCancel: () => void;
}) {
  const { campaignId, open, connected } = useCampaign();
  const [unsaved, setUnsaved] = useUnsaved<ItemText>(["proposal", campaignId]);
  const [text, setText] = useState(unsaved ?? EMPTY);
  const [wrong, setWrong] = useState<Wrong>({});
  const change = (part: Partial<ItemText>) => {
    const next = { ...text, ...part };
    setText(next);
    setUnsaved([next.name, next.description, next.notes].join("").trim() === "" ? undefined : next);
    setWrong({});
  };
  const send = useChange("POST /campaigns/{campaignId}/item-proposals", {
    onDone: (proposal) => {
      setUnsaved(undefined);
      onSent(proposal);
    },
    touches: useTouched("proposals", "overview"),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { content, wrong } = readWords(text);
    setWrong(wrong);
    if (Object.keys(wrong).length > 0) return showFirstWrong(event.currentTarget);
    if (!send.isPending) send.mutate({ params: { campaignId }, body: { kind: text.kind, content } });
  };
  return (
    <form onSubmit={submit} noValidate>
      <Stack>
        <p>{t("about")}</p>
        <KindField text={text} onChange={change} />
        <WordFields text={text} wrong={wrong} onChange={change} />
        {send.error && <Problem error={send.error} />}
        <Group>
          <Button look="primary" submit disabled={!open || !connected} busy={send.isPending}>
            {t("send")}
          </Button>
          <Button
            look="quiet"
            onClick={() => {
              setUnsaved(undefined);
              onCancel();
            }}
          >
            {t("cancel")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
