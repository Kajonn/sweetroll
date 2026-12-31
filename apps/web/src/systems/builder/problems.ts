import { texts } from "../../i18n/texts.ts";

// The rules speak to programs. The things that people do wrong most often are
// said here in the words of the builder; the rest as the rules say it.

const t = texts("problems", {
  unknown: "Nothing here is called {name}.",
  function: "{name} is not known. The attributes of a character start with “fields.”",
  end: "The formula stops too early.",
  paren: "A closing parenthesis is missing.",
  place: "Something in the formula is out of place.",
  character: "{name} does not belong in a formula.",
  type: "The formula gives {given}, and {wanted} is needed.",
  number: "a number",
  text: "a text",
  boolean: "a yes or no",
  rollNumber: "A roll has to give a number.",
  diceElsewhere: "Only rolls can have dice.",
  missing: "It uses something that is not in the system any more.",
  homeless: "No sheet of the system has a place for this kind of item, so nobody can add it.",
  heavy: "The calculated attributes and checks of {name} take {steps} steps, and {most} are allowed.",
  cycle: "These calculated attributes read each other in a circle.",
});

const typeName = (type: string): string =>
  type === "number" || type === "text" || type === "boolean" ? t(type) : type;

const SAID: readonly [RegExp, (...parts: string[]) => string][] = [
  [/^unknown \w+ reference '(.+)'$/, (name = "") => t("unknown", { name })],
  [/^unknown identifier '(.+)'$/, (name = "") => t("function", { name })],
  [/^unexpected end of input$/, () => t("end")],
  [/^missing closing paren$/, () => t("paren")],
  [/^unexpected (?:trailing )?token$/, () => t("place")],
  [/^expected an argument after comma$/, () => t("end")],
  [/^unexpected character '(.+)'$/, (name = "") => t("character", { name })],
  [
    /^inferred type (\w+) does not match declared (\w+)$/,
    (given = "", wanted = "") => t("type", { given: typeName(given), wanted: typeName(wanted) }),
  ],
  [/^a roll expression must produce a number$/, () => t("rollNumber")],
  [/^dice expressions are only valid in roll contexts$/, () => t("diceElsewhere")],
  [/^No sheet slot in system version/, () => t("homeless")],
  [
    /^Computed fields and validations of "(.+)" need (\d+) evaluation steps; the limit is (\d+)/,
    (name = "", steps = "", most = "") => t("heavy", { name, steps, most }),
  ],
  [/dependency cycle/, () => t("cycle")],
];

export function sayProblem(message: string, code?: string): string {
  for (const [pattern, say] of SAID) {
    const match = pattern.exec(message);
    if (match) return say(...match.slice(1));
  }
  if (code === "missing_reference" && message.length < 40) return t("missing");
  const said = message.charAt(0).toLocaleUpperCase() + message.slice(1);
  return /[.!?]$/.test(said) ? said : `${said}.`;
}
