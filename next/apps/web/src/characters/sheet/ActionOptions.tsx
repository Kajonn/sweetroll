import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { useCall } from "../../api/client.ts";
import { Button } from "../../design/Button.tsx";
import { SelectField } from "../../design/Field.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Placeholder } from "../../design/Surface.tsx";
import { ValueField } from "../../fields/ValueField.tsx";
import { type Draft, draftOf, readDraft } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import { AUDIENCES, type Audience, audienceName } from "../../rolls/audience.ts";
import { Problem } from "../../shell/Problem.tsx";
import type { ActionElement } from "../../sync/subject.ts";
import { actOn, inputShape } from "./actions.ts";
import { atTable, useSheet } from "./SheetContext.ts";

const t = texts("sheetOptions", {
  roll: "Roll",
  start: "Go",
  target: "Against",
  nobody: "Nobody",
  choose: "Choose",
  answers: "In answer to",
  audience: "Who sees it",
  loading: "Loading whom it can be against",
  chooseTarget: "Choose whom it is against.",
  chooseRoll: "Choose the roll that this answers.",
  noTargets: "Nobody in the campaign can be the target.",
  noRolls: "There is no roll to answer yet.",
});

/** What can be chosen before an action, from its rules and from the campaign. */
export function ActionOptions({
  action,
  onClose,
}: {
  action: ActionElement | undefined;
  onClose: () => void;
}) {
  const form = useId();
  return (
    <Dialog
      title={action?.label ?? ""}
      open={action !== undefined}
      onClose={onClose}
      actions={
        <Button look="primary" wide submit form={form}>
          {t(action?.actionKind === "roll" ? "roll" : "start")}
        </Button>
      }
    >
      {action && <Options id={form} action={action} onDone={onClose} />}
    </Dialog>
  );
}

type Errors = Readonly<Record<string, string | undefined>>;

function Options({ id, action, onDone }: { id: string; action: ActionElement; onDone: () => void }) {
  const sheet = useSheet();
  const { inputs, target, respondsTo, actionKind } = action;
  const table = atTable(sheet);
  const others = useOthers(action, table);
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>(() =>
    Object.fromEntries(inputs.map((input) => [input.id, draftOf(inputShape(input), input.default)])),
  );
  const [audience, setAudience] = useState<Audience>("campaign");
  const [against, setAgainst] = useState("");
  const [answered, setAnswered] = useState("");
  const [errors, setErrors] = useState<Errors>({});

  const start = (event: FormEvent) => {
    event.preventDefault();
    const read = inputs.map(
      (input) => [input.id, readDraft(inputShape(input), drafts[input.id] ?? "")] as const,
    );
    const found: Errors = {
      ...Object.fromEntries(read.flatMap(([id, value]) => ("error" in value ? [[id, value.error]] : []))),
      ...(table && target && !target.optional && against === "" && { target: t("chooseTarget") }),
      ...(table && respondsTo && answered === "" && { answers: t("chooseRoll") }),
    };
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    sheet.run(
      actOn(action, {
        ...(inputs.length > 0 && {
          inputs: Object.fromEntries(
            read.flatMap(([id, value]) =>
              "value" in value && !Array.isArray(value.value) ? [[id, value.value]] : [],
            ),
          ) as Record<string, string | number | boolean | null>,
        }),
        ...(table && actionKind === "roll" && { audience }),
        ...(against !== "" && { targetCharacterId: against }),
        ...(answered !== "" && { respondsTo: answered }),
      }),
    );
    onDone();
  };

  const { data } = others;
  return (
    <form id={id} onSubmit={start} noValidate>
      {inputs.map((input) => (
        <ValueField
          key={input.id}
          shape={inputShape(input)}
          draft={drafts[input.id] ?? ""}
          error={errors[input.id]}
          onChange={(draft) => setDrafts((before) => ({ ...before, [input.id]: draft }))}
        />
      ))}
      {others.isLoading && <Placeholder label={t("loading")} lines={2} />}
      {others.error && <Problem error={others.error} onRetry={() => void others.refetch()} />}
      {data && target && (
        <SelectField
          label={t("target")}
          value={against}
          error={errors.target}
          hint={data.targets.length === 0 ? t("noTargets") : undefined}
          onChange={(event) => setAgainst(event.target.value)}
        >
          <option value="">{t(target.optional ? "nobody" : "choose")}</option>
          {data.targets.map(({ characterId, name }) => (
            <option key={characterId} value={characterId}>
              {name}
            </option>
          ))}
        </SelectField>
      )}
      {data && respondsTo && (
        <SelectField
          label={t("answers")}
          value={answered}
          error={errors.answers}
          hint={data.rolls.length === 0 ? t("noRolls") : undefined}
          onChange={(event) => setAnswered(event.target.value)}
        >
          <option value="">{t("choose")}</option>
          {data.rolls.map(({ rollId, output }) => (
            <option key={rollId} value={rollId}>
              {output}
            </option>
          ))}
        </SelectField>
      )}
      {table && actionKind === "roll" && (
        <SelectField
          label={t("audience")}
          value={audience}
          onChange={(event) => setAudience(event.target.value as Audience)}
        >
          {AUDIENCES.map((audience) => (
            <option key={audience} value={audience}>
              {audienceName(audience)}
            </option>
          ))}
        </SelectField>
      )}
    </form>
  );
}

/** The characters it can be against and the rolls it can answer, as they are now. */
function useOthers({ actionId, entryId, target, respondsTo }: ActionElement, table: boolean) {
  const call = useCall();
  const { characterId } = useSheet();
  return useQuery({
    queryKey: ["roll-options", characterId, actionId, entryId],
    queryFn: ({ signal }) =>
      call(
        "GET /characters/{characterId}/actions/{actionId}/roll-options",
        { params: { characterId, actionId }, query: entryId === undefined ? {} : { entryId } },
        { signal },
      ),
    enabled: table && (target !== undefined || respondsTo === true),
    staleTime: 0,
    gcTime: 0,
  });
}
