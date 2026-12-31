import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { classes } from "../design/classes.ts";
import { initials } from "../design/initials.ts";
import { texts } from "../i18n/texts.ts";
import { type Dab, drawFog, drawPainted, type FogStroke } from "./fog.ts";
import styles from "./SceneMap.module.css";
import { type View, WHOLE } from "./view.ts";

// How a scene looks: its picture, and on it the fog and the tokens. The same for
// GMs, in the small and in the large, and on a display.

const t = texts("sceneMap", { broken: "The picture could not be loaded." });

/** The longer side of what the fog is drawn on. It has soft edges anyway. */
const FOG_PIXELS = 1024;

type Frame = Omit<ComponentProps<"div">, "children" | "ref" | "className"> & { ref?: Ref<HTMLDivElement> };

/** A map that is as large as its room allows, with everything on it at its place. */
export function SceneMap({
  picture,
  description,
  room,
  view = WHOLE,
  fog,
  painted,
  layer,
  controls,
  children,
  ...frame
}: Frame & {
  /** The address of the picture. */
  picture: string;
  description: string;
  room: "preview" | "editor" | "display";
  view?: View;
  fog?: readonly FogStroke[];
  /** What a GM painted, to reveal or conceal it next. */
  painted?: readonly (readonly Dab[])[];
  /** The map itself, which is larger than its frame when someone looks closer. */
  layer?: Ref<HTMLDivElement>;
  /** Buttons that stay in a corner of the frame. */
  controls?: ReactNode;
  children?: ReactNode;
}) {
  // Known with the picture: nothing stands on a map that is not there yet.
  const [ratio, setRatio] = useState<number>();
  const [broken, setBroken] = useState(false);
  const { zoom, x, y } = view;
  return (
    <div
      {...frame}
      className={classes(styles.frame, styles[room])}
      style={{ "--ratio": ratio } as CSSProperties}
    >
      <div
        ref={layer}
        className={styles.layer}
        style={
          {
            transform: `translate(${-x * zoom * 100}%, ${-y * zoom * 100}%) scale(${zoom})`,
            "--zoom": zoom,
          } as CSSProperties
        }
      >
        <img
          className={styles.picture}
          src={picture}
          alt={description}
          draggable={false}
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
            setRatio(naturalWidth / naturalHeight);
            setBroken(false);
          }}
          onError={() => setBroken(true)}
        />
        {ratio !== undefined && (
          <>
            {fog && <Drawn className={styles.fog} ratio={ratio} draw={drawFog} what={fog} />}
            {painted && painted.length > 0 && (
              <Drawn className={styles.painted} ratio={ratio} draw={drawPainted} what={painted} />
            )}
            {children}
          </>
        )}
      </div>
      {broken && <p className={styles.broken}>{t("broken")}</p>}
      {controls && (
        // What happens on them is not meant for the map under them.
        // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps events from the map.
        <div className={styles.controls} onPointerDown={stop} onKeyDown={stop}>
          {controls}
        </div>
      )}
    </div>
  );
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** Draws something again when it changed. */
function Drawn<What>({
  className,
  ratio,
  draw,
  what,
}: {
  className: string | undefined;
  ratio: number;
  draw: (canvas: HTMLCanvasElement, what: What) => void;
  what: What;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a canvas of another size is empty again.
  useEffect(() => {
    if (canvas.current) draw(canvas.current, what);
  }, [draw, what, ratio]);
  return (
    <canvas
      ref={canvas}
      className={className}
      width={Math.max(1, Math.round(FOG_PIXELS * Math.min(1, ratio)))}
      height={Math.max(1, Math.round(FOG_PIXELS / Math.max(1, ratio)))}
    />
  );
}

export type TokenPlace = { readonly x: number; readonly y: number; readonly size: number };

/** Where something stands on the map: its middle, and how wide it is as a part of the map. */
export const placed = ({ x, y, size }: TokenPlace): CSSProperties => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
  width: `${size * 100}%`,
});

/** What a token looks like. `unseen`: nobody but the GMs sees it. */
export const tokenLook = ({ unseen = false, chosen = false }: { unseen?: boolean; chosen?: boolean } = {}) =>
  classes(styles.token, unseen && styles.unseen, chosen && styles.chosen);

/** The picture of a token, or the first letters of its name, with the name under it. */
export function TokenFace({ label, picture }: { label: string; picture: string | null | undefined }) {
  return (
    <>
      <span className={styles.face} aria-hidden>
        {picture ? <img src={picture} alt="" draggable={false} /> : <span>{initials(label)}</span>}
      </span>
      <span className={styles.label}>{label}</span>
    </>
  );
}

/** The tokens of a map that nobody moves here. */
export function Tokens({
  label,
  tokens,
}: {
  label: string;
  tokens: readonly (TokenPlace & {
    tokenId: string;
    label: string;
    picture: string | null | undefined;
    unseen?: boolean;
  })[];
}) {
  return (
    <ul className={styles.tokens} aria-label={label}>
      {tokens.map((token) => (
        <li key={token.tokenId} className={tokenLook(token)} style={placed(token)}>
          <TokenFace label={token.label} picture={token.picture} />
        </li>
      ))}
    </ul>
  );
}
