import { type RouteContract, systemRoutes } from "@sweetroll/contracts";
import { assessSystem } from "../features/systems/assess.ts";
import { createSystem } from "../features/systems/create.ts";
import { exportVersion } from "../features/systems/export.ts";
import { type ArtSource, downloadArt, readArt, setArt } from "../features/systems/images.ts";
import {
  datasetJson,
  datasetSummary,
  readReferenceData,
  readVersion,
  readVersions,
} from "../features/systems/library.ts";
import { publishSystem } from "../features/systems/publish.ts";
import { listOwnSystems } from "../features/systems/records.ts";
import type { SystemServices } from "../features/systems/services.ts";
import { changeSystem, deleteSystem, deprecateVersion } from "../features/systems/settings.ts";
import { listStarterTemplates } from "../features/systems/starter-templates.ts";
import {
  previewSystem,
  publicationJson,
  readWorkspace,
  saveSystemDraft,
  systemJson,
} from "../features/systems/workspace.ts";
import { runCommand } from "../kernel/command.ts";
import type { AssetVariant } from "../platform/asset-files.ts";
import { commandResult, found, splitCommand } from "./commands.ts";
import { HttpError } from "./errors.ts";
import type { Mount, RouteCall } from "./router.ts";

const DEFAULT_PAGE = 25;

export function registerSystemRoutes(mount: Mount, services: SystemServices): void {
  registerAuthoringRoutes(mount, services);
  registerSettingRoutes(mount, services);
  registerLibraryRoutes(mount, services);
  registerImageRoutes(mount, services);
}

function registerAuthoringRoutes(mount: Mount, services: SystemServices): void {
  const { kernel } = services;

  mount(systemRoutes.createSystem, async ({ principal, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    const source = "source" in input ? input.source : { kind: "blank" as const, name: input.name.trim() };
    return commandResult(reply, await createSystem(services, principal, source, meta));
  });

  mount(systemRoutes.validateSystem, async ({ body }) => assessSystem(body.document).assessment);

  mount(systemRoutes.readSystem, async ({ principal, params }) =>
    found(await readWorkspace(services, principal, params.systemId)),
  );

  mount(systemRoutes.saveSystemDraft, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(
      reply,
      await saveSystemDraft(services, principal, params.systemId, input.document, meta),
    );
  });

  mount(systemRoutes.previewSystemDraft, async ({ principal, params, reply }) =>
    commandResult(reply, await previewSystem(services, principal, params.systemId)),
  );

  mount(systemRoutes.publishSystemVersion, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    const publication = { releaseNotes: "", acknowledgeBreaking: false, ...input };
    const outcome = await publishSystem(services, principal, params.systemId, publication, meta);
    return publicationJson(commandResult(reply, outcome));
  });

  mount(systemRoutes.deprecateSystemVersion, async ({ principal, params, request, reply }) => {
    const { versionId } = params;
    const meta = { requestId: request.id };
    const outcome = await runCommand(kernel, deprecateVersion, principal, { versionId }, meta);
    return publicationJson(commandResult(reply, outcome));
  });
}

function registerSettingRoutes(mount: Mount, services: SystemServices): void {
  const { kernel } = services;

  mount(systemRoutes.setSystemSharing, async ({ principal, params, body, request, reply }) => {
    const command = { systemId: params.systemId, access: body.access };
    const outcome = await runCommand(kernel, changeSystem, principal, command, { requestId: request.id });
    const { systemId, access } = commandResult(reply, outcome);
    return { systemId, access };
  });

  mount(systemRoutes.updateSystem, async ({ principal, params, body, request, reply }) => {
    if (body.lifecycle === undefined && body.access === undefined) {
      throw new HttpError("bad_request", "Send a lifecycle, an access setting or both.");
    }
    const command = { systemId: params.systemId, ...body };
    const outcome = await runCommand(kernel, changeSystem, principal, command, { requestId: request.id });
    commandResult(reply, outcome);
    return { systemId: params.systemId, lifecycle: body.lifecycle ?? null, access: body.access ?? null };
  });

  mount(systemRoutes.deleteSystem, async ({ principal, params, request, reply }) => {
    const dropped: string[] = [];
    const meta = { requestId: request.id };
    const outcome = await runCommand(kernel, deleteSystem(dropped), principal, params, meta);
    const result = commandResult(reply, outcome);
    await services.assets.release(dropped);
    return result;
  });
}

function registerLibraryRoutes(mount: Mount, services: SystemServices): void {
  const { pool } = services;

  mount(systemRoutes.listSystems, async ({ principal, query }) => {
    const page = { limit: query.limit ?? DEFAULT_PAGE, cursor: query.cursor };
    const { systems, nextCursor } = await listOwnSystems(pool, principal.userId, page);
    return { systems: systems.map(systemJson), nextCursor };
  });

  mount(systemRoutes.listSystemVersions, async ({ principal, params }) => ({
    versions: found(await readVersions(services, principal, params.systemId)).map(publicationJson),
  }));

  mount(systemRoutes.readSystemVersion, async ({ principal, params }) => {
    const { version, document } = found(await readVersion(services, principal, params.versionId));
    return { ...publicationJson(version), document };
  });

  mount(systemRoutes.exportSystemVersion, async ({ principal, params, reply }) =>
    commandResult(reply, await exportVersion(services, principal, params.versionId)),
  );

  mount(systemRoutes.listStarterTemplates, async () => ({ templates: await listStarterTemplates(pool) }));

  mount(systemRoutes.listVersionReferenceData, async ({ principal, params }) => ({
    datasets: found(await readReferenceData(services, principal, params.versionId)).map(datasetSummary),
  }));

  mount(systemRoutes.readVersionReferenceDataset, async ({ principal, params }) => {
    const datasets = found(await readReferenceData(services, principal, params.versionId));
    return { dataset: datasetJson(found(datasets.find(({ id }) => id === params.datasetId))) };
  });
}

function registerImageRoutes(mount: Mount, services: SystemServices): void {
  mount(systemRoutes.readSystemItemImage, async ({ principal, params }) =>
    found(await readArt(services, principal, params)),
  );

  mount(systemRoutes.setSystemItemImage, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await setArt(services, principal, params, input, meta));
  });

  mount(systemRoutes.removeSystemItemImage, async ({ principal, params, body, request, reply }) => {
    const { meta } = splitCommand(body, request.id);
    return commandResult(reply, await setArt(services, principal, params, null, meta));
  });

  type Download = RouteContract & { success: { status: 200; binary: true } };
  function mountDownload<Contract extends Download>(
    contract: Contract,
    variant: AssetVariant,
    sourceOf: (params: Record<string, string>) => ArtSource,
  ) {
    const download = async ({ principal, params }: RouteCall<typeof systemRoutes.downloadSystemDraftImage>) =>
      found(await downloadArt(services, principal, sourceOf(params), params, variant));
    mount(contract, download as never);
  }

  const draft = (params: Record<string, string>): ArtSource => ({
    kind: "draft",
    systemId: params.systemId as string,
  });
  const version = (params: Record<string, string>): ArtSource => ({
    kind: "version",
    versionId: params.versionId as string,
  });
  mountDownload(systemRoutes.downloadSystemDraftImage, "image", draft);
  mountDownload(systemRoutes.downloadSystemDraftImageThumbnail, "thumbnail", draft);
  mountDownload(systemRoutes.downloadSystemVersionImage, "image", version);
  mountDownload(systemRoutes.downloadSystemVersionImageThumbnail, "thumbnail", version);
}
