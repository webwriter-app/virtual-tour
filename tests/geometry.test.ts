/// <reference types="mocha" />
import "mocha/mocha.js";
import { assert } from "chai";
import { getMochaConfig } from "@webwriter/build/test";
import {
    drag,
    fit,
    flatPosition,
    fromFlatPosition,
    looksLikePanorama,
    normalizeView,
    normalizeYaw,
    project,
    readNumber,
    tenth,
    unproject,
} from "../src/model/geometry";
import { PanoramaRenderer } from "../src/model/panorama-renderer";
import { bands } from "./helpers";

mocha.setup(getMochaConfig());

describe("virtual tour geometry", function () {
    it("turns yaws into (-180, 180]", function () {
        assert.equal(normalizeYaw(0), 0);
        assert.equal(normalizeYaw(190), -170);
        assert.equal(normalizeYaw(-180), 180);
        assert.equal(normalizeYaw(540), 180);
        assert.equal(normalizeYaw(-725), -5);
        assert.equal(normalizeYaw(Number.NaN), 0);
    });

    it("keeps a view within its ranges", function () {
        assert.deepEqual(normalizeView({ yaw: 370, pitch: 120, fov: 5 }), { yaw: 10, pitch: 90, fov: 20 });
        assert.deepEqual(normalizeView({ yaw: Number.NaN, pitch: Number.NaN, fov: Number.POSITIVE_INFINITY }), { yaw: 0, pitch: 0, fov: 75 });
    });

    it("reads number attributes strictly", function () {
        assert.equal(readNumber("12.5", 0), 12.5);
        assert.equal(readNumber(" ", 3), 3);
        assert.equal(readNumber(null, 3), 3);
        assert.equal(readNumber("1e400", 3), 3);
        assert.equal(readNumber("javascript:alert(1)", 3), 3);
        assert.equal(tenth(-0.04), 0);
        assert.isFalse(Object.is(tenth(-0.04), -0));
    });

    it("projects the view's own direction to the centre and back", function () {
        const view = { yaw: 30, pitch: 10, fov: 75 };
        const centre = project(30, 10, view, 800, 600)!;
        assert.closeTo(centre.x, 400, 1e-6);
        assert.closeTo(centre.y, 300, 1e-6);
        for (const [yaw, pitch] of [
            [40, 15],
            [10, -5],
            [55, 30],
        ]) {
            const point = project(yaw, pitch, view, 800, 600)!;
            const back = unproject(point, view, 800, 600);
            assert.closeTo(back.yaw, yaw, 1e-6);
            assert.closeTo(back.pitch, pitch, 1e-6);
        }
    });

    it("puts directions to the right and above on the right and top half", function () {
        const view = { yaw: 0, pitch: 0, fov: 90 };
        const right = project(20, 0, view, 800, 600)!;
        const up = project(0, 20, view, 800, 600)!;
        assert.isAbove(right.x, 400);
        assert.isBelow(up.y, 300);
        assert.isNull(project(180, 0, view, 800, 600), "behind the camera");
        // At a vertical field of view of 90° a direction 45° up lies on the top edge.
        assert.closeTo(project(0, 45, view, 800, 600)!.y, 0, 1e-6);
    });

    it("maps the flat image and back", function () {
        assert.deepEqual(flatPosition(0, 0), { x: 50, y: 50 });
        assert.deepEqual(flatPosition(-90, 45), { x: 25, y: 25 });
        const back = fromFlatPosition({ x: 75, y: 75 });
        assert.closeTo(back.yaw, 90, 1e-9);
        assert.closeTo(back.pitch, -45, 1e-9);
    });

    it("drags the picture with the pointer", function () {
        const after = drag({ yaw: 0, pitch: 0, fov: 60 }, 100, 0, 600);
        assert.closeTo(after.yaw, -10, 1e-9, "dragging right turns left");
        assert.closeTo(drag({ yaw: 0, pitch: 0, fov: 60 }, 0, 100, 600).pitch, 10, 1e-9, "dragging down looks up");
    });

    it("fits pictures and recognizes panoramas", function () {
        assert.deepEqual(fit(2, 800, 600), { width: 800, height: 400 });
        assert.deepEqual(fit(1, 800, 600), { width: 600, height: 600 });
        assert.deepEqual(fit(0, 800, 600), { width: 0, height: 0 });
        assert.isTrue(looksLikePanorama(4096, 2048));
        assert.isFalse(looksLikePanorama(1600, 900));
    });
});

describe("panorama renderer", function () {
    this.timeout(20000);

    it("draws the band the view looks at", async function () {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 48;
        const renderer = PanoramaRenderer.create(canvas);
        // Without WebGL 2 the tour shows panoramas flat; read-mode covers that.
        if (!renderer) return;
        const image = new Image();
        image.src = bands();
        await image.decode();
        renderer!.setImage(image);
        const gl = canvas.getContext("webgl2")!;
        const centre = (yaw: number): number[] => {
            renderer!.draw({ yaw, pitch: 0, fov: 60 });
            const pixel = new Uint8Array(4);
            gl.readPixels(32, 24, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            return [...pixel.slice(0, 3)];
        };
        assert.deepEqual(centre(-135), [255, 0, 0]);
        assert.deepEqual(centre(-45), [0, 255, 0]);
        assert.deepEqual(centre(45), [0, 0, 255]);
        assert.deepEqual(centre(135), [255, 255, 0]);
        renderer!.dispose();
    });
});

mocha.run();
