/** Tag names and the reading of the tour's light DOM, shared by the three widgets. */

export const TOUR = "webwriter-virtual-tour";
export const SCENE = "webwriter-virtual-tour-scene";
export const HOTSPOT = "webwriter-virtual-tour-hotspot";

/** The scene types: an equirectangular 360° panorama or a flat picture. */
export type SceneType = "panorama" | "static";

/** A scene key or target: letters, digits, `-` and `_`. */
export const KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Reflects an optional string: an empty value removes the attribute. */
export const optionalString = {
    fromAttribute: (value: string | null): string => value ?? "",
    toAttribute: (value: string | null | undefined): string | null => (value ? String(value) : null),
};

/** Reflects an optional number: a missing, empty or non-finite value is undefined and removes the attribute. */
export const optionalNumber = {
    fromAttribute: (value: string | null): number | undefined => {
        if (value === null || value.trim() === "") return undefined;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : undefined;
    },
    toAttribute: (value: number | null | undefined): string | null =>
        typeof value === "number" && Number.isFinite(value) ? String(value) : null,
};

/** The direct children of `parent` with the tag `tag`. */
export function childrenOf<T extends Element>(parent: Element, tag: string): T[] {
    return [...parent.children].filter((child): child is T => child.localName === tag);
}

/** The scene's picture: the `img` of its first `picture` child, or a direct `img` child. */
export function sceneImage(scene: Element): HTMLImageElement | null {
    for (const child of scene.children) {
        if (child.localName === "img") return child as HTMLImageElement;
        if (child.localName === "picture") return child.querySelector("img");
    }
    return null;
}

/** The address the browser loads for an image: the chosen source of a `picture`, or the resolved `src`. */
export function imageSource(image: HTMLImageElement | null): string {
    if (!image) return "";
    if (!image.getAttribute("src")?.trim() && !image.getAttribute("srcset")?.trim()) return "";
    return image.currentSrc || image.src || "";
}

/** Whether an address can be read into a texture without CORS: an inline or same-origin address. */
export function readableWithoutCors(src: string): boolean {
    try {
        const url = new URL(src, document.baseURI);
        return url.protocol === "data:" || url.protocol === "blob:" || url.origin === location.origin;
    } catch {
        return false;
    }
}
