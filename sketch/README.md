# Sketch

Draw on any web page. Hold the **right mouse button** and drag.

## Features

- **Shapes:** freehand, line, arrow, rectangle and ellipse. Hold **Shift** to snap lines to 45° and to draw squares and circles.
- **Line styles:** solid, dashed, dotted, neon glow, highlighter, rainbow and laser. Laser leaves a short trail that follows the pointer.
- **Configurable:** color (with swatches), thickness (1–40 px) and how long a drawing stays on the page. Use the 1s/3s/5s/10s/30s presets, a custom number of seconds, or **Forever**. Drawings fade out when their time is up.
- **On/off switch** in the popup. The toolbar badge shows **ON** in the current drawing color.
- Drawings stick to the page, so they move with it when you scroll. The page stays clickable while you draw.

## Shortcuts

| Key            | Action                                   |
| -------------- | ---------------------------------------- |
| Right-drag     | Draw                                     |
| Shift          | Snap angle / keep the aspect ratio square |
| Esc            | Clear drawings on the page               |
| Alt+Shift+D    | Turn drawing on/off                      |
| Alt+Shift+C    | Clear drawings on the page               |

You can change these shortcuts at `chrome://extensions/shortcuts`.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this `sketch` folder.

Tabs that are already open get the script injected automatically when you install.

## Notes

- **Windows:** a right-click without a drag still opens the normal context menu.
- **macOS/Linux:** the context menu opens when the button is pressed, so it is suppressed while drawing is on. Turn drawing off (Alt+Shift+D) when you need the menu.
- Chrome doesn't allow extensions on `chrome://` pages or the Chrome Web Store.

## Files

- `draw.js` – shared rendering code for shapes, styles and fading. The content script and the popup preview both use it.
- `content.js` – the overlay canvas and mouse handling on the page.
- `background.js` – the badge, keyboard commands and injection on install.
- `popup.html/css/js` – the settings UI with a live preview.
