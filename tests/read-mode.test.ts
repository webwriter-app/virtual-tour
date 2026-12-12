/// <reference types="mocha" />
import "mocha/mocha.js";
import { assert } from "chai";
import { getMochaConfig } from "@webwriter/build/test";
import "../src/widgets/webwriter-virtual-tour";
import "../src/widgets/webwriter-virtual-tour-scene";
import "../src/widgets/webwriter-virtual-tour-hotspot";
import type { WebwriterVirtualTour } from "../src/widgets/webwriter-virtual-tour";
import type { WebwriterVirtualTourHotspot } from "../src/widgets/webwriter-virtual-tour-hotspot";
import snippet from "../snippets/virtual-tour.html";
import { button, marker, markers, mount, tourHtml, unmount, wait, waitFor } from "./helpers";

mocha.setup(getMochaConfig());

describe("<webwriter-virtual-tour> in read mode", function () {
    this.timeout(30000);
    let tour: WebwriterVirtualTour;
    const root = () => tour.shadowRoot!;
    const key = () => tour.currentScene?.getAttribute("scene-key");

    beforeEach(async function () {
        tour = await mount();
    });
    afterEach(unmount);

    it("starts with the start scene and its start view", function () {
        assert.equal(key(), "hall");
        assert.deepEqual(tour.currentView, { yaw: 45, pitch: 0, fov: 90 });
        assert.isTrue(tour.currentScene!.matches(":state(active)"));
        assert.isFalse(tour.querySelector('[scene-key="plan"]')!.matches(":state(active)"));
        assert.equal(root().querySelector("section")!.getAttribute("aria-label"), "Museum");
        assert.equal(root().querySelector(".viewport")!.getAttribute("aria-label"), "The entrance hall");
    });

    it("shows the scene's text and hides its original picture", function () {
        const description = tour.querySelector<HTMLElement>(".description")!;
        assert.isAbove(description.getBoundingClientRect().height, 0);
        const original = tour.currentScene!.querySelector("img")!;
        assert.equal(getComputedStyle(original.closest("picture")!).display, "none");
    });

    it("draws markers for the hotspots in view as labelled buttons", async function () {
        assert.isTrue(await waitFor(() => marker(tour, "To the plan") && marker(tour, "Ticket desk")));
        const go = marker(tour, "To the plan")!;
        assert.equal(go.type, "button");
        assert.isNull(go.getAttribute("aria-haspopup"));
        assert.equal(marker(tour, "Ticket desk")!.getAttribute("aria-haspopup"), "dialog");
        if (tour.renderMode === "webgl") {
            assert.isUndefined(marker(tour, "Behind you"), "a hotspot behind the camera has no marker");
            const viewport = root().querySelector<HTMLElement>(".viewport")!.getBoundingClientRect();
            const centre = go.querySelector(".icon")!.getBoundingClientRect();
            assert.closeTo(centre.left + centre.width / 2, viewport.left + viewport.width / 2, 2, "yaw 45 is the centre at yaw 45");
        } else {
            assert.exists(marker(tour, "Behind you"), "a flat panorama shows every hotspot");
        }
    });

    it("goes to a hotspot's target and back", async function () {
        await waitFor(() => marker(tour, "To the plan"));
        marker(tour, "To the plan")!.click();
        await tour.updateComplete;
        assert.equal(key(), "plan");
        assert.equal(tour.renderMode, "flat");
        assert.include(root().querySelector("[aria-live]")!.textContent!, "Plan");
        assert.equal(root().activeElement, root().querySelector(".viewport"), "focus moves to the new scene");
        assert.isTrue(await waitFor(() => marker(tour, "Go to Hall")), "a hotspot without a label is named after its target");
        const back = button(tour, "← Back")!;
        assert.isFalse(back.hidden);
        back.click();
        await tour.updateComplete;
        assert.equal(key(), "hall");
        assert.isTrue(button(tour, "← Back")!.hidden);
    });

    it("places markers on a static picture by x and y", async function () {
        tour.goTo("plan");
        await tour.updateComplete;
        assert.isTrue(await waitFor(() => marker(tour, "Café")));
        const viewport = root().querySelector<HTMLElement>(".viewport")!.getBoundingClientRect();
        const icon = marker(tour, "Café")!.querySelector(".icon")!.getBoundingClientRect();
        // A 2:1 picture in a 16:9 viewport fills its width: x 75 % is three quarters across.
        assert.closeTo(icon.left + icon.width / 2, viewport.left + viewport.width * 0.75, 2);
        const pictureHeight = viewport.width / 2;
        const top = viewport.top + (viewport.height - pictureHeight) / 2;
        assert.closeTo(icon.top + icon.height / 2, top + pictureHeight * 0.25, 2);
    });

    it("opens a hotspot's content in a dialog", async function () {
        await waitFor(() => marker(tour, "Ticket desk"));
        marker(tour, "Ticket desk")!.click();
        const hotspot = tour.querySelector<WebwriterVirtualTourHotspot>('[label="Ticket desk"]')!;
        await hotspot.updateComplete;
        assert.isTrue(hotspot.opened);
        const dialog = hotspot.shadowRoot!.querySelector("dialog")!;
        assert.equal(dialog.querySelector("h2")!.textContent, "Ticket desk");
        assert.isAbove(tour.querySelector<HTMLElement>(".desk")!.getBoundingClientRect().height, 0);
        dialog.querySelector<HTMLButtonElement>("button")!.click();
        assert.isFalse(hotspot.opened);
        assert.equal(key(), "hall");
    });

    it("turns and zooms with the keyboard when the panorama is drawn in 3D", async function () {
        const viewport = root().querySelector<HTMLElement>(".viewport")!;
        viewport.focus();
        const press = (key: string, shiftKey = false) => viewport.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, composed: true, cancelable: true }));
        await waitFor(() => tour.renderMode === "webgl", 3000);
        if (tour.renderMode !== "webgl") {
            press("ArrowRight");
            assert.deepEqual(tour.currentView, { yaw: 45, pitch: 0, fov: 90 }, "a flat panorama does not turn");
            assert.isNull(root().querySelector('button[aria-label="Zoom in"]'), "nor zoom");
            return;
        }
        press("ArrowRight");
        press("ArrowUp", true);
        press("+");
        assert.deepEqual(tour.currentView, { yaw: 50, pitch: 15, fov: 85 });
        press("Home");
        assert.deepEqual(tour.currentView, { yaw: 45, pitch: 0, fov: 90 });
        const zoomIn = root().querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')!;
        zoomIn.click();
        assert.equal(tour.currentView.fov, 80);
    });

    it("offers every scene and hotspot in the list view", async function () {
        button(tour, "List view")!.click();
        await tour.updateComplete;
        assert.equal(button(tour, "List view")!.getAttribute("aria-pressed"), "true");
        assert.isTrue(root().querySelector<HTMLElement>(".viewport")!.hidden);
        const list = root().querySelector<HTMLElement>(".list")!;
        assert.isFalse(list.hidden);
        const names = [...list.querySelectorAll("button")].map((candidate) => candidate.textContent!.trim());
        assert.deepEqual(names, ["Hall", "Plan", "To the plan", "Ticket desk", "Behind you"]);
        assert.equal(list.querySelector("button[aria-current]")!.textContent!.trim(), "Hall");
        [...list.querySelectorAll("button")].find((candidate) => candidate.textContent!.trim() === "Plan")!.click();
        await tour.updateComplete;
        assert.equal(key(), "plan");
        const now = [...root().querySelectorAll<HTMLElement>(".list section button")].map((candidate) => candidate.textContent!.trim());
        assert.deepEqual(now, ["Go to Hall", "Café"]);
    });

    it("keeps hostile labels and targets inert", async function () {
        const attack = `"><img src=x onerror="window.__attacked=true"><script>window.__attacked=true</script>`;
        tour = await mount(`<webwriter-virtual-tour label='${attack.replaceAll("'", "&#39;")}' start-scene="javascript:alert(1)">
  <webwriter-virtual-tour-scene scene-key="a" label="${attack.replaceAll('"', "&quot;")}" yaw="1e999" pitch="NaN" fov="-4">
    <picture><img src="${tourHtml().match(/src="([^"]+)"/)![1]}" alt="A"></picture>
    <webwriter-virtual-tour-hotspot label="${attack.replaceAll('"', "&quot;")}" yaw="0" pitch="0"><p>x</p></webwriter-virtual-tour-hotspot>
    <webwriter-virtual-tour-hotspot label="Nowhere" yaw="10" pitch="0" target="javascript:alert(1)"></webwriter-virtual-tour-hotspot>
    <webwriter-virtual-tour-hotspot label="Lost" yaw="javascript:1" pitch="0"></webwriter-virtual-tour-hotspot>
  </webwriter-virtual-tour-scene>
</webwriter-virtual-tour>`);
        await wait(200);
        assert.equal(key(), "a", "an unknown start scene falls back to the first");
        assert.deepEqual(tour.currentView, { yaw: 0, pitch: 0, fov: 20 });
        assert.isUndefined((window as any).__attacked);
        assert.isNull(root().querySelector("img:not(.picture), script"));
        assert.include(root().querySelector(".title")!.textContent!, "<img");
        await waitFor(() => marker(tour, "Nowhere"));
        marker(tour, "Nowhere")!.click();
        await tour.updateComplete;
        assert.equal(key(), "a", "a target that names no scene does nothing");
        assert.isUndefined(marker(tour, "Lost"), "a hotspot without a valid place has no marker");
        assert.exists(markers(tour).find((candidate) => candidate.textContent!.includes("<script>")));
    });

    it("loads nothing from the network", async function () {
        await wait(300);
        const foreign = performance
            .getEntriesByType("resource")
            .map((entry) => entry.name)
            .filter((name) => !name.startsWith(location.origin) && !name.startsWith("data:"));
        assert.deepEqual(foreign, []);
    });

    it("renders the example snippet", async function () {
        tour = await mount(snippet);
        assert.isAtLeast(tour.scenes.length, 2);
        assert.exists(tour.currentScene);
        assert.isTrue(await waitFor(() => markers(tour).length > 0));
    });
});

mocha.run();
