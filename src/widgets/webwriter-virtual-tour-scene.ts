import { html, css, type PropertyValues } from "lit";
import { widgetInternals, LitElementWw, type OptionDeclaration } from "@webwriter/lit";
import { localizer } from "@webwriter/lit/localize";
import { Permissions } from "@webwriter/lit/permissions";
import { customElement, property } from "lit/decorators.js";

import "./scene-content.css";
import { localizeOptions } from "../model/localize-options.js";
import { HOTSPOT, childrenOf, optionalNumber, optionalString, sceneImage, type SceneType } from "../model/elements.js";
import type { WebwriterVirtualTourHotspot } from "./webwriter-virtual-tour-hotspot.js";

/**
 * One place of a `webwriter-virtual-tour`, used only as its direct child. It holds, in this order, a `picture`
 * with the scene's image, optional text that the tour shows below the image, and its
 * `webwriter-virtual-tour-hotspot` children.
 *
 * A `panorama` scene shows an equirectangular 360° image (twice as wide as high) that readers turn around in;
 * `yaw`, `pitch` and `fov` set the view it opens with. A `static` scene shows the picture as it is.
 *
 * @slot - The scene's `picture`, then flow content describing the scene, then its hotspots.
 */
@customElement("webwriter-virtual-tour-scene")
export class WebwriterVirtualTourScene extends LitElementWw {
    localize = localizer(this, localizeOptions);
    msg = this.localize.msg;
    #permissions = new Permissions(this);
    #internals = widgetInternals(this);

    /** Unique key of the scene in its tour, made of letters, digits, `-` and `_`; `start-scene` and hotspot targets refer to it. */
    @property({ type: String, attribute: "scene-key", reflect: true, converter: optionalString })
    accessor sceneKey = "";

    /** Plain-text name of the scene, shown above the picture and in the scene list. */
    @property({ type: String, reflect: true, converter: optionalString })
    accessor label = "";

    /** `panorama` (default): an equirectangular 360° image; `static`: a flat picture. */
    @property({ type: String, reflect: true, converter: optionalString })
    accessor type: SceneType | "" = "";

    /** Panorama only: the direction the scene opens with, in degrees from the image centre (-180 to 180). Default 0. */
    @property({ type: Number, reflect: true, converter: optionalNumber })
    accessor yaw: number | undefined = undefined;

    /** Panorama only: the height the scene opens with, in degrees above the horizon (-90 to 90). Default 0. */
    @property({ type: Number, reflect: true, converter: optionalNumber })
    accessor pitch: number | undefined = undefined;

    /** Panorama only: the vertical field of view the scene opens with, in degrees (20 to 120). Default 75. */
    @property({ type: Number, reflect: true, converter: optionalNumber })
    accessor fov: number | undefined = undefined;

    static styles = css`
        :host {
            display: none;
        }
        :host(:state(active)) {
            display: block;
            margin-block-start: 0.75rem;
        }
        /* In editable text WebKit includes the space at a line break in the scroll width. */
        @media screen {
            :host(:read-write) {
                box-sizing: border-box;
                padding-inline-end: 1ch;
            }
        }
        /* The tour shows the picture; read mode hides the original. */
        ::slotted(picture),
        ::slotted(img) {
            display: none !important;
        }
        :host(:state(editing)) ::slotted(picture),
        :host(:state(editing)) ::slotted(img) {
            display: block !important;
            max-inline-size: min(100%, 16rem);
        }
        .edit-header {
            display: flex;
            flex-wrap: wrap;
            gap: 0.25rem 0.75rem;
            align-items: baseline;
            margin-block-end: 0.5rem;
            font-size: 0.875rem;
            color: #4a4f57;
            color: light-dark(#4a4f57, #cbd0d7);
            user-select: none;
        }
        .edit-header strong {
            color: CanvasText;
        }
        @media print {
            :host(:state(active)) {
                display: block;
            }
        }
    `;

    /** The scene type with its default. */
    get sceneType(): SceneType {
        return this.type === "static" ? "static" : "panorama";
    }

    /** The scene's image element, or null. */
    get image(): HTMLImageElement | null {
        return sceneImage(this);
    }

    /** The scene's hotspots in document order. */
    get hotspots(): WebwriterVirtualTourHotspot[] {
        return childrenOf<WebwriterVirtualTourHotspot>(this, HOTSPOT);
    }

    /** Set by the tour: whether this scene is the one shown. Not saved. */
    set active(value: boolean) {
        if (value) this.#internals.states.add("active");
        else this.#internals.states.delete("active");
    }

    get active(): boolean {
        return this.#internals.states.has("active");
    }

    get options() {
        const notPanorama = this.sceneType !== "panorama";
        return {
            label: { type: "text" as const, label: { _: "Label", de: "Beschriftung" } },
            sceneKey: {
                type: "text" as const,
                label: { _: "Scene key", de: "Szenenschlüssel" },
                description: { _: "Letters, digits, - and _. Hotspots refer to it.", de: "Buchstaben, Ziffern, - und _. Hotspots verweisen darauf." },
                pattern: "[A-Za-z0-9_\\-]{1,64}",
            },
            type: {
                type: "select" as const,
                label: { _: "Type", de: "Art" },
                options: [
                    { value: "", label: { _: "360° panorama", de: "360°-Panorama" } },
                    { value: "static", label: { _: "Static picture", de: "Statisches Bild" } },
                ],
            },
            yaw: { type: "number" as const, label: { _: "Start yaw (°)", de: "Start-Gierwinkel (°)" }, min: -180, max: 180, step: 0.1, hidden: notPanorama },
            pitch: { type: "number" as const, label: { _: "Start pitch (°)", de: "Start-Neigung (°)" }, min: -90, max: 90, step: 0.1, hidden: notPanorama },
            fov: { type: "number" as const, label: { _: "Start field of view (°)", de: "Start-Bildwinkel (°)" }, min: 20, max: 120, step: 1, hidden: notPanorama },
        };
    }

    protected willUpdate(changed: PropertyValues): void {
        super.willUpdate(changed);
        if (this.#permissions.editing) this.#internals.states.add("editing");
        else this.#internals.states.delete("editing");
    }

    render() {
        if (!this.#permissions.editing) return html`<slot></slot>`;
        const image = this.image;
        return html`<div class="edit-header" contenteditable="false" part="edit-header">
                <strong>${this.label || this.sceneKey || this.msg("Scene")}</strong>
                <span>${this.sceneType === "panorama" ? this.msg("360° panorama") : this.msg("Static picture")}</span>
                ${image && !image.getAttribute("alt")?.trim() ? html`<span>${this.msg("Describe the picture in its alternative text.")}</span>` : ""}
            </div>
            <slot></slot>`;
    }
}

declare global {
    interface HTMLElementTagNameMap {
        "webwriter-virtual-tour-scene": WebwriterVirtualTourScene;
    }
}
