import {
  ExtensionDocumentV1Schema,
  ExtensionPackageV1Schema,
  ImageDescriptorSchema,
  SystemDocumentV1Schema,
  SystemExportV1Schema,
  SystemPackageV1Schema,
} from "@sweetroll/rules/schema";
import { CharacterViewV1Schema } from "@sweetroll/rules/documents";
import type { TObject, TSchema } from "@sinclair/typebox";

import * as edits from "./character-edits.ts";
import * as images from "./character-images.ts";
import * as rolls from "./character-rolls.ts";
import * as characters from "./characters.ts";
import { Diagnostic, ErrorResponse, ImageState } from "./common.ts";
import * as compositions from "./compositions.ts";
import * as displays from "./displays.ts";
import * as events from "./events.ts";
import * as extensions from "./extensions.ts";
import * as identity from "./identity.ts";
import * as physicalRolls from "./physical-rolls.ts";
import { apiRoutes, DEFAULT_BODY_LIMIT } from "./routes.ts";
import { publishedShape, type RouteAccess, type RouteContract } from "./route.ts";
import * as scenes from "./scenes.ts";
import * as systems from "./systems.ts";

/** Schemas that get a name in the document; every other schema is written where it is used. */
const COMPONENTS: Readonly<Record<string, TSchema>> = {
  Error: ErrorResponse,
  Diagnostic,
  Session: identity.Session,
  Preferences: identity.Preferences,
  PersonalTokens: identity.PersonalTokens,
  IssuedToken: identity.IssuedToken,
  System: systems.System,
  SystemPage: systems.SystemPage,
  Workspace: systems.Workspace,
  Assessment: systems.Assessment,
  Publication: systems.Publication,
  Preview: systems.Preview,
  VersionList: systems.VersionList,
  Sharing: systems.Sharing,
  SystemLifecycle: systems.SystemLifecycle,
  DeletedSystem: systems.DeletedSystem,
  StarterTemplates: systems.StarterTemplates,
  ReferenceDataList: systems.ReferenceDataList,
  ReferenceDataset: systems.ReferenceDataset,
  ImageState: ImageState,
  ImageDescriptor: ImageDescriptorSchema,
  SystemDocument: SystemDocumentV1Schema,
  SystemPackage: SystemPackageV1Schema,
  SystemExport: SystemExportV1Schema,
  Extension: extensions.Extension,
  ExtensionPage: extensions.ExtensionPage,
  ExtensionVersion: extensions.ExtensionVersion,
  ExtensionWorkspace: extensions.ExtensionWorkspace,
  ExtensionPreview: extensions.ExtensionPreview,
  ExtensionPublication: extensions.ExtensionPublication,
  ExtensionDocument: ExtensionDocumentV1Schema,
  ExtensionPackage: ExtensionPackageV1Schema,
  CreationVersions: characters.CreationVersions,
  CreationOptions: characters.CreationOptions,
  CharacterSummary: characters.CharacterSummary,
  CharacterPage: characters.CharacterPage,
  CharacterSheet: characters.CharacterSheet,
  CharacterMutation: characters.CharacterMutation,
  CharacterExport: characters.CharacterExport,
  EntryTemplates: edits.EntryTemplates,
  CharacterView: CharacterViewV1Schema,
  CharacterPlay: rolls.CharacterPlay,
  CharacterCommandResult: rolls.CharacterCommandResult,
  Roll: rolls.Roll,
  PushOptions: rolls.PushOptions,
  ApplicableRolls: rolls.ApplicableRolls,
  CharacterDecks: rolls.CharacterDecks,
  CharacterActivity: rolls.CharacterActivity,
  PortraitState: images.PortraitState,
  Composition: compositions.Composition,
  VersionChoice: compositions.VersionChoice,
  ExtensionChoice: compositions.ExtensionChoice,
  CompositionDescription: compositions.CompositionDescription,
  CompositionOptions: compositions.CompositionOptions,
  CharacterCompositionCheck: compositions.CharacterCompositionCheck,
  Change: events.Change,
  Scene: scenes.Scene,
  SceneState: scenes.SceneState,
  ShownScene: displays.ShownScene,
  DiceLaunch: physicalRolls.DiceLaunch,
  Settlement: physicalRolls.Settlement,
};

const ERRORS: Readonly<Record<string, string>> = {
  400: "Invalid request",
  401: "No valid session or token",
  403: "Not allowed, or the token lacks a scope",
  404: "Not found, or not yours to know about",
  409: "The state or a revision blocks the change",
  413: "Too large",
  422: "A package or value is invalid; details.diagnostics says why",
  429: "A request budget is spent; see Retry-After",
  500: "Unexpected failure",
  503: "Temporarily unavailable; see Retry-After",
};

const reference = (name: string) => ({ $ref: `#/components/schemas/${name}` });

/** Copies schemas as plain JSON, with named and recursive schemas as references. */
function schemaWriter() {
  const names = new Map<object, string>(Object.entries(COMPONENTS).map(([name, schema]) => [schema, name]));
  const recursive: Record<string, unknown> = {};

  function write(value: unknown, root = false): unknown {
    if (Array.isArray(value)) return value.map((item) => write(item));
    if (typeof value !== "object" || value === null) return value;
    const name = root ? undefined : names.get(value);
    if (name !== undefined) return reference(name);
    const shape = publishedShape(value);
    if (shape !== undefined) return write(shape);
    const { $id, $ref, ...rest } = value as Record<string, unknown>;
    if (typeof $ref === "string") return reference($ref);
    const copy = Object.fromEntries(Object.entries(rest).map(([key, inner]) => [key, write(inner)]));
    if (typeof $id !== "string") return copy;
    recursive[$id] = copy;
    return reference($id);
  }

  return {
    write,
    components(): Record<string, unknown> {
      const named = Object.entries(COMPONENTS).map(([name, schema]) => [name, write(schema, true)]);
      return { ...Object.fromEntries(named), ...recursive };
    },
  };
}

function security(access: RouteAccess) {
  if (access === "anyone") return { security: [] };
  if (access === "session") return { security: [{ sessionCookie: [] }] };
  if (access === "display") return { security: [{ displaySecret: [] }] };
  const scopes = access === "signed_in" ? {} : { "x-required-scopes": [access].flat() };
  return { security: [{ bearerAuth: [] }, { sessionCookie: [] }], ...scopes };
}

function parameters(
  place: "path" | "query",
  schema: TObject | undefined,
  write: (value: unknown) => unknown,
) {
  return Object.entries(schema?.properties ?? {}).map(([name, property]) => ({
    name,
    in: place,
    required: schema?.required?.includes(name) ?? false,
    schema: write(property),
  }));
}

function success(contract: RouteContract, write: (value: unknown) => unknown) {
  const { schema, binary, events, status } = contract.success;
  if (binary === true) {
    const bytes = { schema: { type: "string", format: "binary" } };
    return {
      description: "Image bytes; responses are private and never cached",
      content: { "image/png": bytes, "image/jpeg": bytes, "image/webp": bytes },
    };
  }
  if (events !== undefined) {
    return {
      description: "Server-sent events. x-events has the data of each kind of event.",
      content: { "text/event-stream": { schema: { type: "string" }, "x-events": write(events) } },
    };
  }
  if (schema === undefined) return { description: "Done" };
  return {
    description: status === 201 ? "Created" : "OK",
    content: { "application/json": { schema: write(schema) } },
  };
}

function operation(contract: RouteContract, write: (value: unknown) => unknown) {
  const all = [...parameters("path", contract.params, write), ...parameters("query", contract.query, write)];
  return {
    operationId: contract.id,
    description: contract.description,
    ...security(contract.access),
    ...(contract.bucket === undefined ? {} : { "x-rate-bucket": contract.bucket }),
    ...(all.length === 0 ? {} : { parameters: all }),
    ...(contract.body === undefined
      ? {}
      : {
          "x-max-body-bytes": contract.bodyLimit ?? DEFAULT_BODY_LIMIT,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: write(contract.body),
                ...(contract.example === undefined ? {} : { example: contract.example }),
              },
            },
          },
        }),
    responses: {
      [contract.success.status]: success(contract, write),
      ...Object.fromEntries(
        Object.keys(ERRORS).map((status) => [status, { $ref: `#/components/responses/${status}` }]),
      ),
    },
  };
}

export type OpenApiDocument = {
  paths: Record<string, Record<string, unknown>>;
  components: Record<"responses" | "securitySchemes" | "schemas", Record<string, unknown>>;
} & Record<string, unknown>;

/** The published API contract, generated from the route contracts. */
export function openApiDocument(): OpenApiDocument {
  const { write, components } = schemaWriter();
  const paths: Record<string, Record<string, unknown>> = {};
  for (const contract of apiRoutes) {
    paths[contract.path] = {
      ...paths[contract.path],
      [contract.method.toLowerCase()]: operation(contract, write),
    };
  }
  const error = { "application/json": { schema: reference("Error") } };
  return {
    openapi: "3.1.0",
    info: { title: "Sweetroll API", version: "1.0.0" },
    servers: [{ url: "/api/v1" }],
    paths,
    components: {
      responses: Object.fromEntries(
        Object.entries(ERRORS).map(([status, description]) => [status, { description, content: error }]),
      ),
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description:
            "Personal access token. An operation needs every scope in x-required-scopes; a write scope includes read for the same area.",
        },
        sessionCookie: { type: "apiKey", in: "cookie", name: "__Host-sweetroll_session" },
        displaySecret: { type: "apiKey", in: "header", name: "X-Display-Secret" },
      },
      schemas: components(),
    },
  };
}

export const openApiText = (): string => `${JSON.stringify(openApiDocument(), null, 1)}\n`;
