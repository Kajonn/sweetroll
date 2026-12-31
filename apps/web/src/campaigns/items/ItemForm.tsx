import type { CampaignTemplate } from "@sweetroll/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ApiError } from "../../api/call.ts";
import { useKeyed } from "../../api/change.ts";
import { EntryFieldControl } from "../../characters/sheet/EntryFields.tsx";
import { Button } from "../../design/Button.tsx";
import { CheckField, Choices, SelectField } from "../../design/Field.tsx";
import { Group, Stack } from "../../design/Frame.tsx";
import { Notice, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { useUnsaved } from "../../shell/unsaved.ts";
import { useCampaign } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import { noteAudienceName } from "../notes/notes.ts";
import { namesOfAll } from "../people.ts";
import {
  draftsOf,
  EMPTY,
  fieldsOf,
  isSameContent,
  type ItemText,
  READERS,
  readItem,
  sharingOf,
  stepsOf,
  textOf,
  type Wrong,
} from "./filling.ts";
import { useBases } from "./items.ts";
import { KindField, WordFields } from "./WordFields.tsx";
import { showFirstWrong } from "./wrong.ts";

const t = texts("itemForm", {
  about: "About it",
  base: "Works like",
  noBase: "Nothing in the rules: only words",
  baseHint: "It gets the values and the rolls of what you choose.",
  values: "Values from {name}",
  audience: "For whom",
  whoSees: "Who sees it",
  whoSeesHint: "Players can put it on a sheet once all of them see it.",
  players: "The players who see it",
  noPlayers: "There are no players in the campaign yet.",
  save: "Save",
  cancel: "Cancel",
  copies: "What is on a sheet already stays as it is.",
  changed: "Someone changed this item while you wrote",
  changedText: "It is called “{name}” now.",
  theirs: "Go on with theirs",
  mine: "Keep what I wrote",
});

const AUDIENCES = ["all_players", "gm_only", "selected_players"] as const;

/** What someone fills in, and the item as it was when they began. */
type Writing = { readonly text: ItemText; readonly from: CampaignTemplate | null };

/** Something that someone filled in before, and did not save. */
export const useUnsavedItem = (campaignId: string, item: CampaignTemplate | null) =>
  useUnsaved<Writing>(["item", campaignId, item?.templateId ?? "new"]);

/** Makes a campaign item, or changes one. */
export function ItemForm({
  item,
  onSaved,
  onCancel,
}: {
  item: CampaignTemplate | null;
  onSaved: (item: CampaignTemplate) => void;
  onCancel: () => void;
}) {
  const { campaignId, overview, open, connected } = useCampaign();
  const { data: bases = [] } = useBases();
  const [unsaved, setUnsaved] = useUnsavedItem(campaignId, item);
  const [writing, setWriting] = useState<Writing>(
    () => unsaved ?? { from: item, text: item ? textOf(item) : EMPTY },
  );
  const [wrong, setWrong] = useState<Wrong>({});
  const { from, text } = writing;
  const base = bases.find(({ id, kind }) => id === text.baseId && kind === text.kind);
  const fields = fieldsOf(base);
  const drafts = draftsOf(fields, text, from);
  const set = (next: Writing) => {
    setWriting(next);
    const { content } = readItem(next.text, fields, next.from);
    const before = next.from ? textOf(next.from) : EMPTY;
    const isSame =
      isSameContent(content, next.from?.content ?? { name: "" }) &&
      next.text.audience === before.audience &&
      [...next.text.readers].sort().join() === [...before.readers].sort().join();
    setUnsaved(isSame ? undefined : next);
  };
  const change = (part: Partial<ItemText>) => {
    set({ from, text: { ...text, ...part } });
    setWrong({});
  };
  const save = useSaveItem({
    onDone: (saved) => {
      setUnsaved(undefined);
      onSaved(saved);
    },
    onStep: (from) => set({ from, text }),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const read = readItem(text, fields, from);
    setWrong(read.wrong);
    if (Object.keys(read.wrong).length > 0) return showFirstWrong(event.currentTarget);
    const sharing = sharingOf(text, overview.people);
    save.mutate({ from, kind: text.kind, baseId: text.baseId, content: read.content, sharing });
  };
  const isNewer = item !== null && from !== null && item.revision > from.revision;
  const theirs = isNewer && !save.isPending ? item : undefined;
  // Nothing was written yet, so there is nothing to ask about.
  if (theirs && unsaved === undefined) setWriting({ from: theirs, text: textOf(theirs) });
  const isConflict = save.error instanceof ApiError && save.error.code === "conflict";
  return (
    <form onSubmit={submit} noValidate>
      <Stack>
        {theirs && (
          <Notice tone="warn" urgent title={t("changed")}>
            <p>{t("changedText", { name: theirs.content.name })}</p>
            <Group>
              <Button onClick={() => set({ from: theirs, text: textOf(theirs) })}>{t("theirs")}</Button>
              <Button onClick={() => set({ from: theirs, text })}>{t("mine")}</Button>
            </Group>
          </Notice>
        )}
        <Section title={t("about")}>
          {item === null && <KindField text={text} onChange={change} />}
          {item === null && (
            <SelectField
              label={t("base")}
              hint={t("baseHint")}
              value={text.baseId}
              onChange={(event) => change(startFrom(bases, text, event.target.value))}
            >
              <option value="">{t("noBase")}</option>
              {bases
                .filter(({ kind }) => kind === text.kind)
                .map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
            </SelectField>
          )}
          <WordFields text={text} wrong={wrong} onChange={change} />
        </Section>
        {base && fields.length > 0 && (
          <Section title={t("values", { name: base.label })}>
            {fields.map((field) => (
              <EntryFieldControl
                key={field.id}
                field={field}
                draft={drafts[field.id] ?? ""}
                error={wrong[field.id]}
                onChange={(draft) => change({ drafts: { ...text.drafts, [field.id]: draft } })}
              />
            ))}
          </Section>
        )}
        <Section title={t("audience")}>
          <WhoSees text={text} error={wrong[READERS]} onChange={change} />
        </Section>
        {save.error && !(isConflict && theirs) && <Problem error={save.error} />}
        {item !== null && <p>{t("copies")}</p>}
        <Group>
          <Button
            look="primary"
            submit
            disabled={!open || !connected || theirs !== undefined || (text.baseId !== "" && !base)}
            busy={save.isPending}
          >
            {t("save")}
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

/** What it works like gives it a name too, as long as nobody typed another one. */
function startFrom(bases: NonNullable<ReturnType<typeof useBases>["data"]>, text: ItemText, baseId: string) {
  const labelOf = (id: string) =>
    bases.find((base) => base.id === id && base.kind === text.kind)?.label ?? "";
  const isUntouched = text.name.trim() === labelOf(text.baseId);
  return { baseId, drafts: {}, ...(isUntouched && { name: labelOf(baseId) }) };
}

function WhoSees({
  text: { audience, readers },
  error,
  onChange,
}: {
  text: ItemText;
  error: string | undefined;
  onChange: (part: Partial<ItemText>) => void;
}) {
  const { people } = useCampaign().overview;
  const names = namesOfAll(people);
  const players = people.filter(({ role }) => role === "player");
  return (
    <>
      <SelectField
        label={t("whoSees")}
        hint={t("whoSeesHint")}
        value={audience}
        onChange={(event) => onChange({ audience: event.target.value as ItemText["audience"] })}
      >
        {AUDIENCES.map((audience) => (
          <option key={audience} value={audience}>
            {noteAudienceName(audience)}
          </option>
        ))}
      </SelectField>
      {audience === "selected_players" && (
        <Choices label={t("players")} error={error}>
          {players.length === 0 && <p>{t("noPlayers")}</p>}
          {players.map(({ userId }) => (
            <CheckField
              key={userId}
              label={names.get(userId) ?? ""}
              checked={readers.includes(userId)}
              onChange={(event) =>
                onChange({
                  readers: event.target.checked
                    ? [...readers, userId]
                    : readers.filter((other) => other !== userId),
                })
              }
            />
          ))}
        </Choices>
      )}
    </>
  );
}

type Saving = Pick<ItemText, "kind" | "baseId"> & {
  readonly from: CampaignTemplate | null;
} & Parameters<typeof stepsOf>[1];

function useSaveItem({
  onDone,
  onStep,
}: {
  onDone: (item: CampaignTemplate) => void;
  /** A part of it is done, so a second try goes on from there. */
  onStep: (item: CampaignTemplate) => void;
}) {
  const { campaignId, overview } = useCampaign();
  const client = useQueryClient();
  const make = useKeyed("POST /campaigns/{campaignId}/item-templates");
  const edit = useKeyed("PATCH /campaigns/{campaignId}/item-templates/{templateId}");
  const share = useKeyed("POST /campaigns/{campaignId}/item-templates/{templateId}/sharing");
  return useMutation({
    mutationFn: async ({ from, kind, baseId, content, sharing }: Saving): Promise<CampaignTemplate> => {
      if (from === null) {
        const body = { kind, content, ...sharing, ...(baseId !== "" && { baseTemplateId: baseId }) };
        return (await make({ params: { campaignId }, body })) as CampaignTemplate;
      }
      const params = { campaignId, templateId: from.templateId };
      let item = from;
      for (const step of stepsOf(from, { content, sharing }, overview.people)) {
        const seen = { expectedTemplateRevision: item.revision };
        item = (await ("sharing" in step
          ? share({ params, body: { ...step.sharing, ...seen } })
          : edit({ params, body: { content: step.content, ...seen } }))) as CampaignTemplate;
        onStep(item);
      }
      return item;
    },
    onSuccess: (item) => {
      client.setQueryData(campaignKey(campaignId, "items", item.templateId), item);
      onDone(item);
    },
    onSettled: () => client.invalidateQueries({ queryKey: campaignKey(campaignId, "items") }),
  });
}
