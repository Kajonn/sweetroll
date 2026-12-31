import { Type } from "@sinclair/typebox";

// Length limits and scalar shapes shared by every part of a system document.

export const LABEL_MAX_LENGTH = 120;
export const LONG_TEXT_MAX_LENGTH = 2_000;
export const TEXT_MAX_LENGTH = 10_000;

export const LabelSchema = Type.String({ maxLength: LABEL_MAX_LENGTH });
export const TextSchema = Type.String({ maxLength: TEXT_MAX_LENGTH });
export const DocumentScalarValueSchema = Type.Union([TextSchema, Type.Number(), Type.Boolean(), Type.Null()]);
