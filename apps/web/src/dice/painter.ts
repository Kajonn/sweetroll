import { tray } from "@sweetroll/rules/dice";
import type { Model, Models } from "./models.ts";
import { STEPS } from "./shapes.ts";
import { type Die, POSE } from "./simulation.ts";

// Draws dice as they are seen from above, with their shadows on whatever is
// below the canvas.

/** The part of the tray that is to be seen: its middle, and how far it goes from there. */
export type View = {
  readonly x: number;
  readonly y: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
};

export type Picture = {
  readonly dice: readonly Die[];
  /** Where each of them is. */
  readonly poses: Float32Array;
  readonly view: View;
  readonly color: Color;
  /** From 0 to 1. */
  readonly opacity: number;
};
export type Color = readonly [number, number, number];

export type Painter = {
  /** Draws them over each other, on an empty canvas. */
  paint(pictures: readonly Picture[]): void;
};

/** A die is not drawn larger than this, so that one alone does not fill the screen. */
const MOST_PIXELS_PER_UNIT = 80;
const SHARPEST = 2;

const DICE_VERTEX = `#version 300 es
layout(location = 0) in vec3 corner;
uniform vec4 turn;
uniform vec3 place;
uniform vec4 view;
uniform float size;
out vec3 at;
void main() {
  vec3 p = corner * size;
  p += 2.0 * cross(turn.xyz, cross(turn.xyz, p) + turn.w * p);
  at = p + place;
  gl_Position = vec4((at.xy - view.xy) * view.zw, 1.0 - (at.z + 1.0) / 8.0, 1.0);
}`;
// Each triangle is flat, so its slope tells how the light falls on it.
const DICE_FRAGMENT = `#version 300 es
precision highp float;
in vec3 at;
uniform vec3 color;
uniform float gloss;
uniform float opacity;
out vec4 paint;
const vec3 KEY = normalize(vec3(-5.0, 8.0, 15.0));
const vec3 RIM = normalize(vec3(8.0, -3.0, 10.0));
void main() {
  vec3 up = normalize(cross(dFdx(at), dFdy(at)));
  float light = 0.38 + 0.62 * max(dot(up, KEY), 0.0) + 0.2 * max(dot(up, RIM), 0.0);
  float glint = gloss * pow(max(dot(up, normalize(KEY + vec3(0.0, 0.0, 1.0))), 0.0), 40.0);
  vec3 lit = pow(color, vec3(2.2)) * light + glint;
  paint = vec4(pow(min(lit, 1.0), vec3(1.0 / 2.2)) * opacity, opacity);
}`;
const SHADOW_VERTEX = `#version 300 es
uniform vec3 place;
uniform vec4 view;
uniform float size;
out vec2 from;
void main() {
  from = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float high = max(place.z - 0.4, 0.0);
  vec2 at = place.xy + vec2(0.12, -0.16) * (1.0 + high) + from * size * (1.35 + 0.25 * high);
  gl_Position = vec4((at - view.xy) * view.zw, 0.0, 1.0);
}`;
const SHADOW_FRAGMENT = `#version 300 es
precision highp float;
in vec2 from;
uniform float strength;
out vec4 paint;
void main() {
  paint = vec4(0.0, 0.0, 0.0, strength * smoothstep(1.0, 0.35, length(from)));
}`;

/** Fails where the browser cannot draw this. */
export function createPainter(canvas: HTMLCanvasElement, models: Models): Painter {
  const gl = contextOf(canvas);
  const dice = program(gl, DICE_VERTEX, DICE_FRAGMENT);
  const shadows = program(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
  const shapes = new Map([...models].map(([sides, model]) => [sides, shapeOf(gl, model)] as const));
  gl.enable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  function paintOne({ dice: shown, poses, view, color, opacity }: Picture): void {
    const { clientWidth: width, clientHeight: height } = canvas;
    const scale = Math.min(width / 2 / view.halfWidth, height / 2 / view.halfHeight, MOST_PIXELS_PER_UNIT);
    const seen = [view.x, view.y, (scale * 2) / width, (scale * 2) / height] as const;
    const placed = shown.map(({ sides }, at) => ({
      shape: shapes.get(sides) as Shape,
      pose: poses.subarray(at * POSE, (at + 1) * POSE),
    }));

    gl.disable(gl.DEPTH_TEST);
    shadows.begin();
    gl.uniform4f(shadows.at("view"), ...seen);
    gl.bindVertexArray(null);
    for (const { shape, pose } of placed) {
      gl.uniform3f(shadows.at("place"), pose[0] ?? 0, pose[1] ?? 0, pose[2] ?? 0);
      gl.uniform1f(shadows.at("size"), shape.radius);
      gl.uniform1f(shadows.at("strength"), (0.5 * opacity) / (1 + 0.4 * (pose[2] ?? 0)));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    dice.begin();
    gl.uniform4f(dice.at("view"), ...seen);
    gl.uniform1f(dice.at("size"), tray.modelScale / STEPS);
    gl.uniform1f(dice.at("opacity"), opacity);
    const ink = isLight(color) ? 0.07 : 1;
    for (const { shape, pose } of placed) {
      gl.uniform3f(dice.at("place"), pose[0] ?? 0, pose[1] ?? 0, pose[2] ?? 0);
      gl.uniform4f(dice.at("turn"), pose[3] ?? 0, pose[4] ?? 0, pose[5] ?? 0, pose[6] ?? 1);
      gl.bindVertexArray(shape.corners);
      gl.uniform3f(dice.at("color"), ...color);
      gl.uniform1f(dice.at("gloss"), 0.25);
      gl.drawElements(gl.TRIANGLES, shape.body * 3, gl.UNSIGNED_SHORT, 0);
      gl.uniform3f(dice.at("color"), ink, ink, ink);
      gl.uniform1f(dice.at("gloss"), 0);
      gl.drawElements(gl.TRIANGLES, shape.ink * 3, gl.UNSIGNED_SHORT, shape.body * 6);
    }
  }

  return {
    paint(pictures) {
      const sharpness = Math.min(devicePixelRatio, SHARPEST);
      const width = Math.round(canvas.clientWidth * sharpness);
      const height = Math.round(canvas.clientHeight * sharpness);
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const picture of pictures) paintOne(picture);
    },
  };
}

function contextOf(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  if (context === null) throw new Error("This browser does not draw in three dimensions.");
  return context;
}

type Shape = {
  corners: WebGLVertexArrayObject;
  body: number;
  ink: number;
  /** How far the body of the die goes from its middle, as it lies in the tray. */
  radius: number;
};

function shapeOf(gl: WebGL2RenderingContext, model: Model): Shape {
  const corners = gl.createVertexArray();
  gl.bindVertexArray(corners);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, model.corners, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.SHORT, false, 8, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.triangles, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  let far = 0;
  for (let at = 0; at < model.corners.length; at += 4)
    far = Math.max(far, Math.hypot(...model.corners.subarray(at, at + 3)));
  return {
    corners,
    body: model.body,
    ink: model.triangles.length / 3 - model.body,
    radius: ((far * tray.modelScale) / STEPS) * 0.85,
  };
}

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const made = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (shader === null) throw new Error("The browser has no room for another drawing.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error("This browser cannot draw the dice.");
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    begin() {
      // biome-ignore lint/correctness/useHookAtTopLevel: this is of WebGL, not of React.
      gl.useProgram(made);
    },
    at(name: string) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(made, name));
      return places.get(name) ?? null;
    },
  };
}

/** From "#rrggbb". */
export function readColor(text: string): Color {
  const all = Number.parseInt(text.slice(1), 16);
  return [(all >> 16) / 255, ((all >> 8) & 255) / 255, (all & 255) / 255];
}

/** Dark numbers are easier to read on it than white ones. */
const isLight = ([red, green, blue]: Color): boolean =>
  0.2126 * red ** 2.2 + 0.7152 * green ** 2.2 + 0.0722 * blue ** 2.2 > 0.18;
