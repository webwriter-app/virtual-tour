import { checkFileSize } from "@webwriter/widget/messages/shared";
import { html, css, nothing, svg, type PropertyValues } from "lit";
import { LitElementWw, type OptionDeclaration } from "@webwriter/lit";
import { str } from "@lit/localize";
import { localizer } from "@webwriter/lit/localize";
import { Permissions } from "@webwriter/lit/permissions";
import { transaction } from "@webwriter/widget/transaction";
import { customElement, property, query, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";

import { localizeOptions } from "../model/localize-options.js";
import {
    HOTSPOT,
    KEY_PATTERN,
    SCENE,
    childrenOf,
    imageSource,
    optionalNumber,
    optionalString,
    readableWithoutCors,
    sceneImage,
    type SceneType,
} from "../model/elements.js";
import {
    DEFAULT_FOV,
    MAX_FOV,
    MIN_FOV,
    clamp,
    drag,
    fit,
    flatPosition,
    fromFlatPosition,
    looksLikePanorama,
    normalizeView,
    project,
    tenth,
    unproject,
    type Point,
    type View,
} from "../model/geometry.js";
import { PanoramaRenderer } from "../model/panorama-renderer.js";
// Types only: each widget is its own module, and the tour reads its children's attributes, so it works before they
// are defined.
import type { WebwriterVirtualTourScene } from "./webwriter-virtual-tour-scene.js";
import type { WebwriterVirtualTourHotspot } from "./webwriter-virtual-tour-hotspot.js";

/** A hotspot's place: yaw and pitch on a panorama, x and y in percent on a static picture. */
type Place = { yaw: number; pitch: number } | { x: number; y: number };

/** A place as the attributes give it: any of the four may be missing. */
type Attributes = Partial<{ yaw: number; pitch: number; x: number; y: number }>;

const keyOf = (scene: Element): string => scene.getAttribute("scene-key") ?? "";
const labelOf = (element: Element): string => (element.getAttribute("label") ?? "").trim();
const targetOf = (hotspot: Element): string => hotspot.getAttribute("target") ?? "";
const typeOf = (scene: Element | null): SceneType => (scene?.getAttribute("type") === "static" ? "static" : "panorama");
const numberOf = (element: Element, name: string): number | undefined => optionalNumber.fromAttribute(element.getAttribute(name));
const hotspotsOf = (scene: Element | null): WebwriterVirtualTourHotspot[] => (scene ? childrenOf<WebwriterVirtualTourHotspot>(scene, HOTSPOT) : []);
const placeOf = (hotspot: Element): Attributes => ({
    yaw: numberOf(hotspot, "yaw"),
    pitch: numberOf(hotspot, "pitch"),
    x: numberOf(hotspot, "x"),
    y: numberOf(hotspot, "y"),
});

const arrow = svg`<path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
const info = svg`<path d="M12 11v6M12 7.5v.01" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>`;

/**
 * A virtual tour: scenes with 360° panoramas or static pictures, connected by hotspots. Readers look around by
 * dragging, with the arrow keys or the zoom buttons, go from scene to scene through hotspots and open the content
 * of the others in a dialog. A list view offers every scene and hotspot as plain buttons.
 *
 * Children: only `webwriter-virtual-tour-scene` elements. In edit mode authors add scenes from image files, place
 * hotspots by clicking into the picture, drag them to move them and set the start view and start scene.
 *
 * Everything works offline: the widget loads no code and no data, only the pictures the document names, and draws
 * panoramas with its own WebGL 2 shader. Without WebGL a panorama is shown flat, as the whole image.
 *
 * @slot - The tour's `webwriter-virtual-tour-scene` elements.
 * @fires ww-scene-change - After the tour went to another scene; `detail.sceneKey` is its `scene-key`.
 * @part base - The tour's frame.
 * @part toolbar - The bar with Back, the scene's name, zoom, list view and full screen.
 * @part edit-toolbar - Edit mode only: the bar with the scene picker and the authoring actions.
 * @part viewport - The picture with the hotspot markers.
 * @part marker - A hotspot's button on the picture.
 * @part list - The list view.
 * @cssprop --virtual-tour-aspect-ratio - Width to height of the picture area. Default `16 / 9`.
 * @cssprop --virtual-tour-accent - Color of the markers and focus rings. Default `#1a73e8`.
 */
@customElement("webwriter-virtual-tour")
export class WebwriterVirtualTour extends LitElementWw {
    localize = localizer(this, localizeOptions);
    msg = this.localize.msg;
    #permissions = new Permissions(this);

    /** The `scene-key` of the scene the tour starts with. Empty or unknown: the first scene. */
    @property({ type: String, attribute: "start-scene", reflect: true, converter: optionalString })
    accessor startScene = "";

    /** Plain-text name of the tour, read by screen readers. Empty: "Virtual tour". */
    @property({ type: String, reflect: true, converter: optionalString })
    accessor label = "";

    /** Show every hotspot's label next to its marker. Without it a label shows when the marker is pointed at or focused. */
    @property({ type: Boolean, attribute: "show-labels", reflect: true })
    accessor showLabels = false;

    @state() private accessor current: WebwriterVirtualTourScene | null = null;
    @state() private accessor view: View = { yaw: 0, pitch: 0, fov: DEFAULT_FOV };
    @state() private accessor history: WebwriterVirtualTourScene[] = [];
    @state() private accessor listMode = false;
    @state() private accessor placing = false;
    @state() private accessor size = { width: 0, height: 0 };
    @state() private accessor imageRatio = 0;
    @state() private accessor mode: "webgl" | "flat" = "flat";
    @state() private accessor announcement = "";
    @state() private accessor importError = "";
    #fileRequest = 0;
    @state() private accessor selected: WebwriterVirtualTourHotspot | null = null;
    @state() private accessor moving: { hotspot: WebwriterVirtualTourHotspot; place: Place } | null = null;
    @state() private accessor revision = 0;

    @query(".viewport") private accessor viewport: HTMLElement | null;
    @query("canvas") private accessor canvas: HTMLCanvasElement | null;
    @query("input[type=file]") private accessor fileInput: HTMLInputElement | null;

    /** The renderer, null without WebGL 2, undefined until it is first needed. */
    #renderer: PanoramaRenderer | null | undefined = undefined;
    #wantedSource = "";
    #loadedSource = "";
    #loads = 0;
    #observer = new MutationObserver(() => this.revision++);
    #resizeObserver = new ResizeObserver(() => this.#measure());
    #observedViewport: HTMLElement | null = null;
    #pointers = new Map<number, Point>();
    #gesture: { start: Point; moved: boolean; view: View; distance: number } | null = null;
    #markerDrag: { hotspot: WebwriterVirtualTourHotspot; pointer: number; start: Point; moved: boolean } | null = null;
    #suppressClick = false;
    #optionsSignature = "";
    #onFullscreen = () => this.requestUpdate();
    #onImageLoad = () => this.revision++;

    static styles = css`
        :host {
            display: block;
            --accent: var(--virtual-tour-accent, #1a73e8);
        }
        :host([hidden]) {
            display: none;
        }
        :host(:fullscreen) {
            overflow: auto;
            padding: 1rem;
            background: Canvas;
        }
        :host(:fullscreen) .viewport {
            aspect-ratio: auto;
            block-size: 75vh;
            max-block-size: none;
        }
        .tour {
            display: flex;
            flex-direction: column;
            gap: 0.5rem;
        }
        .bar,
        .edit-bar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 0.375rem;
        }
        .edit-bar {
            padding: 0.375rem;
            border: 1px dashed #8a8f98;
            border-radius: 0.5rem;
        }
        .title {
            flex: 1;
            min-inline-size: 8rem;
            font-weight: 600;
        }
        button,
        select {
            font: inherit;
            font-size: 0.9375rem;
            min-block-size: 2.25rem;
            padding: 0.25rem 0.625rem;
            border: 1px solid #8a8f98;
            border-radius: 0.375rem;
            color: CanvasText;
            background: Canvas;
            cursor: pointer;
        }
        button[aria-pressed="true"] {
            color: Canvas;
            background: var(--accent);
            border-color: var(--accent);
        }
        button:disabled {
            cursor: default;
            opacity: 0.5;
        }
        button:focus-visible,
        select:focus-visible,
        .viewport:focus-visible {
            outline: 3px solid var(--accent);
            outline-offset: 2px;
        }
        [hidden] {
            display: none !important;
        }
        .viewport {
            position: relative;
            aspect-ratio: var(--virtual-tour-aspect-ratio, 16 / 9);
            max-block-size: 80vh;
            overflow: hidden;
            border-radius: 0.5rem;
            background: #1b1d21;
            touch-action: none;
            user-select: none;
            cursor: grab;
        }
        .viewport.static,
        .viewport.flat {
            cursor: default;
        }
        .viewport.placing {
            cursor: crosshair;
        }
        canvas,
        .picture {
            position: absolute;
            inset: 0;
            inline-size: 100%;
            block-size: 100%;
        }
        .picture {
            object-fit: contain;
            pointer-events: none;
        }
        .empty {
            position: absolute;
            inset: 0;
            display: grid;
            place-items: center;
            margin: 0;
            padding: 1rem;
            color: #f1f3f4;
            text-align: center;
        }
        .marker {
            position: absolute;
            display: flex;
            align-items: center;
            gap: 0.375rem;
            min-block-size: 0;
            padding: 0;
            border: none;
            background: none;
            transform: translate(-1.25rem, -50%);
            touch-action: none;
        }
        .marker .icon {
            display: grid;
            place-items: center;
            inline-size: 2.5rem;
            block-size: 2.5rem;
            border: 2px solid #fff;
            border-radius: 50%;
            color: #fff;
            background: var(--accent);
            box-shadow: 0 1px 4px rgb(0 0 0 / 0.5);
        }
        .marker .icon svg {
            inline-size: 1.5rem;
            block-size: 1.5rem;
        }
        .marker.selected .icon {
            outline: 3px solid #fbbc04;
            outline-offset: 2px;
        }
        .marker:focus-visible {
            outline: none;
        }
        .marker:focus-visible .icon {
            outline: 3px solid #fff;
            outline-offset: 2px;
            box-shadow: 0 0 0 6px var(--accent);
        }
        .caption {
            max-inline-size: 14rem;
            padding: 0.125rem 0.5rem;
            border-radius: 0.25rem;
            color: #fff;
            background: rgb(0 0 0 / 0.75);
            font-size: 0.875rem;
            line-height: 1.3;
            text-align: start;
        }
        /* Without show-labels the caption is only visually hidden, so that it still names the button. */
        .tour:not(.labels) .marker:not(:hover, :focus-visible) .caption {
            position: absolute;
            inline-size: 1px;
            block-size: 1px;
            overflow: hidden;
            clip-path: inset(50%);
            white-space: nowrap;
        }
        .editing .marker {
            cursor: move;
        }
        .hint {
            margin: 0;
            font-size: 0.875rem;
        }
        .list {
            padding: 0.75rem 1rem;
            border: 1px solid #c4c8ce;
            border-radius: 0.5rem;
        }
        .list ul {
            display: flex;
            flex-wrap: wrap;
            gap: 0.375rem;
            margin: 0.25rem 0 0.75rem;
            padding: 0;
            list-style: none;
        }
        .list p {
            margin: 0.25rem 0;
        }
        .list button[aria-current="true"] {
            font-weight: 600;
            border-width: 2px;
            border-color: var(--accent);
        }
        .visually-hidden {
            position: absolute;
            inline-size: 1px;
            block-size: 1px;
            overflow: hidden;
            clip-path: inset(50%);
            white-space: nowrap;
        }
        @media print {
            .bar,
            .edit-bar,
            .hint,
            canvas,
            .marker {
                display: none !important;
            }
            .viewport {
                background: none;
                break-inside: avoid;
            }
            .picture {
                display: block !important;
            }
            .list {
                display: block !important;
                border: none;
                padding: 0;
            }
            .list button {
                border: none;
                padding: 0;
            }
        }
    `;

    /** The scenes in document order. */
    get scenes(): WebwriterVirtualTourScene[] {
        return childrenOf<WebwriterVirtualTourScene>(this, SCENE);
    }

    /** The scene shown now, or null in an empty tour. */
    get currentScene(): WebwriterVirtualTourScene | null {
        return this.current;
    }

    /** The current view of a panorama: yaw, pitch and vertical field of view in degrees. */
    get currentView(): View {
        return { ...this.view };
    }

    set currentView(view: View) {
        this.view = normalizeView(view);
    }

    /** How the current scene is drawn: `webgl` for a panorama turned in 3D, `flat` for a picture shown as it is. */
    get renderMode(): "webgl" | "flat" {
        return this.current && typeOf(this.current) === "panorama" ? this.mode : "flat";
    }

    /** Goes to the scene with this `scene-key`. Returns false if there is none. */
    goTo(sceneKey: string): boolean {
        const scene = sceneKey ? this.scenes.find((candidate) => keyOf(candidate) === sceneKey) : undefined;
        if (!scene) return false;
        this.#go(scene, true);
        return true;
    }

    /** Goes back to the scene shown before. Returns false at the start of the tour. */
    back(): boolean {
        const history = [...this.history];
        let previous = history.pop();
        while (previous && !previous.isConnected) previous = history.pop();
        this.history = history;
        if (!previous) return false;
        this.#go(previous, false);
        return true;
    }

    get options() {
        return {
            label: {
                type: "text" as const,
                label: { _: "Name of the tour", de: "Name der Tour" },
                description: { _: "Read by screen readers.", de: "Wird von Screenreadern vorgelesen." },
            },
            startScene: {
                type: "select" as const,
                label: { _: "Start scene", de: "Startszene" },
                options: [
                    { value: "", label: { _: "First scene", de: "Erste Szene" } },
                    ...this.scenes.filter((scene) => keyOf(scene)).map((scene) => ({ value: keyOf(scene), label: { _: labelOf(scene) || keyOf(scene) } })),
                ],
            },
            showLabels: { type: "checkbox" as const, label: { _: "Always show hotspot labels", de: "Hotspot-Beschriftungen immer zeigen" } },
            addScenes: {
                type: "file" as const, accept: "image/*", multiple: true,
                label: { _: "Add scenes from images", de: "Szenen aus Bildern hinzufügen" },
            },
        };
    }

    /**
     * Prepares an edit that adds a scene for each image after the last scene: an image about twice as wide as high becomes a 360°
     * panorama, any other a static picture. The image is stored in the document as a data URL.
     */
    async addScenes(files: File[]) {
        const created: WebwriterVirtualTourScene[] = [];
        const document = this.ownerDocument;
        const keys = new Set(this.scenes.map(keyOf));
        for (const file of files) {
            if (!file.type.startsWith("image/")) continue;
            await checkFileSize(this, file, 8);
            const source = await new Promise<string>((done, fail) => {
                const reader = new FileReader();
                reader.onload = () => done(String(reader.result));
                reader.onerror = reader.onabort = () => fail(reader.error);
                reader.readAsDataURL(file);
            }).catch(() => "");
            const image = document.createElement("img");
            image.src = source;
            image.alt = "";
            const decoded = source && await image.decode().then(() => true, () => false);
            if (!decoded || image.naturalWidth * image.naturalHeight > 64_000_000) {
                throw new Error(this.msg("Choose a readable image of at most 64 megapixels.", { id: "image-file-limit" }));
            }
            const panorama = file.type !== "image/svg+xml" && looksLikePanorama(image.naturalWidth, image.naturalHeight);
            const scene = document.createElement(SCENE) as WebwriterVirtualTourScene;
            const key = uniqueKey(keys);
            keys.add(key);
            scene.setAttribute("scene-key", key);
            const name = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 120);
            if (name) scene.setAttribute("label", name);
            if (!panorama) scene.setAttribute("type", "static");
            const picture = document.createElement("picture");
            picture.append(image);
            scene.append(picture, document.createElement("p"));
            created.push(scene);
        }
        if (!created.length) return;
        return () => {
            this.append(...created);
            this.#go(created[0], false);
        };
    }

    connectedCallback(): void {
        super.connectedCallback();
        this.#observer.observe(this, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["scene-key", "label", "type", "yaw", "pitch", "fov", "x", "y", "target", "src", "srcset", "alt", "contenteditable"],
        });
        this.addEventListener("load", this.#onImageLoad, true);
        document.addEventListener("fullscreenchange", this.#onFullscreen);
        for (const tag of [SCENE, HOTSPOT]) void customElements.whenDefined(tag).then(() => this.revision++);
        this.revision++;
    }

    disconnectedCallback(): void {
        this.#fileRequest++;
        super.disconnectedCallback();
        this.#observer.disconnect();
        this.#resizeObserver.disconnect();
        this.#observedViewport = null;
        this.removeEventListener("load", this.#onImageLoad, true);
        document.removeEventListener("fullscreenchange", this.#onFullscreen);
        this.#renderer?.dispose();
        this.#renderer = undefined;
        this.#loadedSource = "";
        this.#wantedSource = "";
        this.mode = "flat";
    }

    protected willUpdate(changed: PropertyValues): void {
        super.willUpdate(changed);
        const scenes = this.scenes;
        if (!this.current || !scenes.includes(this.current)) {
            const start = scenes.find((scene) => this.startScene && keyOf(scene) === this.startScene) ?? scenes[0] ?? null;
            this.current = start;
            this.history = this.history.filter((scene) => scenes.includes(scene));
            if (start) this.view = startView(start);
        }
        if (this.selected && (!this.selected.isConnected || this.selected.parentElement !== this.current)) this.selected = null;
        if (!this.#permissions.editing) {
            this.placing = false;
            this.selected = null;
        }
        const wanted = this.current && typeOf(this.current) === "panorama" ? imageSource(sceneImage(this.current)) : "";
        if (wanted !== this.#wantedSource) {
            this.#wantedSource = wanted;
            if (wanted !== this.#loadedSource) this.mode = "flat";
            else if (wanted) this.mode = "webgl";
        }
    }

    protected updated(changed: PropertyValues): void {
        super.updated(changed);
        // Only defined children have these members; an own property set before the upgrade would hide them.
        for (const scene of this.scenes) if (scene.matches(":defined")) scene.active = scene === this.current;
        for (const hotspot of hotspotsOf(this.current)) if (hotspot.matches(":defined")) hotspot.selected = hotspot === this.selected;
        const viewport = this.viewport;
        if (viewport !== this.#observedViewport) {
            this.#resizeObserver.disconnect();
            if (viewport) this.#resizeObserver.observe(viewport);
            this.#observedViewport = viewport;
        }
        if (this.#wantedSource && this.#wantedSource !== this.#loadedSource) void this.#loadPanorama(this.#wantedSource);
        if (this.renderMode === "webgl") this.#renderer?.draw(this.view);
        if (this.#permissions.editing) {
            this.#ensureKeys();
            this.#announceOptions();
        }
    }

    /** Edit mode: tells the editor to read the declarations again when the scenes' keys, labels or types change. */
    #announceOptions(): void {
        const scenes = this.scenes;
        const signature = JSON.stringify(scenes.map((scene) => [keyOf(scene), labelOf(scene), typeOf(scene)]));
        if (signature === this.#optionsSignature) return;
        this.#optionsSignature = signature;
        for (const element of [this, ...scenes, ...scenes.flatMap(hotspotsOf)]) element.dispatchEvent(new Event("optionschange", { bubbles: true }));
    }

    /** Edit mode: gives scenes without a valid, unique key one, so that hotspots and the start scene can name them. */
    #ensureKeys(): void {
        const seen = new Set<string>();
        const missing: WebwriterVirtualTourScene[] = [];
        for (const scene of this.scenes) {
            const key = scene.getAttribute("scene-key") ?? "";
            if (KEY_PATTERN.test(key) && !seen.has(key)) seen.add(key);
            else missing.push(scene);
        }
        if (!missing.length) return;
        transaction(this, () => {
            for (const scene of missing) {
                const key = uniqueKey(seen);
                seen.add(key);
                scene.setAttribute("scene-key", key);
            }
        });
    }

    async #loadPanorama(source: string): Promise<void> {
        const load = ++this.#loads;
        this.#loadedSource = source;
        const canvas = this.canvas;
        if (this.#renderer === undefined && canvas) this.#renderer = PanoramaRenderer.create(canvas);
        const renderer = this.#renderer;
        if (!renderer) return;
        const image = new Image();
        if (!readableWithoutCors(source)) image.crossOrigin = "anonymous";
        image.src = source;
        try {
            await image.decode();
        } catch {
            return;
        }
        if (load !== this.#loads || !this.isConnected) return;
        try {
            renderer.setImage(image);
        } catch {
            return;
        }
        if (this.#wantedSource === source) this.mode = "webgl";
        this.requestUpdate();
    }

    #measure(): void {
        const viewport = this.viewport;
        if (!viewport) return;
        const width = viewport.clientWidth;
        const height = viewport.clientHeight;
        if (width !== this.size.width || height !== this.size.height) this.size = { width, height };
        const canvas = this.canvas;
        if (canvas) {
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            const w = Math.max(1, Math.round(width * ratio));
            const h = Math.max(1, Math.round(height * ratio));
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
                if (this.renderMode === "webgl") this.#renderer?.draw(this.view);
            }
        }
    }

    #go(scene: WebwriterVirtualTourScene, remember: boolean, focus = false): void {
        if (remember && this.current && this.current !== scene) this.history = [...this.history, this.current];
        this.current = scene;
        this.view = startView(scene);
        this.placing = false;
        this.selected = null;
        const name = this.#sceneName(scene);
        this.announcement = this.msg(str`Scene: ${name}`);
        this.dispatchEvent(new CustomEvent("ww-scene-change", { bubbles: true, composed: true, detail: { sceneKey: keyOf(scene) } }));
        if (focus) void this.updateComplete.then(() => this.viewport?.focus({ preventScroll: true }));
    }

    #sceneName(scene: WebwriterVirtualTourScene): string {
        const number = this.scenes.indexOf(scene) + 1;
        return labelOf(scene) || this.msg(str`Scene ${number}`);
    }

    #hotspotLabel(hotspot: WebwriterVirtualTourHotspot): string {
        const own = labelOf(hotspot);
        if (own) return own;
        const target = this.#targetOf(hotspot);
        if (target) {
            const name = this.#sceneName(target);
            return this.msg(str`Go to ${name}`);
        }
        return this.msg("Hotspot");
    }

    #targetOf(hotspot: WebwriterVirtualTourHotspot): WebwriterVirtualTourScene | null {
        const target = targetOf(hotspot);
        return target ? (this.scenes.find((scene) => keyOf(scene) === target) ?? null) : null;
    }

    /** What a hotspot does when it is activated: go to its target or open its dialog. */
    #activate(hotspot: WebwriterVirtualTourHotspot): void {
        if (targetOf(hotspot)) {
            const target = this.#targetOf(hotspot);
            if (target) this.#go(target, true, true);
            return;
        }
        if (typeof hotspot.open === "function") hotspot.open();
    }

    /** The picture's box in the viewport, for static pictures and flat panoramas. */
    #pictureBox(): { left: number; top: number; width: number; height: number } {
        const { width, height } = this.size;
        const box = fit(this.imageRatio, width, height);
        return { left: (width - box.width) / 2, top: (height - box.height) / 2, width: box.width, height: box.height };
    }

    /** Where a place appears in the viewport, or null if it is not visible. */
    #pointOf(place: Attributes): Point | null {
        const scene = this.current;
        if (!scene) return null;
        const type = typeOf(scene);
        if (type === "static" || this.renderMode === "flat") {
            let percent: Point | null = null;
            if (type === "static") {
                if (typeof place.x === "number" && typeof place.y === "number") percent = { x: clamp(place.x, 0, 100), y: clamp(place.y, 0, 100) };
            } else if (typeof place.yaw === "number") percent = flatPosition(place.yaw, place.pitch ?? 0);
            if (!percent || !(this.imageRatio > 0)) return null;
            const box = this.#pictureBox();
            return { x: box.left + (percent.x / 100) * box.width, y: box.top + (percent.y / 100) * box.height };
        }
        if (typeof place.yaw !== "number") return null;
        const { width, height } = this.size;
        const point = project(place.yaw, place.pitch ?? 0, this.view, width, height);
        if (!point || point.x < 0 || point.x > width || point.y < 0 || point.y > height) return null;
        return point;
    }

    /** The place under a point of the viewport, or null outside the picture. */
    #placeAt(point: Point): Place | null {
        const scene = this.current;
        if (!scene) return null;
        const type = typeOf(scene);
        if (type === "static" || this.renderMode === "flat") {
            const box = this.#pictureBox();
            if (!(box.width > 0)) return null;
            const x = ((point.x - box.left) / box.width) * 100;
            const y = ((point.y - box.top) / box.height) * 100;
            if (x < 0 || x > 100 || y < 0 || y > 100) return null;
            return type === "static" ? { x, y } : fromFlatPosition({ x, y });
        }
        const { width, height } = this.size;
        if (!(width > 0 && height > 0)) return null;
        return unproject(point, this.view, width, height);
    }

    #local(event: PointerEvent | MouseEvent): Point {
        const rect = this.viewport?.getBoundingClientRect();
        return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
    }

    #writePlace(hotspot: WebwriterVirtualTourHotspot, place: Place): void {
        transaction(hotspot, () => {
            if ("x" in place) {
                hotspot.setAttribute("x", String(tenth(clamp(place.x, 0, 100))));
                hotspot.setAttribute("y", String(tenth(clamp(place.y, 0, 100))));
            } else {
                hotspot.setAttribute("yaw", String(tenth(place.yaw)));
                hotspot.setAttribute("pitch", String(tenth(place.pitch)));
            }
        });
    }

    /** Edit mode: adds a hotspot at a place of the current scene. */
    #addHotspot(place: Place): void {
        const scene = this.current;
        if (!scene) return;
        const hotspot = this.ownerDocument.createElement(HOTSPOT) as WebwriterVirtualTourHotspot;
        hotspot.setAttribute("label", this.msg("New hotspot"));
        if ("x" in place) {
            hotspot.setAttribute("x", String(tenth(place.x)));
            hotspot.setAttribute("y", String(tenth(place.y)));
        } else {
            hotspot.setAttribute("yaw", String(tenth(place.yaw)));
            hotspot.setAttribute("pitch", String(tenth(place.pitch)));
        }
        hotspot.append(this.ownerDocument.createElement("p"));
        transaction(this, () => scene.append(hotspot));
        this.placing = false;
        this.selected = hotspot;
        this.announcement = this.msg("Hotspot added.");
    }

    #select(hotspot: WebwriterVirtualTourHotspot): void {
        this.selected = hotspot;
        hotspot.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }

    #onPointerDown = (event: PointerEvent): void => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        const origin = event.composedPath()[0];
        if (origin instanceof Element && origin.closest(".marker")) return;
        capture(this.viewport, event.pointerId);
        this.#pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const points = [...this.#pointers.values()];
        const distance = points.length === 2 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0;
        this.#gesture = { start: { x: event.clientX, y: event.clientY }, moved: points.length > 1, view: this.view, distance };
    };

    #onPointerMove = (event: PointerEvent): void => {
        const previous = this.#pointers.get(event.pointerId);
        const gesture = this.#gesture;
        if (!previous || !gesture) return;
        this.#pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (Math.hypot(event.clientX - gesture.start.x, event.clientY - gesture.start.y) > 4) gesture.moved = true;
        if (this.renderMode !== "webgl") return;
        const points = [...this.#pointers.values()];
        if (points.length === 2 && gesture.distance > 0) {
            const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
            this.view = normalizeView({ ...this.view, fov: (gesture.view.fov * gesture.distance) / Math.max(1, distance) });
            return;
        }
        if (points.length === 1) this.view = drag(this.view, event.clientX - previous.x, event.clientY - previous.y, this.size.height);
    };

    #onPointerUp = (event: PointerEvent): void => {
        if (!this.#pointers.delete(event.pointerId)) return;
        const gesture = this.#gesture;
        if (this.#pointers.size === 0) this.#gesture = null;
        if (event.type !== "pointerup" || !gesture || gesture.moved || !this.placing) return;
        const place = this.#placeAt(this.#local(event));
        if (place) this.#addHotspot(place);
    };

    #onWheel = (event: WheelEvent): void => {
        if (this.renderMode !== "webgl") return;
        event.preventDefault();
        this.view = normalizeView({ ...this.view, fov: this.view.fov + clamp(event.deltaY, -100, 100) * 0.05 });
    };

    #onKeyDown = (event: KeyboardEvent): void => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === "Escape" && this.placing) {
            this.placing = false;
            event.preventDefault();
            return;
        }
        if (this.renderMode !== "webgl" || event.composedPath()[0] !== this.viewport) return;
        const step = event.shiftKey ? 15 : 5;
        const view = { ...this.view };
        switch (event.key) {
            case "ArrowLeft":
                view.yaw -= step;
                break;
            case "ArrowRight":
                view.yaw += step;
                break;
            case "ArrowUp":
                view.pitch += step;
                break;
            case "ArrowDown":
                view.pitch -= step;
                break;
            case "+":
            case "=":
                view.fov -= 5;
                break;
            case "-":
            case "_":
                view.fov += 5;
                break;
            case "Home":
                if (this.current) Object.assign(view, startView(this.current));
                break;
            default:
                return;
        }
        event.preventDefault();
        this.view = normalizeView(view);
    };

    #onMarkerPointerDown(event: PointerEvent, hotspot: WebwriterVirtualTourHotspot): void {
        if (!this.#permissions.editing || (event.pointerType === "mouse" && event.button !== 0)) return;
        event.preventDefault();
        capture(event.currentTarget as HTMLElement, event.pointerId);
        this.#markerDrag = { hotspot, pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, moved: false };
    }

    #onMarkerPointerMove(event: PointerEvent): void {
        const marker = this.#markerDrag;
        if (!marker || marker.pointer !== event.pointerId) return;
        if (!marker.moved && Math.hypot(event.clientX - marker.start.x, event.clientY - marker.start.y) < 4) return;
        marker.moved = true;
        const place = this.#placeAt(this.#local(event));
        if (place) this.moving = { hotspot: marker.hotspot, place };
    }

    #onMarkerPointerUp(event: PointerEvent): void {
        const marker = this.#markerDrag;
        if (!marker || marker.pointer !== event.pointerId) return;
        this.#markerDrag = null;
        const moving = this.moving;
        this.moving = null;
        if (marker.moved) {
            // The click that may follow the drag only ends it; a drag without a click must not swallow the next one.
            this.#suppressClick = true;
            setTimeout(() => (this.#suppressClick = false));
            if (moving && event.type === "pointerup" && marker.hotspot.isConnected) this.#writePlace(marker.hotspot, moving.place);
        }
    }

    #onMarkerClick(hotspot: WebwriterVirtualTourHotspot): void {
        if (this.#suppressClick) {
            this.#suppressClick = false;
            return;
        }
        if (this.#permissions.editing) this.#select(hotspot);
        else this.#activate(hotspot);
    }

    #onMarkerKeyDown(event: KeyboardEvent, hotspot: WebwriterVirtualTourHotspot): void {
        if (!this.#permissions.editing || event.ctrlKey || event.metaKey || event.altKey) return;
        const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? 5 : 1;
        const place = placeOf(hotspot);
        if (typeOf(this.current) === "static") {
            this.#writePlace(hotspot, { x: (place.x ?? 50) + move[0] * step, y: (place.y ?? 50) + move[1] * step });
        } else {
            const yaw = normalizeView({ yaw: (place.yaw ?? 0) + move[0] * step, pitch: 0, fov: DEFAULT_FOV }).yaw;
            this.#writePlace(hotspot, { yaw, pitch: clamp((place.pitch ?? 0) - move[1] * step, -90, 90) });
        }
    }

    #zoom(delta: number): void {
        this.view = normalizeView({ ...this.view, fov: this.view.fov + delta });
    }

    #toggleFullscreen(): void {
        if (document.fullscreenElement === this) void document.exitFullscreen().catch(() => {});
        else void this.requestFullscreen?.().catch(() => {});
    }

    #setStartView(): void {
        const scene = this.current;
        if (!scene || typeOf(scene) !== "panorama") return;
        const view = this.view;
        transaction(scene, () => {
            scene.setAttribute("yaw", String(tenth(view.yaw)));
            scene.setAttribute("pitch", String(tenth(view.pitch)));
            scene.setAttribute("fov", String(Math.round(view.fov)));
        });
        this.announcement = this.msg("Start view saved.");
    }

    #setStartScene(): void {
        const key = this.current ? keyOf(this.current) : "";
        if (key) transaction(this, () => this.setAttribute("start-scene", key));
    }

    #pickScene(event: Event): void {
        const index = Number((event.target as HTMLSelectElement).value);
        const scene = this.scenes[index];
        if (scene) this.#go(scene, false);
    }

    async #onFiles(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const files = [...(input.files ?? [])];
        input.value = "";
        const request = ++this.#fileRequest;
        this.importError = "";
        const original = this.innerHTML;
        try {
            const apply = await this.addScenes(files);
            if (apply && request === this.#fileRequest && this.isConnected && this.#permissions.editing && this.innerHTML === original) {
                transaction(this, apply);
            }
        } catch (error) {
            if (request === this.#fileRequest) this.importError = (error as Error).message;
        }
    }

    #renderMarker(hotspot: WebwriterVirtualTourHotspot) {
        const place: Attributes = this.moving?.hotspot === hotspot ? this.moving.place : placeOf(hotspot);
        const point = this.#pointOf(place);
        if (!point) return nothing;
        const go = Boolean(targetOf(hotspot));
        const editing = this.#permissions.editing;
        return html`<button
            type="button"
            class="marker ${go ? "go" : "info"} ${hotspot === this.selected ? "selected" : ""}"
            part="marker"
            style=${styleMap({ left: `${point.x}px`, top: `${point.y}px` })}
            aria-haspopup=${go || editing ? nothing : "dialog"}
            aria-pressed=${editing ? String(hotspot === this.selected) : nothing}
            @click=${() => this.#onMarkerClick(hotspot)}
            @pointerdown=${(event: PointerEvent) => this.#onMarkerPointerDown(event, hotspot)}
            @pointermove=${(event: PointerEvent) => this.#onMarkerPointerMove(event)}
            @pointerup=${(event: PointerEvent) => this.#onMarkerPointerUp(event)}
            @pointercancel=${(event: PointerEvent) => this.#onMarkerPointerUp(event)}
            @keydown=${(event: KeyboardEvent) => this.#onMarkerKeyDown(event, hotspot)}
        >
            <span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">${go ? arrow : info}</svg></span>
            <span class="caption">${this.#hotspotLabel(hotspot)}</span>
        </button>`;
    }

    #renderList(scene: WebwriterVirtualTourScene | null) {
        const scenes = this.scenes;
        const alt = (scene && sceneImage(scene)?.getAttribute("alt")?.trim()) || "";
        const hotspots = hotspotsOf(scene);
        return html`<div class="list" part="list" ?hidden=${!this.listMode}>
            <nav aria-label=${this.msg("Scenes")}>
                <p><strong>${this.msg("Scenes")}</strong></p>
                <ul>
                    ${scenes.map(
                        (candidate) =>
                            html`<li>
                                <button type="button" aria-current=${candidate === scene ? "true" : nothing} @click=${() => candidate !== scene && this.#go(candidate, true)}>
                                    ${this.#sceneName(candidate)}
                                </button>
                            </li>`,
                    )}
                </ul>
            </nav>
            ${scene
                ? html`<section aria-label=${this.msg("Hotspots in this scene")}>
                      <p><strong>${this.#sceneName(scene)}</strong>${alt ? html`: ${alt}` : nothing}</p>
                      ${hotspots.length
                          ? html`<ul>
                                ${hotspots.map(
                                    (hotspot) =>
                                        html`<li>
                                            <button type="button" aria-haspopup=${targetOf(hotspot) ? nothing : "dialog"} @click=${() => this.#activate(hotspot)}>
                                                ${this.#hotspotLabel(hotspot)}
                                            </button>
                                        </li>`,
                                )}
                            </ul>`
                          : html`<p>${this.msg("This scene has no hotspots.")}</p>`}
                  </section>`
                : nothing}
        </div>`;
    }

    #renderEditBar(scene: WebwriterVirtualTourScene | null) {
        const scenes = this.scenes;
        const startKnown = Boolean(this.startScene) && scenes.some((candidate) => keyOf(candidate) === this.startScene);
        const isStart = Boolean(scene && (startKnown ? keyOf(scene) === this.startScene : scene === scenes[0]));
        return html`<div class="edit-bar" part="edit-toolbar" contenteditable="false">
                <label>
                    ${this.msg("Scene")}
                    <select @change=${this.#pickScene} ?disabled=${!scenes.length}>
                        ${scenes.map((candidate, index) => html`<option value=${index} ?selected=${candidate === scene}>${this.#sceneName(candidate)}</option>`)}
                    </select>
                </label>
                <button type="button" @click=${() => this.fileInput?.click()}>${this.msg("Add scenes from images…")}</button>
                <input type="file" accept="image/*" multiple hidden @change=${this.#onFiles} />
                ${this.importError ? html`<span role="alert">${this.importError}</span>` : nothing}
                <button type="button" aria-pressed=${String(this.placing)} ?disabled=${!scene || !imageSource(sceneImage(scene))} @click=${() => (this.placing = !this.placing)}>
                    ${this.msg("Add hotspot")}
                </button>
                <button type="button" ?disabled=${this.renderMode !== "webgl"} @click=${this.#setStartView}>
                    ${this.msg("Use this view as start view")}
                </button>
                <button type="button" ?disabled=${!scene || isStart} @click=${this.#setStartScene}>${this.msg("Make start scene")}</button>
            </div>
            ${this.placing ? html`<p class="hint" role="status">${this.msg("Click into the picture to place the hotspot. Escape cancels.")}</p>` : nothing}`;
    }

    render() {
        const editing = this.#permissions.editing;
        const scene = this.current;
        const image = scene ? sceneImage(scene) : null;
        const source = imageSource(image);
        const panorama = Boolean(scene) && typeOf(scene) === "panorama";
        const mode = this.renderMode;
        const alt = image?.getAttribute("alt")?.trim() ?? "";
        const fullscreen = document.fullscreenEnabled;
        let empty = "";
        if (!scene) empty = editing ? this.msg("Add scenes from images to start the tour.") : this.msg("This tour has no scenes yet.");
        else if (!source) empty = editing ? this.msg("Add a picture to this scene below.") : this.msg("This scene has no picture.");
        return html`<section
            class="tour ${this.showLabels ? "labels" : ""} ${editing ? "editing" : ""}"
            part="base"
            aria-label=${this.label.trim() || this.msg("Virtual tour")}
            aria-roledescription=${this.msg("virtual tour")}
        >
            ${editing ? this.#renderEditBar(scene) : nothing}
            <div class="bar" part="toolbar" contenteditable="false">
                <button type="button" ?hidden=${!this.history.length} @click=${() => this.back()}>← ${this.msg("Back")}</button>
                <span class="title" part="title">${scene ? this.#sceneName(scene) : ""}</span>
                ${mode === "webgl" && !this.listMode
                    ? html`<button type="button" aria-label=${this.msg("Zoom out")} title=${this.msg("Zoom out")} ?disabled=${this.view.fov >= MAX_FOV} @click=${() => this.#zoom(10)}>−</button>
                          <button type="button" aria-label=${this.msg("Zoom in")} title=${this.msg("Zoom in")} ?disabled=${this.view.fov <= MIN_FOV} @click=${() => this.#zoom(-10)}>+</button>`
                    : nothing}
                <button type="button" aria-pressed=${String(this.listMode)} @click=${() => (this.listMode = !this.listMode)}>${this.msg("List view")}</button>
                ${fullscreen
                    ? html`<button type="button" aria-pressed=${String(document.fullscreenElement === this)} @click=${this.#toggleFullscreen}>${this.msg("Full screen")}</button>`
                    : nothing}
            </div>
            <div
                class="viewport ${mode} ${panorama ? "" : "static"} ${this.placing ? "placing" : ""}"
                part="viewport"
                contenteditable="false"
                tabindex=${scene ? "0" : "-1"}
                role="group"
                ?hidden=${this.listMode}
                aria-roledescription=${panorama ? this.msg("360° panorama") : this.msg("picture")}
                aria-label=${alt || (scene ? this.#sceneName(scene) : this.msg("Virtual tour"))}
                aria-describedby=${mode === "webgl" ? "help" : nothing}
                @pointerdown=${this.#onPointerDown}
                @pointermove=${this.#onPointerMove}
                @pointerup=${this.#onPointerUp}
                @pointercancel=${this.#onPointerUp}
                @wheel=${this.#onWheel}
                @keydown=${this.#onKeyDown}
            >
                <canvas ?hidden=${mode !== "webgl"} aria-hidden="true"></canvas>
                <img
                    class="picture"
                    alt=""
                    src=${source || nothing}
                    ?hidden=${mode === "webgl" || !source}
                    @load=${(event: Event) => {
                        const image = event.target as HTMLImageElement;
                        this.imageRatio = image.naturalHeight ? image.naturalWidth / image.naturalHeight : 0;
                    }}
                />
                ${empty ? html`<p class="empty">${empty}</p>` : nothing}
                ${scene && source ? repeat(hotspotsOf(scene), (hotspot) => hotspot, (hotspot) => this.#renderMarker(hotspot)) : nothing}
            </div>
            ${this.#renderList(scene)}
            <p id="help" class="visually-hidden">${this.msg("Drag or use the arrow keys to look around, plus and minus to zoom.")}</p>
            <div class="visually-hidden" aria-live="polite">${this.announcement}</div>
            <slot></slot>
        </section>`;
    }
}

/** The view a scene opens with. */
function startView(scene: WebwriterVirtualTourScene): View {
    return normalizeView({ yaw: numberOf(scene, "yaw") ?? 0, pitch: numberOf(scene, "pitch") ?? 0, fov: numberOf(scene, "fov") ?? DEFAULT_FOV });
}

/** Captures a pointer; a pointer that is no longer active cannot be captured, which is no error here. */
function capture(element: Element | null, pointer: number): void {
    try {
        element?.setPointerCapture(pointer);
    } catch {
        // The pointer went up before the capture.
    }
}

/** The first `scene-N` key that is not taken. */
function uniqueKey(taken: Set<string>): string {
    let index = taken.size + 1;
    while (taken.has(`scene-${index}`)) index++;
    return `scene-${index}`;
}

declare global {
    interface HTMLElementTagNameMap {
        "webwriter-virtual-tour": WebwriterVirtualTour;
    }
}
