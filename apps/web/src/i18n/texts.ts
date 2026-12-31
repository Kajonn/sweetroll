// The words of the interface. A feature declares its own texts in English, so
// they load with the feature; another language is a catalog that replaces them.

type Plural = { readonly one: string; readonly other: string };
type Message = string | Plural;
export type Texts = Readonly<Record<string, Message>>;
/** Texts by the name of their feature. */
export type Catalog = Readonly<Record<string, Texts>>;

type NamesIn<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? Name | NamesIn<Rest>
  : never;
type Values<Text extends Message> = Text extends string
  ? { readonly [Name in NamesIn<Text>]: string | number }
  : { readonly count: number } & {
      readonly [Name in Exclude<NamesIn<Text extends Plural ? Text["other"] : never>, "count">]:
        | string
        | number;
    };
type Arguments<Text extends Message> = keyof Values<Text> extends never ? [] : [values: Values<Text>];

export type Translate<Own extends Texts> = <Key extends keyof Own & string>(
  key: Key,
  ...values: Arguments<Own[Key]>
) => string;

let locale = "en";
let catalog: Catalog = {};
let numbers = new Intl.NumberFormat(locale);
let plurals = new Intl.PluralRules(locale);

/** Takes effect for what is drawn afterwards, so it is called before the app starts. */
export function setLanguage(next: string, translated: Catalog = {}): void {
  locale = next;
  catalog = translated;
  numbers = new Intl.NumberFormat(next);
  plurals = new Intl.PluralRules(next);
}

export const currentLocale = (): string => locale;
export const formatNumber = (value: number): string => numbers.format(value);

export function formatTime(at: string | Date, options?: Intl.DateTimeFormatOptions): string {
  const chosen = options ?? { dateStyle: "medium", timeStyle: "short" };
  return new Intl.DateTimeFormat(locale, chosen).format(new Date(at));
}

export function texts<const Own extends Texts>(feature: string, english: Own): Translate<Own> {
  return (key, ...given) => {
    const values = (given[0] ?? {}) as Readonly<Record<string, string | number>>;
    const message = catalog[feature]?.[key] ?? (english[key] as Message);
    return pick(message, values.count).replaceAll(/\{(\w+)\}/g, (whole, name: string) => {
      const value = values[name];
      if (value === undefined) return whole;
      return typeof value === "number" ? formatNumber(value) : value;
    });
  };
}

function pick(message: Message, count: string | number | undefined): string {
  if (typeof message === "string") return message;
  const rule = plurals.select(Number(count));
  return (message as Readonly<Record<string, string>>)[rule] ?? message.other;
}
