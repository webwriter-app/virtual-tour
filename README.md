<!-- webwriter:metadata:start -->
# Virtual Tour (`@webwriter/virtual-tour@1.1.0`)
[License: MIT](LICENSE) · Version 1.1.0 · `npm install @webwriter/virtual-tour`

Explore places in 360° panoramas and pictures connected by hotspots.
<!-- webwriter:metadata:end -->

<!-- webwriter:manual:start -->
Use `<webwriter-virtual-tour>` to let readers explore a place: a museum, a lab, a city square, an excavation. Each
scene is a 360° panorama to look around in or a flat picture, such as a floor plan. Hotspots on the picture lead to
other scenes or open text, pictures, audio, video or links in a dialog.

## Structure

The tour keeps all its data in its children: no data block, no JSON, no files besides the pictures.

```html
<webwriter-virtual-tour start-scene="foyer" label="Museum tour" show-labels>
  <webwriter-virtual-tour-scene scene-key="foyer" label="Foyer" type="panorama" yaw="0" pitch="0" fov="75">
    <picture><img src="foyer.jpg" alt="The museum's foyer with the ticket desk"></picture>
    <p>Text shown below the picture.</p>
    <webwriter-virtual-tour-hotspot label="To the floor plan" yaw="120" pitch="-5" target="plan"></webwriter-virtual-tour-hotspot>
    <webwriter-virtual-tour-hotspot label="Ticket desk" yaw="45" pitch="0">
      <p>Content of the dialog: paragraphs, lists, pictures, audio, video, links.</p>
    </webwriter-virtual-tour-hotspot>
  </webwriter-virtual-tour-scene>
  <webwriter-virtual-tour-scene scene-key="plan" label="Floor plan" type="static">
    <picture><img src="plan.png" alt="Floor plan of the ground floor"></picture>
    <webwriter-virtual-tour-hotspot label="Back to the foyer" x="20" y="75" target="foyer"></webwriter-virtual-tour-hotspot>
  </webwriter-virtual-tour-scene>
</webwriter-virtual-tour>
```

- **Tour:** only scenes. `start-scene` names the first scene by its `scene-key` (default: the first scene), `label`
  names the tour for screen readers, `show-labels` shows every hotspot's label; without it a label shows when the
  marker is pointed at or focused.
- **Scene:** a `picture` (or `img`) first, then any text, then its hotspots. `scene-key` is unique in the tour (letters,
  digits, `-`, `_`). `type="panorama"` (default) takes an equirectangular image, twice as wide as high; `yaw`, `pitch`
  and `fov` set the view it opens with. `type="static"` shows the picture as it is.
- **Hotspot:** `label` is the button text and the dialog's heading. With `target` (a `scene-key`) the hotspot goes to
  that scene and its content is not shown; without one it opens its content in a dialog.

## Positions

On a panorama, `yaw` is the direction in degrees from the centre of the image (-180 to 180, positive to the right, ±180
the image's left and right edge) and `pitch` the height above the horizon (-90 to 90). On a static picture, `x` and `y`
place the centre of the marker in percent of the picture's width and height, from its top left corner. Values outside
these ranges or that are not numbers are ignored: a hotspot without a valid position has no marker but stays in the list
view.

## Reading

Readers drag the panorama, use the arrow keys (Shift for larger steps), plus and minus or the zoom buttons, and Home for
the start view. Markers are buttons with their label as name; Tab reaches those in view. **Back** returns to the scene
shown before. **List view** shows every scene and every hotspot of the current scene as plain buttons, for screen
readers, keyboards and small screens. **Full screen** shows the tour and the scene's text on the whole screen.

## Authoring

In WebWriter, **Add scenes from images…** (also in the widget's actions) adds a scene for each image file: an image
about twice as wide as high becomes a panorama, any other a static picture. The image is stored in the document as a
data URL. Pick a scene in the edit bar, then **Add hotspot** and click into the picture; drag a marker to move it, or
focus it and use the arrow keys. **Use this view as start view** keeps the current direction and zoom of a panorama,
**Make start scene** sets `start-scene`. Labels, targets and positions are also in the widget options of each scene and
hotspot. Scenes without a valid, unique key get one (`scene-N`) when the tour is edited. Give each picture an
alternative text: the tour reads it out as the description of the scene.

## Offline, print and limitations

The widget loads no code and no data: it draws panoramas with its own small WebGL 2 shader and needs only the pictures
the document names. A picture from another site needs CORS headers to be turned in 3D; without them, and without
WebGL 2, a panorama is shown flat as a whole, with its hotspots on it. Very large panoramas are scaled down to the
graphics card's limit, at most 8192 pixels wide. Print shows the current scene: its picture flat, its text, the list
view and the content of its hotspots. Not supported: cube maps, video panoramas, sound tracks of scenes and automatic
rotation.
<!-- webwriter:manual:end -->

<!-- webwriter:reference:start -->
## Usage
Each widget is a custom element with a script. From a CDN:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/@webwriter/virtual-tour/dist/widgets/webwriter-virtual-tour.js"></script>
<webwriter-virtual-tour></webwriter-virtual-tour>
```

With a bundler, run `npm install @webwriter/virtual-tour` and import `@webwriter/virtual-tour/widgets/webwriter-virtual-tour.js`.

## `WebwriterVirtualTour` (`<webwriter-virtual-tour>`)

A virtual tour: scenes with 360° panoramas or static pictures, connected by hotspots. Readers look around by
dragging, with the arrow keys or the zoom buttons, go from scene to scene through hotspots and open the content
of the others in a dialog. A list view offers every scene and hotspot as plain buttons.

Children: only `webwriter-virtual-tour-scene` elements. In edit mode authors add scenes from image files, place
hotspots by clicking into the picture, drag them to move them and set the start view and start scene.

Everything works offline: the widget loads no code and no data, only the pictures the document names, and draws
panoramas with its own WebGL 2 shader. Without WebGL a panorama is shown flat, as the whole image.

| Name (Attribute Name) | Type | Description | Default |
| :-- | :-- | :-- | :-- |
| `startScene` (`start-scene`) | `string` | The `scene-key` of the scene the tour starts with. Empty or unknown: the first scene. | `""` |
| `label` | `string` | Plain-text name of the tour, read by screen readers. Empty: "Virtual tour". | `""` |
| `showLabels` (`show-labels`) | `boolean` | Show every hotspot's label next to its marker. Without it a label shows when the marker is pointed at or focused. | `false` |

**Properties:**
- `scenes`: The scenes in document order.
- `currentScene`: The scene shown now, or null in an empty tour.
- `currentView`: The current view of a panorama: yaw, pitch and vertical field of view in degrees.
- `renderMode`: How the current scene is drawn: `webgl` for a panorama turned in 3D, `flat` for a picture shown as it is.

**Slots:**
- default: The tour's `webwriter-virtual-tour-scene` elements.

**Events:**
- `ww-scene-change`: After the tour went to another scene; `detail.sceneKey` is its `scene-key`.

**CSS parts:**
- `base`: The tour's frame.
- `toolbar`: The bar with Back, the scene's name, zoom, list view and full screen.
- `edit-toolbar`: Edit mode only: the bar with the scene picker and the authoring actions.
- `viewport`: The picture with the hotspot markers.
- `marker`: A hotspot's button on the picture.
- `list`: The list view.

**CSS properties:**
- `--virtual-tour-aspect-ratio`: Width to height of the picture area. Default `16 / 9`.
- `--virtual-tour-accent`: Color of the markers and focus rings. Default `#1a73e8`.

**Methods:**
- `goTo(sceneKey)`: Goes to the scene with this `scene-key`. Returns false if there is none.
- `back()`: Goes back to the scene shown before. Returns false at the start of the tour.
- `addScenes(files)`: Prepares an edit that adds a scene for each image after the last scene: an image about twice as wide as high becomes a 360° panorama, any other a static picture. The image is stored in the document as a data URL.

**Editing config:** `label: Virtual Tour` · `content: webwriter-virtual-tour-scene+` · `resize: inline`

## `WebwriterVirtualTourScene` (`<webwriter-virtual-tour-scene>`)

One place of a `webwriter-virtual-tour`, used only as its direct child. It holds, in this order, a `picture`
with the scene's image, optional text that the tour shows below the image, and its
`webwriter-virtual-tour-hotspot` children.

A `panorama` scene shows an equirectangular 360° image (twice as wide as high) that readers turn around in;
`yaw`, `pitch` and `fov` set the view it opens with. A `static` scene shows the picture as it is.

| Name (Attribute Name) | Type | Description | Default |
| :-- | :-- | :-- | :-- |
| `sceneKey` (`scene-key`) | `string` | Unique key of the scene in its tour, made of letters, digits, `-` and `_`; `start-scene` and hotspot targets refer to it. | `""` |
| `label` | `string` | Plain-text name of the scene, shown above the picture and in the scene list. | `""` |
| `type` | `SceneType \| ""` | `panorama` (default): an equirectangular 360° image; `static`: a flat picture. | `""` |
| `yaw` | `number \| undefined` | Panorama only: the direction the scene opens with, in degrees from the image centre (-180 to 180). Default 0. | `undefined` |
| `pitch` | `number \| undefined` | Panorama only: the height the scene opens with, in degrees above the horizon (-90 to 90). Default 0. | `undefined` |
| `fov` | `number \| undefined` | Panorama only: the vertical field of view the scene opens with, in degrees (20 to 120). Default 75. | `undefined` |

**Properties:**
- `sceneType`: The scene type with its default.
- `image`: The scene's image element, or null.
- `hotspots`: The scene's hotspots in document order.
- `active`: Set by the tour: whether this scene is the one shown. Not saved.

**Slots:**
- default: The scene's `picture`, then flow content describing the scene, then its hotspots.

**Editing config:** `label: Scene` · `content: picture flow* webwriter-virtual-tour-hotspot*` · `excludedDescendants: webwriter-virtual-tour, webwriter-virtual-tour-scene` · `uninsertable: true`

## `WebwriterVirtualTourHotspot` (`<webwriter-virtual-tour-hotspot>`)

A point of interest in a `webwriter-virtual-tour-scene`, used only as a direct child of a scene after its
picture and text. The tour shows it as a labelled button on the picture. With a `target` the button goes to
that scene; without one it opens a dialog with the hotspot's content: text, images, audio, video, links.

On a 360° panorama the hotspot sits at `yaw` and `pitch`; on a static picture at `x` and `y`.

| Name (Attribute Name) | Type | Description | Default |
| :-- | :-- | :-- | :-- |
| `label` | `string` | The button text and the dialog's heading, plain text. Empty: the target scene's label, or "Hotspot". | `""` |
| `yaw` | `number \| undefined` | On a panorama: direction in degrees from the image centre, -180 to 180, positive to the right. | `undefined` |
| `pitch` | `number \| undefined` | On a panorama: height in degrees above the horizon, -90 (straight down) to 90 (straight up). | `undefined` |
| `x` | `number \| undefined` | On a static picture: distance of the marker's centre from the left edge, in percent of the width (0–100). | `undefined` |
| `y` | `number \| undefined` | On a static picture: distance of the marker's centre from the top edge, in percent of the height (0–100). | `undefined` |
| `target` | `string` | The `scene-key` of the scene this hotspot goes to. Empty: the hotspot opens its content instead. | `""` |

**Properties:**
- `scene`: The scene this hotspot belongs to, or null outside a scene.
- `targetScene`: The scene this hotspot goes to, or null if it has no target or the target is missing.
- `displayLabel`: The text the button and dialog show.
- `hasContent`: Whether the hotspot has content to show: any element or text besides white space.
- `opened`: Whether the content dialog is open.
- `selected`: Edit mode: marks this hotspot as the one selected in the tour. Not saved.

**Slots:**
- default: The content of the dialog: flow content such as paragraphs, lists, pictures, audio, video and links. Ignored when the hotspot has a `target`.

**Methods:**
- `open()`: Opens the content dialog in read mode. Does nothing in edit mode or for a hotspot with a target.
- `close()`: Closes the content dialog.

**Editing config:** `label: Hotspot` · `content: flow*` · `excludedDescendants: webwriter-virtual-tour, webwriter-virtual-tour-scene, webwriter-virtual-tour-hotspot` · `uninsertable: true`

## Examples
Markup from the package's snippets: the most complete example of each widget variant, and one from each snippet. `…` marks a data URL shortened to its media type. Copy the structure and attribute encoding, then replace the content.

<details>
<summary>Virtual Tour: <code>&lt;webwriter-virtual-tour&gt;</code></summary>

```html
<webwriter-virtual-tour start-scene="courtyard" label="Example tour" show-labels="">
    <webwriter-virtual-tour-scene scene-key="courtyard" label="Courtyard" yaw="0" pitch="0" fov="75">
        <picture><img src="data:image/svg+xml,…" alt="A drawn courtyard with arcades, a fountain and the door to the plan room"></picture>
        <p>Drag the picture, or use the arrow keys, to look around. Plus and minus zoom.</p>
        <webwriter-virtual-tour-hotspot label="Enter the plan room" yaw="90" pitch="-3" target="plan"></webwriter-virtual-tour-hotspot>
        <webwriter-virtual-tour-hotspot label="The fountain" yaw="-30" pitch="-12">
            <p>Each hotspot without a target opens its content in a dialog: text, pictures, audio, video or links.</p>
        </webwriter-virtual-tour-hotspot>
    </webwriter-virtual-tour-scene>
    <webwriter-virtual-tour-scene scene-key="plan" label="Plan room" type="static">
        <picture><img src="data:image/svg+xml,…" alt="Floor plan with the courtyard on the left and the plan room on the right"></picture>
        <p>A static scene shows a flat picture; its hotspots are placed in percent of its width and height.</p>
        <webwriter-virtual-tour-hotspot label="Back to the courtyard" x="34" y="52" target="courtyard"></webwriter-virtual-tour-hotspot>
    </webwriter-virtual-tour-scene>
</webwriter-virtual-tour>
```

</details>

## Snippets
Examples and templates that WebWriter inserts as they are: Virtual Tour (`@webwriter/virtual-tour/snippets/virtual-tour.html`).

*Attributes configure a widget in HTML; properties, methods and events are its JavaScript API. Editing config describes how [WebWriter](https://webwriter.app) treats the widget.*
<!-- webwriter:reference:end -->

---
*Generated with @webwriter/build@2.0.0*
