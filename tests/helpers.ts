import type { WebwriterVirtualTour } from "../src/widgets/webwriter-virtual-tour";

export const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function waitFor(condition: () => unknown, ms = 5000): Promise<boolean> {
    const end = performance.now() + ms;
    while (performance.now() < end) {
        if (await condition()) return true;
        await wait(25);
    }
    return false;
}

/**
 * A PNG data URL of `width` × `height` pixels in four vertical bands: red, green, blue, yellow from left to right.
 * As a panorama, yaw -135 looks at red, -45 at green, 45 at blue and 135 at yellow.
 */
export function bands(width = 256, height = 128): string {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    ["#ff0000", "#00ff00", "#0000ff", "#ffff00"].forEach((color, index) => {
        context.fillStyle = color;
        context.fillRect((index * width) / 4, 0, width / 4, height);
    });
    return canvas.toDataURL("image/png");
}

/** A PNG `File` of the given size, for adding scenes. */
export async function imageFile(name: string, width: number, height: number): Promise<File> {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3366cc";
    context.fillRect(0, 0, width, height);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!), "image/png"));
    return new File([blob], name, { type: "image/png" });
}

/** A tour with a panorama and a static scene: four hotspots, one of each kind on each. */
export function tourHtml(panorama = bands(), plan = bands(200, 100)): string {
    return `<webwriter-virtual-tour start-scene="hall" label="Museum">
  <webwriter-virtual-tour-scene scene-key="hall" label="Hall" yaw="45" pitch="0" fov="90">
    <picture><img src="${panorama}" alt="The entrance hall"></picture>
    <p class="description">The hall of the museum.</p>
    <webwriter-virtual-tour-hotspot label="To the plan" yaw="45" pitch="0" target="plan"></webwriter-virtual-tour-hotspot>
    <webwriter-virtual-tour-hotspot label="Ticket desk" yaw="30" pitch="-10"><p class="desk">Tickets are sold here.</p></webwriter-virtual-tour-hotspot>
    <webwriter-virtual-tour-hotspot label="Behind you" yaw="-135" pitch="0"><p>Exit</p></webwriter-virtual-tour-hotspot>
  </webwriter-virtual-tour-scene>
  <webwriter-virtual-tour-scene scene-key="plan" label="Plan" type="static">
    <picture><img src="${plan}" alt="Floor plan"></picture>
    <webwriter-virtual-tour-hotspot x="25" y="50" target="hall"></webwriter-virtual-tour-hotspot>
    <webwriter-virtual-tour-hotspot label="Café" x="75" y="25"><p>Coffee</p></webwriter-virtual-tour-hotspot>
  </webwriter-virtual-tour-scene>
</webwriter-virtual-tour>`;
}

/** Mounts markup in a 640 × 480 box and waits until the tour has measured its viewport. */
export async function mount(markup = tourHtml()): Promise<WebwriterVirtualTour> {
    document.getElementById("tour-mount")?.remove();
    const host = document.createElement("div");
    host.id = "tour-mount";
    host.style.width = "640px";
    host.innerHTML = markup;
    document.body.append(host);
    const tour = host.querySelector("webwriter-virtual-tour") as WebwriterVirtualTour;
    await tour.updateComplete;
    await frame();
    await frame();
    await tour.updateComplete;
    return tour;
}

export function unmount(): void {
    document.getElementById("tour-mount")?.remove();
}

/** The marker buttons on the picture, by their accessible text. */
export function markers(tour: WebwriterVirtualTour): HTMLButtonElement[] {
    return [...tour.shadowRoot!.querySelectorAll<HTMLButtonElement>(".viewport .marker")];
}

export function marker(tour: WebwriterVirtualTour, text: string): HTMLButtonElement | undefined {
    return markers(tour).find((button) => button.textContent?.trim() === text);
}

/** The shadow DOM button with this text. */
export function button(tour: WebwriterVirtualTour, text: string): HTMLButtonElement | undefined {
    return [...tour.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent?.trim().replace(/\s+/g, " ") === text);
}

/** Fires pointer events at a point of the viewport, in viewport pixels. */
export function pointer(target: Element, type: string, x: number, y: number, viewport: Element, id = 1): void {
    const rect = viewport.getBoundingClientRect();
    target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: id, pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: rect.left + x, clientY: rect.top + y }),
    );
}
