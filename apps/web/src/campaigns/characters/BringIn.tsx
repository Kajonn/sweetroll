import type { CharacterSummary } from "@sweetroll/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { useCall } from "../../api/client.ts";
import { allPages } from "../../api/pages.ts";
import { LIBRARY } from "../../characters/library.ts";
import { Button } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Empty, Portrait, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { useCampaignChange } from "../change.ts";

const t = texts("bringIn", {
  title: "Bring in a character",
  yours: "Your characters",
  bringIn: "Bring in",
  bringInOf: "Bring in {name}",
  none: "You have no character that fits here",
  noneText: "This campaign plays with {system} {version}.",
  new: "Make a new one",
  others: {
    one: "{count} other character of yours has other rules or another version.",
    other: "{count} other characters of yours have other rules or another version.",
  },
  othersText:
    "Only one with {system} {version} can come in. If the system is the same, open the character and choose this version under Manage.",
  all: "Go to your characters",
  ask: "Bring {name} into {campaign}?",
  sees: "The GMs can read the whole sheet and change it.",
  back: "When you leave the campaign, the character comes with you, as it is then. Its rolls stay here.",
  extensions: "If it uses an extension, the campaign gets it too.",
});

const OWN = [...LIBRARY, "own"];

/** The characters that are in no campaign, with the version of the rules that each has. */
function useOwn() {
  const call = useCall();
  return useQuery({
    queryKey: OWN,
    queryFn: ({ signal }) =>
      allPages(async (cursor) => {
        const query = { limit: 100, ...(cursor !== undefined && { cursor }) };
        const page = await call("GET /characters", { query }, { signal });
        return { items: page.characters, nextCursor: page.nextCursor };
      }),
    staleTime: 0,
  });
}

/** Lets someone play a character of their own in the campaign. */
export function BringIn() {
  const { gm, home, open, connected, overview } = useCampaign();
  const { data, error, refetch } = useOwn();
  const [asked, setAsked] = useState<CharacterSummary>();
  const { systemName: system, semanticVersion: version } = overview.rules;
  const { systemVersionId } = overview.campaign;
  const own = data?.filter(({ lifecycle }) => lifecycle === "active") ?? [];
  const fitting = own.filter((one) => one.systemVersionId === systemVersionId);
  const others = own.length - fitting.length;
  return (
    <Below title={t("title")} {...(gm && { to: { name: overview.campaign.title, path: home } })}>
      {error && !data && <Problem error={error} onRetry={() => void refetch()} />}
      {!data && !error && <Loading />}
      {data && fitting.length === 0 && (
        <Empty
          title={t("none")}
          action={
            open && (
              <LinkButton to={`${home}/characters/new`} icon={Plus}>
                {t("new")}
              </LinkButton>
            )
          }
        >
          {t("noneText", { system, version })}
        </Empty>
      )}
      {fitting.length > 0 && (
        <Section title={t("yours")}>
          <List label={t("yours")}>
            {fitting.map((one) => (
              <Row
                key={one.characterId}
                title={one.name}
                before={<Portrait name={one.name} size="s" />}
                after={
                  open && (
                    <Button
                      icon={UserRoundPlus}
                      disabled={!connected}
                      aria-label={t("bringInOf", { name: one.name })}
                      onClick={() => setAsked(one)}
                    >
                      {t("bringIn")}
                    </Button>
                  )
                }
              />
            ))}
          </List>
        </Section>
      )}
      {others > 0 && (
        <p>
          {t("others", { count: others })} {t("othersText", { system, version })}{" "}
          {linkTo("/characters")(t("all"))}
        </p>
      )}
      <Dialog
        title={asked ? t("ask", { name: asked.name, campaign: overview.campaign.title }) : ""}
        open={asked !== undefined}
        onClose={() => setAsked(undefined)}
      >
        {asked && <Agree character={asked} />}
      </Dialog>
    </Below>
  );
}

/** Someone gives the GMs their character for a while, and knows it. */
function Agree({ character: { characterId, revision } }: { character: CharacterSummary }) {
  const { home, connected } = useCampaign();
  const client = useQueryClient();
  const own = useOwn();
  const [, navigate] = useLocation();
  const adopt = useCampaignChange("POST /campaigns/{campaignId}/characters/{characterId}/adopt", {
    touches: ["characters", "rules"],
    onDone: () => {
      void client.invalidateQueries({ queryKey: LIBRARY });
      navigate(home, { replace: true });
    },
    renew: async (change) => {
      const { data } = await own.refetch();
      const now = data?.find((one) => one.characterId === characterId);
      return {
        ...change,
        body: { acknowledgedDisclosure: true, expectedCharacterRevision: now?.revision ?? revision },
      };
    },
  });
  return (
    <>
      <p>{t("sees")}</p>
      <p>{t("back")}</p>
      <p>{t("extensions")}</p>
      {adopt.error && <Problem error={adopt.error} />}
      <Button
        look="primary"
        wide
        disabled={!connected}
        busy={adopt.isPending}
        onClick={() =>
          adopt.mutate({
            params: { characterId },
            body: { acknowledgedDisclosure: true, expectedCharacterRevision: revision },
          })
        }
      >
        {t("bringIn")}
      </Button>
    </>
  );
}
