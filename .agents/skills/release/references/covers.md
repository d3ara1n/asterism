# A small piece of product art

A stable release is an opportunity to surprise someone who spends their day in a quiet workbench. Give them a picture worth opening. The popover should make sense in a glance; the larger reading view should reward a closer look.

Look at [the island study](stable/cover.webp) and its [editable source](stable/cover.svg). Read the picture for **relationships**, not for instructions to reuse a blue gradient, a tilted capsule or a set of stars. A different release deserves its own palette, composition and visual idea.

## Find the subject

What would someone show a friend in ten seconds? Pick the part that makes the new experience recognizable. Look at the actual controls and the product's materials. A beautiful, convincing detail often tells more than an entire screenshot. If the work is mostly invisible, look for a physical metaphor, or make a small, original study of the brand. Do not imply a control or capability that does not ship.

## Make the scene belong together

- **Atmosphere.** Let the background carry real color and depth. Try broad fields of light, overlapping translucent shapes, fine paths, soft reflected color or a tactile material. Leave a quiet area for the eye. The background is part of the composition, not wallpaper behind a rectangular screenshot.
- **A believable hero.** Give the subject the weight of a real product: precise geometry, familiar typography, a small indication of a task in progress, a lifted edge or an uneven reflection. Preserve just enough of the interface to recognize it at thumbnail size. Use fictional, non-sensitive details.
- **One light.** Let the same light catch a surface, tint a shadow and lift a corner of the background. In the study a dark, almost physical island crosses a luminous field; the signal borrows the light from below. The orbit lines pull the eye along its direction. Those connections matter more than any particular effect.
- **Room to invent.** Try warm paper, cool glass, a close crop, an off-centre composition or an unexpected viewpoint. Nothing requires a gradient, rotation, floating panels, a brand lockup or even a literal interface. If using the mark, the project geometry lives in `packages/ui/src/brand/geometry.ts`.

## Finish for the two surfaces

The client uses one 9:4 WebP at both sizes. Start around 1440 × 640. Keep the title, version and explanatory writing in the localized UI, not in the image. A few familiar product labels or universal symbols can make a detail convincing. Leave enough breathing room for rounded corners.

Use the medium that fits the idea: a hand-built SVG, a locally composed HTML/CSS scene, or product imagery with permission. Keep the editable source alongside the finished cover. The client receives only the raster image. With local `rsvg-convert` and `cwebp`, an SVG can be exported from its release directory with:

```sh
rsvg-convert -w 1440 -h 640 cover.svg | cwebp -quiet -q 94 - -o cover.webp
```

Inspect the actual export, not just the source. Look for font substitution, lost shadows, edge clipping and compression artifacts. At popover width, can you still identify the subject? At dialog width, do the little details hold up? Check both languages and both appearance modes during installed acceptance. Adjust the artwork rather than fitting a mediocre result into a template.
