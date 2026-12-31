import { type ReactNode, Suspense } from "react";
import { Redirect, useParams } from "wouter";
import { ApiError } from "../api/call.ts";
import { Empty } from "../design/Surface.tsx";
import { SystemLook } from "../design/SystemLook.tsx";
import { texts } from "../i18n/texts.ts";
import { linkTo } from "../shell/links.tsx";
import { type Page, page, Show } from "../shell/pages.ts";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { useOnline } from "../sync/online.ts";
import { keepNothing, StoreProvider } from "../sync/SyncContext.ts";
import { CampaignProvider } from "./CampaignContext.ts";
import { useLive, useOverview } from "./data.ts";
import { isGm } from "./people.ts";

const t = texts("campaign", {
  title: "Campaign",
  gone: "This campaign is not here",
  goneText: "It does not exist, or you are not in it any more.",
  back: "Go to your campaigns",
});

const SESSION = page(() => import("./session/Session.tsx"));
const PLAYER = page(() => import("./Player.tsx"));
/** What opens below a campaign, by its part of the address. */
const VIEWS: Readonly<Record<string, { page: Page; gms?: boolean }>> = {
  prepare: { page: page(() => import("./Prepare.tsx")), gms: true },
  characters: { page: page(() => import("./characters/Characters.tsx")) },
  notes: { page: page(() => import("./notes/Notes.tsx")) },
  items: { page: page(() => import("./items/Items.tsx")) },
  proposals: { page: page(() => import("./items/Proposals.tsx")) },
  activity: { page: page(() => import("./Activity.tsx")) },
  scenes: { page: page(() => import("./scenes/Scenes.tsx")), gms: true },
  displays: { page: page(() => import("./scenes/Displays.tsx")), gms: true },
  members: { page: page(() => import("./people/Members.tsx")) },
  invitations: { page: page(() => import("./people/Invitations.tsx")), gms: true },
  rules: { page: page(() => import("./settings/Rules.tsx")), gms: true },
  settings: { page: page(() => import("./settings/Settings.tsx")), gms: true },
};

export default function Campaign() {
  const { campaignId = "" } = useParams<{ campaignId: string }>();
  // Another campaign is another table, with nothing left of the one before.
  return <Followed key={campaignId} campaignId={campaignId} />;
}

function Followed({ campaignId }: { campaignId: string }) {
  const { view: address } = useParams<{ view?: string }>();
  const online = useOnline();
  const live = useLive(campaignId);
  const { data: overview, error, refetch } = useOverview(campaignId, live.ready);
  if (error instanceof ApiError && [400, 403, 404].includes(error.status)) return <Gone />;
  if (overview === undefined)
    return error ? (
      <Screen title={t("title")}>
        <Problem error={error} onRetry={() => void refetch()} />
      </Screen>
    ) : (
      <Loading />
    );
  const gm = isGm(overview.you);
  const home = `/campaigns/${campaignId}`;
  const place = {
    ...live,
    campaignId,
    home,
    overview,
    gm,
    open: overview.campaign.status === "active",
    connected: online && !(error instanceof ApiError),
  };
  return (
    <CampaignProvider value={place}>
      {/* What a campaign shows depends on who asks and when, so this device keeps none of it. */}
      <StoreProvider value={keepNothing}>
        <SystemLook of={overview.campaign.presentation}>
          <View address={address} gm={gm} home={home} />
        </SystemLook>
      </StoreProvider>
    </CampaignProvider>
  );
}

function View({ address, gm, home }: { address: string | undefined; gm: boolean; home: string }): ReactNode {
  const view = address === undefined ? { page: gm ? SESSION : PLAYER } : VIEWS[address];
  // Nothing is there, or not for whoever is a player here now.
  if (view === undefined || (view.gms && !gm)) return <Redirect to={home} replace />;
  return (
    <Suspense fallback={<Loading />}>
      <Show key={address} page={view.page} />
    </Suspense>
  );
}

const Gone = () => (
  <Screen title={t("title")}>
    <Empty title={t("gone")} action={linkTo("/campaigns")(t("back"))}>
      {t("goneText")}
    </Empty>
  </Screen>
);
