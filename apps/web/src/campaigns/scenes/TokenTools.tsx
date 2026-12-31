import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CopyPlus, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../design/Button.tsx";
import { RangeField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { List, Row } from "../../design/List.tsx";
import { Empty, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import type { Point } from "../../scenes/fog.ts";
import { Part, page } from "../../shell/pages.ts";
import styles from "./scenes.module.css";
import type { SceneToken } from "./scenes.ts";
import { type NewToken, nextLabel, type Seen } from "./tokens.ts";

const t = texts("tokenTools", {
  title: "Tokens",
  add: "Add",
  addOf: "Add a token",
  none: "No tokens yet",
  noneText: "People, monsters and things that you move on the map.",
  seen: "Players see it",
  covered: "Under the fog",
  gms: "Only GMs see it",
  move: "Tap the map where it should go, or move it in small steps.",
  left: "Move {label} left",
  right: "Move {label} right",
  up: "Move {label} up",
  down: "Move {label} down",
  duplicate: "Duplicate",
  duplicateOf: "Duplicate {label}",
  remove: "Remove",
  removeOf: "Remove {label}",
  place: "Place {label}",
  placeText: "Tap the map where it should stand. With the keyboard, use the arrows and Enter.",
  size: "Size",
  cancel: "Cancel",
});

const NEW_TOKEN = page(() => import("./TokenForm.tsx"));

const ARROWS = [
  { way: "left", icon: ArrowLeft, by: { x: -1, y: 0 } },
  { way: "up", icon: ArrowUp, by: { x: 0, y: -1 } },
  { way: "down", icon: ArrowDown, by: { x: 0, y: 1 } },
  { way: "right", icon: ArrowRight, by: { x: 1, y: 0 } },
] as const;
const STEP = 0.02;
const NORMAL_SIZE = 0.08;

/** The tokens of a scene in words, to add, move and remove them. */
export default function TokenTools({
  tokens,
  chosen,
  onChoose,
  placing,
  onSize,
  onStopPlacing,
  onPlace,
  onStep,
  onRemove,
  disabled,
}: {
  tokens: readonly (SceneToken & { seen: Seen })[];
  chosen: string | undefined;
  onChoose: (tokenId: string) => void;
  /** The token for which the map is asked now. */
  placing: NewToken | undefined;
  onSize: (size: number) => void;
  onStopPlacing: () => void;
  onPlace: (token: NewToken) => void;
  onStep: (tokenId: string, by: Point) => void;
  onRemove: (token: SceneToken) => void;
  disabled: boolean;
}) {
  const [adding, setAdding] = useState(false);
  if (placing)
    return (
      <Section title={t("place", { label: placing.label })}>
        <p>{t("placeText")}</p>
        <RangeField
          label={t("size")}
          min={2}
          max={40}
          value={Math.round(placing.size * 100)}
          onChange={(event) => onSize(Number(event.target.value) / 100)}
        />
        <Group>
          <Button icon={X} onClick={onStopPlacing}>
            {t("cancel")}
          </Button>
        </Group>
      </Section>
    );
  return (
    <Section
      title={t("title")}
      aside={
        <Button icon={Plus} aria-label={t("addOf")} disabled={disabled} onClick={() => setAdding(true)}>
          {t("add")}
        </Button>
      }
    >
      {tokens.length === 0 && <Empty title={t("none")}>{t("noneText")}</Empty>}
      {tokens.length > 0 && (
        <List label={t("title")}>
          {tokens.map((token) => (
            <TokenRow
              key={token.tokenId}
              token={token}
              open={token.tokenId === chosen}
              onOpen={() => onChoose(token.tokenId)}
              onStep={(by) => onStep(token.tokenId, by)}
              onDuplicate={() => {
                const { visible, imageFileId, size } = token;
                const taken = tokens.map(({ label }) => label);
                onPlace({ label: nextLabel(token.label, taken), visible, imageFileId, size });
              }}
              onRemove={() => onRemove(token)}
              disabled={disabled}
            />
          ))}
        </List>
      )}
      <Part
        page={NEW_TOKEN}
        open={adding}
        onClose={() => setAdding(false)}
        onReady={(token) => {
          setAdding(false);
          onPlace({ ...token, size: NORMAL_SIZE });
        }}
      />
    </Section>
  );
}

function TokenRow({
  token: { label, seen },
  open,
  onOpen,
  onStep,
  onDuplicate,
  onRemove,
  disabled,
}: {
  token: SceneToken & { seen: Seen };
  open: boolean;
  onOpen: () => void;
  onStep: (by: Point) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  disabled: boolean;
}) {
  return (
    <Row
      title={label}
      detail={t(seen)}
      open={(content, className) => (
        <button type="button" className={className} aria-expanded={open} onClick={onOpen}>
          {content}
        </button>
      )}
    >
      {open && (
        <div className={styles.controls}>
          <p>{t("move")}</p>
          <div className={styles.arrows}>
            {ARROWS.map(({ way, icon, by }) => (
              <IconButton
                key={way}
                look="plain"
                icon={icon}
                label={t(way, { label })}
                disabled={disabled}
                onClick={() => onStep({ x: by.x * STEP, y: by.y * STEP })}
              />
            ))}
          </div>
          <Group>
            <Button
              icon={CopyPlus}
              aria-label={t("duplicateOf", { label })}
              disabled={disabled}
              onClick={onDuplicate}
            >
              {t("duplicate")}
            </Button>
            <Button
              look="quiet"
              icon={Trash2}
              aria-label={t("removeOf", { label })}
              disabled={disabled}
              onClick={onRemove}
            >
              {t("remove")}
            </Button>
          </Group>
        </div>
      )}
    </Row>
  );
}
