/** A table to put load on: a GM, three players and the characters they share. */
import { openPerson, type Person, read, type Server } from "../parity/accounts.ts";
import { command, expectStatus } from "./requests.ts";

const PLAYERS = 3;
const SCOPES = ["campaigns:read", "campaigns:write", "characters:read", "characters:write"];

export type Table = {
  readonly path: string;
  /** The GM comes first. */
  readonly people: readonly [Person, ...Person[]];
  readonly sheets: { readonly path: string; revision: number }[];
};

export const numbers = (count: number) => Array.from({ length: count }, (_, index) => index);

export async function openTable(server: Server, systemVersionId: string, sheetCount: number): Promise<Table> {
  const people = (await Promise.all(
    numbers(1 + PLAYERS).map(() => openPerson(server, SCOPES)),
  )) as unknown as Table["people"];
  const [{ call: gm }, ...players] = people;
  const campaign = { systemVersionId, title: "Load", ...command() };
  const created = await expectStatus(201, gm("POST", "/campaigns", campaign));
  const campaignId = read(created, "campaignId");
  const path = `/campaigns/${campaignId}`;
  const send = async (wanted: number, below: string, body: object) => {
    const expectedCampaignRevision = read(await expectStatus(200, gm("GET", path)), "revision");
    return expectStatus(
      wanted,
      gm("POST", path + below, { ...body, expectedCampaignRevision, ...command() }),
    );
  };
  for (const { call } of players) {
    const token = read(await send(201, "/invitations", { intendedRole: "player" }), "token");
    const review = await expectStatus(200, call("POST", "/invitations/review", { token }));
    const acceptance = {
      campaignId,
      token,
      expectedInvitationRevision: read(review, "invitationRevision"),
      reviewedAccessRevision: read(review, "accessRevision"),
      ...command(),
    };
    await expectStatus(200, call("POST", "/invitations/accept", acceptance));
  }
  const { members } = (await expectStatus(200, gm("GET", `${path}/members`))) as {
    members: { userId: string }[];
  };
  const controllerUserIds = members.map(({ userId }) => userId);
  const sheets = [];
  for (const index of numbers(sheetCount)) {
    const sheet = { name: `Sheet ${index}`, entityDefinitionId: "character" };
    const made = await send(201, "/characters", sheet);
    const characterId = read(made, "characterId");
    const expectedCharacterRevision = read(made, "revision");
    const assigned = { controllerUserIds, expectedCharacterRevision };
    const revision = Number(read(await send(200, `/characters/${characterId}/assign`, assigned), "revision"));
    sheets.push({ path: `/characters/${characterId}`, revision });
  }
  return { path, people, sheets };
}
