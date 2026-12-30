import { extensionRoutes } from "@sweetroll/contracts";
import {
  createExtension,
  listExtensions,
  previewExtension,
  publishExtension,
  readExtension,
  saveExtensionDraft,
} from "../features/extensions/extensions.ts";
import type { SystemServices } from "../features/systems/services.ts";
import { commandResult, found, splitCommand } from "./commands.ts";
import type { Mount } from "./router.ts";

const DEFAULT_PAGE = 25;

export function registerExtensionRoutes(mount: Mount, services: SystemServices): void {
  mount(extensionRoutes.listSystemExtensions, async ({ principal, params, query }) => {
    const page = { limit: query.limit ?? DEFAULT_PAGE, cursor: query.cursor };
    return found(await listExtensions(services, principal, params.systemId, page));
  });

  mount(extensionRoutes.createExtension, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await createExtension(services, principal, { ...params, ...input }, meta));
  });

  mount(extensionRoutes.readExtension, async ({ principal, params }) =>
    found(await readExtension(services, principal, params.extensionId)),
  );

  mount(extensionRoutes.saveExtensionDraft, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await saveExtensionDraft(services, principal, { ...params, ...input }, meta));
  });

  mount(extensionRoutes.previewExtensionDraft, async ({ principal, params, reply }) =>
    commandResult(reply, await previewExtension(services, principal, params.extensionId)),
  );

  mount(extensionRoutes.publishExtensionVersion, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    const publication = { releaseNotes: "", acknowledgeBreaking: false, ...input };
    return commandResult(
      reply,
      await publishExtension(services, principal, params.extensionId, publication, meta),
    );
  });
}
