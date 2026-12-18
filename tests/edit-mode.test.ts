/// <reference types="mocha" />
import "mocha/mocha.js";
import { assert } from "chai";
import { getMochaConfig } from "@webwriter/build/test";
import "../src/widgets/webwriter-virtual-tour";
import "../src/widgets/webwriter-virtual-tour-scene";
import "../src/widgets/webwriter-virtual-tour-hotspot";
import type { WebwriterVirtualTour } from "../src/widgets/webwriter-virtual-tour";
import type { WebwriterVirtualTourHotspot } from "../src/widgets/webwriter-virtual-tour-hotspot";
import { bands, button, imageFile, marker, mount, pointer, unmount, waitFor } from "./helpers";

mocha.setup(getMochaConfig());

describe("<webwriter-virtual-tour> in edit mode", function () {
    this.timeout(30000);
    let tour: WebwriterVirtualTour;
    const root = () => tour.shadowRoot!;
    const viewport = () => root().querySelector<HTMLElement>(".viewport")!;
    const settle = async () => {
        await tour.updateComplete;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await tour.updateComplete;
    };

    beforeEach(async function () {
        tour = await mount();
        tour.setAttribute("contenteditable", "true");
        await settle();
    });
    afterEach(unmount);

    it("keeps a wrapping scene description inside the editing area", async function () {
        const description = document.createElement("p");
        description.textContent = "Drag the picture, or use the arrow keys, to look around. Plus and minus zoom.";
        tour.currentScene!.append(description);
        const box = tour.parentElement!;
        box.style.cssText = "width: 300px; font: 16px Arial, sans-serif;";
        await settle();
        assert.isAtMost(box.scrollWidth, box.clientWidth);
        assert.equal(description.isContentEditable, true);
    });

    it("shows the authoring bar and the scene's parts for editing", function () {
        assert.exists(root().querySelector(".edit-bar"));
        const picture = tour.currentScene!.querySelector("picture")!;
        assert.notEqual(getComputedStyle(picture).display, "none");
        const image = picture.querySelector("img")!;
        image.width = 2048;
        assert.isAtMost(image.getBoundingClientRect().width, picture.getBoundingClientRect().width, "the preview fits its frame");
        assert.equal(image.width, image.clientWidth);
        assert.equal(image.getAttribute("width"), "2048", "the authored size is preserved");
        const hotspot = tour.querySelector<WebwriterVirtualTourHotspot>('[label="Ticket desk"]')!;
        assert.isAbove(hotspot.getBoundingClientRect().height, 0, "a hotspot's content is edited in place");
        assert.isNull(hotspot.shadowRoot!.querySelector("dialog"));
    });

    it("adds a hotspot where the author clicks", async function () {
        tour.goTo("plan");
        await settle();
        await waitFor(() => marker(tour, "Café"));
        button(tour, "Add hotspot")!.click();
        await settle();
        assert.exists(root().querySelector(".hint"));
        const { width, height } = viewport().getBoundingClientRect();
        pointer(viewport(), "pointerdown", width / 2, height / 2, viewport());
        pointer(viewport(), "pointerup", width / 2, height / 2, viewport());
        await settle();
        const added = tour.querySelector('[scene-key="plan"] > webwriter-virtual-tour-hotspot:last-of-type')!;
        assert.equal(added.getAttribute("label"), "New hotspot");
        assert.equal(added.getAttribute("x"), "50");
        assert.equal(added.getAttribute("y"), "50");
        assert.isNull(added.getAttribute("yaw"));
        assert.isNull(root().querySelector(".hint"));
    });

    it("moves a hotspot by dragging its marker and with the arrow keys", async function () {
        tour.goTo("plan");
        await settle();
        await waitFor(() => marker(tour, "Café"));
        const cafe = marker(tour, "Café")!;
        const { width, height } = viewport().getBoundingClientRect();
        const hotspot = tour.querySelector('[label="Café"]')!;
        // The picture is 2:1 and fills the viewport's width.
        const pictureTop = (height - width / 2) / 2;
        pointer(cafe, "pointerdown", width * 0.75, pictureTop + (width / 2) * 0.25, viewport());
        pointer(cafe, "pointermove", width * 0.5, pictureTop + (width / 2) * 0.5, viewport());
        pointer(cafe, "pointerup", width * 0.5, pictureTop + (width / 2) * 0.5, viewport());
        await settle();
        assert.closeTo(Number(hotspot.getAttribute("x")), 50, 0.2);
        assert.closeTo(Number(hotspot.getAttribute("y")), 50, 0.2);
        marker(tour, "Café")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true, composed: true, cancelable: true }));
        await settle();
        assert.closeTo(Number(hotspot.getAttribute("x")), 55, 0.2);
    });

    it("selects a hotspot by clicking its marker", async function () {
        await waitFor(() => marker(tour, "Ticket desk"));
        marker(tour, "Ticket desk")!.click();
        await settle();
        const hotspot = tour.querySelector<WebwriterVirtualTourHotspot>('[label="Ticket desk"]')!;
        assert.isTrue(hotspot.matches(":state(selected)"));
        assert.isFalse(hotspot.opened, "edit mode does not open the dialog");
        assert.equal(tour.currentScene!.getAttribute("scene-key"), "hall");
    });

    it("sets the start scene and the start view", async function () {
        tour.goTo("plan");
        await settle();
        button(tour, "Make start scene")!.click();
        assert.equal(tour.getAttribute("start-scene"), "plan");
        await settle();
        assert.isTrue(button(tour, "Make start scene")!.disabled);
        tour.goTo("hall");
        await settle();
        const setView = button(tour, "Use this view as start view")!;
        if (tour.renderMode !== "webgl") {
            assert.isTrue(setView.disabled, "a flat panorama has no view to keep");
            return;
        }
        tour.currentView = { yaw: -20.04, pitch: 12.34, fov: 64.6 };
        await settle();
        setView.click();
        const scene = tour.currentScene!;
        assert.deepEqual(
            ["yaw", "pitch", "fov"].map((name) => scene.getAttribute(name)),
            ["-20", "12.3", "65"],
        );
    });

    it("gives scenes without a key a unique one", async function () {
        tour = await mount(`<webwriter-virtual-tour>
  <webwriter-virtual-tour-scene label="One"><picture><img src="${bands()}" alt=""></picture></webwriter-virtual-tour-scene>
  <webwriter-virtual-tour-scene label="Two" scene-key="scene-1"><picture><img src="${bands()}" alt=""></picture></webwriter-virtual-tour-scene>
  <webwriter-virtual-tour-scene label="Three" scene-key="scene-1"><picture><img src="${bands()}" alt=""></picture></webwriter-virtual-tour-scene>
</webwriter-virtual-tour>`);
        const keys = () => tour.scenes.map((scene) => scene.getAttribute("scene-key"));
        assert.deepEqual(keys(), [null, "scene-1", "scene-1"], "read mode leaves the document alone");
        tour.setAttribute("contenteditable", "true");
        await settle();
        const after = keys();
        assert.equal(new Set(after).size, 3);
        assert.equal(after[1], "scene-1");
        assert.isTrue(after.every((key) => /^[A-Za-z0-9_-]+$/.test(key ?? "")));
    });

    it("adds scenes from image files", async function () {
        tour = await mount(`<webwriter-virtual-tour></webwriter-virtual-tour>`);
        tour.setAttribute("contenteditable", "true");
        await settle();
        assert.include(root().querySelector(".empty")!.textContent!, "Add scenes");
        const apply = await tour.addScenes([await imageFile("Atrium.png", 400, 200), await imageFile("plan.png", 300, 300), new File(["x"], "notes.txt", { type: "text/plain" })]);
        assert.lengthOf(tour.scenes, 0);
        apply!();
        await settle();
        const scenes = tour.scenes;
        assert.equal(scenes.length, 2);
        assert.deepEqual(
            scenes.map((scene) => [scene.getAttribute("label"), scene.getAttribute("type"), scene.getAttribute("scene-key")]),
            [
                ["Atrium", null, "scene-1"],
                ["plan", "static", "scene-2"],
            ],
        );
        const image = scenes[0].querySelector("picture > img")!;
        assert.match(image.getAttribute("src")!, /^data:image\/png;base64,/);
        assert.equal(image.getAttribute("alt"), "");
        assert.equal(tour.currentScene, scenes[0]);
    });

    it("rejects oversized or undecodable images without importing a partial batch", async function () {
        tour = await mount(`<webwriter-virtual-tour></webwriter-virtual-tour>`);
        tour.setAttribute("contenteditable", "true");
        const large = new File(["x"], "large.png", { type: "image/png" });
        Object.defineProperty(large, "size", { value: 8 * 1024 * 1024 + 1 });
        for (const file of [large, new File(["not an image"], "invalid.svg", { type: "image/svg+xml" })]) {
            let message = "";
            try { await tour.addScenes([await imageFile("valid.png", 200, 200), file]); }
            catch (err) { message = (err as Error).message; }
            assert.include(message, file === large ? "8 MiB" : "64 megapixels");
            assert.lengthOf(tour.scenes, 0);
        }
    });

    it("leaves edit mode cleanly", async function () {
        button(tour, "Add hotspot")!.click();
        await settle();
        tour.removeAttribute("contenteditable");
        await settle();
        assert.isNull(root().querySelector(".edit-bar"));
        assert.isNull(root().querySelector(".hint"));
        assert.equal(getComputedStyle(tour.currentScene!.querySelector("picture")!).display, "none");
    });
});

mocha.run();
