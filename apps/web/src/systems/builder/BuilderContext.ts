import { createContext, useContext } from "react";
import type { NewPicture } from "../../pictures/PictureForm.tsx";
import type { SystemDocument } from "../document/types.ts";
import type { Finding } from "./places.ts";

/** What an extension adds to. */
export type ExtensionOf = {
  /** The system as its version has it, with formulas that no item of the extension can change. */
  readonly base: SystemDocument;
  readonly versionId: string;
  /** The versions that it can be made for. */
  readonly versions: readonly { readonly versionId: string; readonly semanticVersion: string }[];
  makeFor(versionId: string): void;
};

/** What every part of the builder needs to show the draft and to change it. */
export type Builder = {
  /** The system or the extension that is edited. */
  readonly id: string;
  /** Where the builder is; the address of an area follows it. */
  readonly home: string;
  /**
   * The draft. An extension has only items of its own; everything else in here
   * is what its system has, so that its formulas can speak of it.
   */
  readonly document: SystemDocument;
  readonly extension?: ExtensionOf | undefined;
  /** What is wrong with the draft as it was last saved. */
  readonly findings: readonly Finding[];
  /** Changes the draft. `about` names what someone types, so that undo takes back the whole word. */
  edit(change: (document: SystemDocument) => SystemDocument, about?: string): void;
  /** Gives an item a picture, or takes it away. The server keeps it with the draft, which is saved first. */
  setPicture(templateId: string, picture: NewPicture | undefined): Promise<void>;
};

const BuilderContext = createContext<Builder | undefined>(undefined);
export const BuilderProvider = BuilderContext.Provider;

export function useBuilder(): Builder {
  const builder = useContext(BuilderContext);
  if (builder === undefined) throw new Error("There is no BuilderProvider.");
  return builder;
}
