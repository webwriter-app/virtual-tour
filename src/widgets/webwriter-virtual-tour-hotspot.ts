import { html, css, nothing, type PropertyValues } from "lit";
import { widgetInternals, LitElementWw, type OptionDeclaration } from "@webwriter/lit";
import { str } from "@lit/localize";
import { localizer } from "@webwriter/lit/localize";
import { Permissions } from "@webwriter/lit/permissions";
import { customElement, property, query } from "lit/decorators.js";

import { localizeOptions } from "../model/localize-options.js";
import { SCENE, TOUR, childrenOf, optionalNumber, optionalString } from "../model/elements.js";

/**
 * A point of interest in a `webwriter-virtual-tour-scene`, used only as a direct child of a scene after its
 * picture and text. The tour shows it as a labelled button on the picture. With a `target` the button goes to
 * that scene; without one it opens a dialog with the hotspot's content: text, images, audio, video, links.
 *
 * On a 360° panorama the hotspot sits at `yaw` and `pitch`; on a static picture at `x` and `y`.
 *
 * @slot - The content of the dialog: flow content such as paragraphs, lists, pictures, audio, video and links.
 * Ignored when the hotspot has a `target`.
 */
@customElement("webwriter-virtual-tour-hotspot")
export class WebwriterVirtualTourHotspot extends LitElementWw {
    localize = localizer(this, localizeOptions);
    msg = this.localize.msg;
    #permissions = new Permissions(this);

    /** The button text and the dialog's heading, plain text. Empty: the target scene's label, or "Hotspot". */
    @property({ type: String, reflect: true, converter: optionalString })
    accessor label = "";

    /** On a panorama: direction in degrees from the image centre, -180 to 180, positive to the right. */
    @property({ type: Number, reflect: true, converter: optionalNumber })
    accessor yaw: number | undefined = undefined;

    /** On a panorama: height in degrees above the horizon, -90 (straight down) to 90 (straight up). */
    @property({ type: Number, reflect: true, converter: optionalNumber })
    accessor pitch: number | undefined = undefined;

    /** On a static picture: distance of the marker's centre from the left edge, in percent of the width (0–100). */
    @property({ type: Number, reflect: true, converter: optionalNumber })
    accessor x: number | undefined = undefined;

    /** On a static picture: distance of the marker's centre from the top edge, in percent of the height (0–100). */
    @property({ type: Number, reflect: true, converter: optionalNumber })
    accessor y: number | undefined = undefined;

    /** The `scene-key` of the scene this hotspot goes to. Empty: the hotspot opens its content instead. */
    @property({ type: String, reflect: true, converter: optionalString })
    accessor target = "";

    @query("dialog")
    private accessor dialog: HTMLDialogElement | null;

    static styles = css`
        :host {
            display: contents;
        }
        :host([hidden]) {
            display: none;
        }
        dialog {
            max-inline-size: min(40rem, calc(100vw - 2rem));
            max-block-size: calc(100vh - 2rem);
            padding: 0;
            border: 1px solid #8a8f98;
            border-radius: 0.5rem;
            color: CanvasText;
            background: Canvas;
            box-shadow: 0 0.5rem 2rem rgb(0 0 0 / 0.3);
        }
        dialog::backdrop {
            background: rgb(0 0 0 / 0.45);
        }
        header {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            padding: 0.5rem 0.5rem 0.5rem 1rem;
            border-block-end: 1px solid #d0d4da;
        }
        h2 {
            flex: 1;
            margin: 0;
            font-size: 1.125rem;
        }
        .body {
            padding: 0 1rem 1rem;
            overflow: auto;
        }
        button {
            font: inherit;
            min-inline-size: 2.5rem;
            min-block-size: 2.5rem;
            border: 1px solid #8a8f98;
            border-radius: 0.375rem;
            background: Canvas;
            color: CanvasText;
            cursor: pointer;
        }
        button:focus-visible {
            outline: 3px solid #1a73e8;
            outline-offset: 2px;
        }
        ::slotted(img),
        ::slotted(picture),
        ::slotted(video) {
            max-inline-size: 100%;
        }
        /* Edit mode: the hotspot is a block whose content the author edits in place. */
        :host(:state(editing)) {
            display: block;
            margin-block: 0.75rem;
            padding: 0 0.75rem 0.25rem;
            border: 1px dashed #8a8f98;
            border-radius: 0.5rem;
        }
        :host(:state(selected)) {
            border-style: solid;
            border-color: #1a73e8;
            box-shadow: 0 0 0 2px #1a73e8;
        }
        .edit-header {
            display: flex;
            flex-wrap: wrap;
            gap: 0.25rem 0.75rem;
            align-items: baseline;
            padding-block: 0.5rem 0.25rem;
            font-size: 0.875rem;
            color: #4a4f57;
            color: light-dark(#4a4f57, #cbd0d7);
            user-select: none;
        }
        .edit-header strong {
            color: CanvasText;
        }
        @media print {
            :host {
                display: block;
                break-inside: avoid;
            }
            dialog {
                display: contents;
            }
            header button {
                display: none;
            }
        }
    `;

    #internals = widgetInternals(this);

    /** The scene this hotspot belongs to, or null outside a scene. */
    get scene(): HTMLElement | null {
        return this.parentElement?.localName === SCENE ? this.parentElement : null;
    }

    /** The scene this hotspot goes to, or null if it has no target or the target is missing. */
    get targetScene(): HTMLElement | null {
        const tour = this.scene?.parentElement;
        if (!this.target || tour?.localName !== TOUR) return null;
        return childrenOf<HTMLElement>(tour, SCENE).find((scene) => scene.getAttribute("scene-key") === this.target) ?? null;
    }

    /** The text the button and dialog show. */
    get displayLabel(): string {
        const own = this.label.trim();
        if (own) return own;
        const target = this.targetScene;
        if (target) {
            const name = (target.getAttribute("label") ?? "").trim() || this.target;
            return this.msg(str`Go to ${name}`);
        }
        return this.msg("Hotspot");
    }

    /** Whether the hotspot has content to show: any element or text besides white space. */
    get hasContent(): boolean {
        return [...this.childNodes].some(
            (node) => node.nodeType === Node.ELEMENT_NODE || (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()),
        );
    }

    /** Opens the content dialog in read mode. Does nothing in edit mode or for a hotspot with a target. */
    open(): void {
        if (this.#permissions.editing || this.target) return;
        const dialog = this.dialog;
        if (dialog && !dialog.open && this.isConnected) dialog.showModal();
    }

    /** Closes the content dialog. */
    close(): void {
        this.dialog?.close();
    }

    /** Whether the content dialog is open. */
    get opened(): boolean {
        return Boolean(this.dialog?.open);
    }

    /** Edit mode: marks this hotspot as the one selected in the tour. Not saved. */
    set selected(value: boolean) {
        if (value) this.#internals.states.add("selected");
        else this.#internals.states.delete("selected");
    }

    get options() {
        const tour = this.scene?.parentElement;
        const scenes = tour?.localName === TOUR ? childrenOf<HTMLElement>(tour, SCENE) : [];
        // The tour sends optionschange when the scene's type or the scenes change.
        const isStatic = this.scene?.getAttribute("type") === "static";
        return {
            label: { type: "text" as const, label: { _: "Label", de: "Beschriftung" } },
            target: {
                type: "select" as const,
                label: { _: "Goes to scene", de: "Führt zur Szene" },
                options: [
                    { value: "", label: { _: "None: opens the content", de: "Keine: öffnet den Inhalt" } },
                    ...scenes
                        .filter((scene) => scene !== this.scene && scene.getAttribute("scene-key"))
                        .map((scene) => ({
                            value: scene.getAttribute("scene-key") ?? "",
                            label: { _: scene.getAttribute("label") || scene.getAttribute("scene-key") || "" },
                        })),
                ],
            },
            yaw: { type: "number" as const, label: { _: "Yaw (°)", de: "Gierwinkel (°)" }, min: -180, max: 180, step: 0.1, hidden: isStatic },
            pitch: { type: "number" as const, label: { _: "Pitch (°)", de: "Neigung (°)" }, min: -90, max: 90, step: 0.1, hidden: isStatic },
            x: { type: "number" as const, label: { _: "x (%)", de: "x (%)" }, min: 0, max: 100, step: 0.1, hidden: !isStatic },
            y: { type: "number" as const, label: { _: "y (%)", de: "y (%)" }, min: 0, max: 100, step: 0.1, hidden: !isStatic },
        };
    }

    protected willUpdate(changed: PropertyValues): void {
        super.willUpdate(changed);
        if (this.#permissions.editing) this.#internals.states.add("editing");
        else this.#internals.states.delete("editing");
    }

    render() {
        const editing = this.#permissions.editing;
        const label = this.displayLabel;
        if (editing) {
            const target = this.targetScene;
            return html`<div class="edit-header" contenteditable="false" part="edit-header">
                    <strong>${label}</strong>
                    <span>${this.target ? (target ? this.msg("Goes to a scene; the content is not shown.") : this.msg("The target scene is missing.")) : this.msg("Content of the dialog:")}</span>
                </div>
                <slot></slot>`;
        }
        if (this.target) return nothing;
        return html`<dialog part="dialog" aria-labelledby="title" closedby="any">
            <header>
                <h2 id="title">${label}</h2>
                <button type="button" part="close" @click=${() => this.close()} aria-label=${this.msg("Close")}>✕</button>
            </header>
            <div class="body"><slot></slot></div>
        </dialog>`;
    }
}

declare global {
    interface HTMLElementTagNameMap {
        "webwriter-virtual-tour-hotspot": WebwriterVirtualTourHotspot;
    }
}
