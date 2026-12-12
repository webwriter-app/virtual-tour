/**
 * Angles and positions of a virtual tour. A view and a hotspot on a panorama are given as yaw and pitch in degrees:
 * yaw 0 looks at the centre of the equirectangular image, positive yaw turns right, so yaw ±180 looks at its left and
 * right edge; pitch 0 is the horizon, +90 straight up. A hotspot on a static image is given as x and y in percent of
 * the image's width and height, measured from its top left corner to the centre of the marker.
 */

/** Where a camera looks: yaw and pitch in degrees, vertical field of view in degrees. */
export type View = { yaw: number; pitch: number; fov: number };

/** A point on the screen in CSS pixels, from the top left corner of the viewport. */
export type Point = { x: number; y: number };

export const DEFAULT_FOV = 75;
export const MIN_FOV = 20;
export const MAX_FOV = 120;

const RAD = Math.PI / 180;

/** Reads a number attribute: the number, or `fallback` for a missing, empty or non-finite value. */
export function readNumber(value: string | null | undefined, fallback: number): number {
    if (value === null || value === undefined || value.trim() === "") return fallback;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

/** Keeps `value` within `min` and `max`. */
export function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/** Turns a yaw into the range (-180, 180]. */
export function normalizeYaw(yaw: number): number {
    if (!Number.isFinite(yaw)) return 0;
    const turned = (((yaw % 360) + 540) % 360) - 180;
    return turned === -180 ? 180 : turned;
}

/** A view with every value in its range: yaw in (-180, 180], pitch within ±90, field of view within its limits. */
export function normalizeView(view: View): View {
    return {
        yaw: normalizeYaw(view.yaw),
        pitch: clamp(Number.isFinite(view.pitch) ? view.pitch : 0, -90, 90),
        fov: clamp(Number.isFinite(view.fov) ? view.fov : DEFAULT_FOV, MIN_FOV, MAX_FOV),
    };
}

/** Rounds to one decimal, the precision written to attributes; never gives -0. */
export function tenth(value: number): number {
    const rounded = Math.round(value * 10) / 10;
    return rounded === 0 ? 0 : rounded;
}

type Vector = [number, number, number];

/** The unit vector of a direction: x to the right of yaw 0, y up, z ahead. */
export function direction(yaw: number, pitch: number): Vector {
    const a = yaw * RAD;
    const b = pitch * RAD;
    return [Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)];
}

/** The camera's axes for a view: right, up and forward. */
export function basis(view: View): { right: Vector; up: Vector; forward: Vector } {
    const a = view.yaw * RAD;
    const b = view.pitch * RAD;
    return {
        right: [Math.cos(a), 0, -Math.sin(a)],
        up: [-Math.sin(b) * Math.sin(a), Math.cos(b), -Math.sin(b) * Math.cos(a)],
        forward: direction(view.yaw, view.pitch),
    };
}

const dot = (u: Vector, v: Vector): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

/**
 * Where a direction appears in a viewport of `width` × `height` pixels: the point, or null when it lies behind the
 * camera. A point outside the viewport is returned as well; the caller decides whether to show it.
 */
export function project(yaw: number, pitch: number, view: View, width: number, height: number): Point | null {
    const { right, up, forward } = basis(view);
    const d = direction(yaw, pitch);
    const depth = dot(d, forward);
    if (depth <= 1e-6 || width <= 0 || height <= 0) return null;
    const t = Math.tan((view.fov * RAD) / 2);
    const aspect = width / height;
    const nx = dot(d, right) / (depth * t * aspect);
    const ny = dot(d, up) / (depth * t);
    return { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height };
}

/** The direction under a point of the viewport, as yaw and pitch in degrees. */
export function unproject(point: Point, view: View, width: number, height: number): { yaw: number; pitch: number } {
    const { right, up, forward } = basis(view);
    const t = Math.tan((view.fov * RAD) / 2);
    const aspect = width / height;
    const nx = ((point.x / width) * 2 - 1) * t * aspect;
    const ny = (1 - (point.y / height) * 2) * t;
    const d: Vector = [0, 1, 2].map((i) => forward[i] + right[i] * nx + up[i] * ny) as Vector;
    const length = Math.hypot(d[0], d[1], d[2]);
    return {
        yaw: normalizeYaw(Math.atan2(d[0], d[2]) / RAD),
        pitch: clamp(Math.asin(clamp(d[1] / length, -1, 1)) / RAD, -90, 90),
    };
}

/** Where a direction lies on the flat equirectangular image, in percent of its width and height. */
export function flatPosition(yaw: number, pitch: number): Point {
    return { x: ((normalizeYaw(yaw) + 180) / 360) * 100, y: ((90 - clamp(pitch, -90, 90)) / 180) * 100 };
}

/** The direction at a point of the flat equirectangular image given in percent. */
export function fromFlatPosition(point: Point): { yaw: number; pitch: number } {
    return { yaw: normalizeYaw((clamp(point.x, 0, 100) / 100) * 360 - 180), pitch: 90 - (clamp(point.y, 0, 100) / 100) * 180 };
}

/**
 * The view after dragging by `dx`, `dy` pixels in a viewport `height` pixels high: the picture follows the pointer,
 * so dragging to the right turns the camera to the left.
 */
export function drag(view: View, dx: number, dy: number, height: number): View {
    const perPixel = height > 0 ? view.fov / height : 0;
    return normalizeView({ yaw: view.yaw - dx * perPixel, pitch: view.pitch + dy * perPixel, fov: view.fov });
}

/** The size of a box of `ratio` (width / height) that fits into `width` × `height`. */
export function fit(ratio: number, width: number, height: number): { width: number; height: number } {
    if (!(ratio > 0) || width <= 0 || height <= 0) return { width: 0, height: 0 };
    return width / height > ratio ? { width: height * ratio, height } : { width, height: width / ratio };
}

/** Whether an image of this size looks like an equirectangular panorama: about twice as wide as high. */
export function looksLikePanorama(width: number, height: number): boolean {
    return height > 0 && Math.abs(width / height - 2) < 0.05;
}
