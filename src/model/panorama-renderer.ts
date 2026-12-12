import { basis, type View } from "./geometry.js";

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 ndc;
void main() {
    ndc = corner;
    gl_Position = vec4(corner, 0.0, 1.0);
}`;

// Each pixel casts a ray from the camera and reads the equirectangular image at the ray's longitude and latitude.
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 ndc;
uniform sampler2D panorama;
uniform vec3 right;
uniform vec3 up;
uniform vec3 forward;
uniform vec2 scale;
out vec4 color;
const float PI = 3.141592653589793;
void main() {
    vec3 ray = normalize(forward + right * ndc.x * scale.x + up * ndc.y * scale.y);
    float longitude = atan(ray.x, ray.z);
    float latitude = asin(clamp(ray.y, -1.0, 1.0));
    vec2 uv = vec2(longitude / (2.0 * PI) + 0.5, 0.5 - latitude / PI);
    color = texture(panorama, uv);
}`;

/** Thrown when an image may not be read into a texture, for example a picture from another site without CORS. */
export class TextureError extends Error {}

/**
 * Draws an equirectangular panorama into a canvas with WebGL 2: one triangle covers the canvas and the fragment
 * shader looks up each pixel's direction in the image. No library, no network: the image is the one given.
 */
export class PanoramaRenderer {
    readonly canvas: HTMLCanvasElement;
    #gl: WebGL2RenderingContext;
    #program: WebGLProgram;
    #texture: WebGLTexture | null = null;
    #uniforms: Record<"right" | "up" | "forward" | "scale", WebGLUniformLocation | null>;
    #buffer: WebGLBuffer | null;
    #vao: WebGLVertexArrayObject | null;

    /** The renderer for a canvas, or null when the browser offers no WebGL 2. */
    static create(canvas: HTMLCanvasElement): PanoramaRenderer | null {
        let gl: WebGL2RenderingContext | null = null;
        try {
            gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: false, alpha: false });
        } catch {
            gl = null;
        }
        if (!gl) return null;
        try {
            return new PanoramaRenderer(canvas, gl);
        } catch {
            return null;
        }
    }

    private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
        this.canvas = canvas;
        this.#gl = gl;
        const program = gl.createProgram();
        for (const [type, source] of [
            [gl.VERTEX_SHADER, VERTEX],
            [gl.FRAGMENT_SHADER, FRAGMENT],
        ] as const) {
            const shader = gl.createShader(type);
            if (!shader) throw new Error("no shader");
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
            gl.attachShader(program, shader);
            gl.deleteShader(shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "program");
        this.#program = program;
        this.#uniforms = {
            right: gl.getUniformLocation(program, "right"),
            up: gl.getUniformLocation(program, "up"),
            forward: gl.getUniformLocation(program, "forward"),
            scale: gl.getUniformLocation(program, "scale"),
        };
        this.#vao = gl.createVertexArray();
        gl.bindVertexArray(this.#vao);
        this.#buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const corner = gl.getAttribLocation(program, "corner");
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    }

    /** Whether an image is loaded. */
    get ready(): boolean {
        return this.#texture !== null;
    }

    /**
     * Loads an image as the panorama. Images larger than the GPU allows are scaled down first. Throws a TextureError
     * when the browser refuses to read the image's pixels.
     */
    setImage(image: HTMLImageElement | ImageBitmap): void {
        const gl = this.#gl;
        const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, 8192);
        let source: TexImageSource = image;
        const width = image.width;
        const height = image.height;
        if (width > limit || height > limit) {
            const factor = limit / Math.max(width, height);
            const scaled = document.createElement("canvas");
            scaled.width = Math.max(1, Math.floor(width * factor));
            scaled.height = Math.max(1, Math.floor(height * factor));
            const context = scaled.getContext("2d");
            if (!context) throw new TextureError("no 2D context");
            context.drawImage(image, 0, 0, scaled.width, scaled.height);
            source = scaled;
        }
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        try {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        } catch (error) {
            gl.deleteTexture(texture);
            throw new TextureError(String(error));
        }
        if (this.#texture) gl.deleteTexture(this.#texture);
        this.#texture = texture;
    }

    /** Draws the panorama for a view at the canvas's current size in device pixels. */
    draw(view: View): void {
        const gl = this.#gl;
        if (!this.#texture || gl.isContextLost()) return;
        const { width, height } = this.canvas;
        gl.viewport(0, 0, width, height);
        gl.useProgram(this.#program);
        gl.bindVertexArray(this.#vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.#texture);
        const axes = basis(view);
        const t = Math.tan((view.fov * Math.PI) / 360);
        gl.uniform3fv(this.#uniforms.right, axes.right);
        gl.uniform3fv(this.#uniforms.up, axes.up);
        gl.uniform3fv(this.#uniforms.forward, axes.forward);
        gl.uniform2f(this.#uniforms.scale, t * (width / Math.max(1, height)), t);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /** Frees the GPU resources. The canvas stays. */
    dispose(): void {
        const gl = this.#gl;
        if (this.#texture) gl.deleteTexture(this.#texture);
        gl.deleteBuffer(this.#buffer);
        gl.deleteVertexArray(this.#vao);
        gl.deleteProgram(this.#program);
        this.#texture = null;
        gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
}
