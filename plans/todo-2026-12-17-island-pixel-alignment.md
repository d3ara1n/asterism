# Verify Island pixel alignment on Windows

Filed 2026-12-17. Manual acceptance pending. Both checks must pass before archiving.

Weave aligns the horizontal edges of each Island's animation target to the display's physical pixel grid. The original symptom was a colored fringe or doubled edge around Terminal text, especially on a low-density Windows display.

- [ ] **Terminal clarity.** On the affected Windows display, use the same font, size and display scale that showed the issue. Place the Terminal Island beside the Canvas, then hide the Canvas. Vary the window width in small increments and let the layout settle each time. Pass when the text no longer shows color fringing or doubled edges across those layouts.
- [ ] **Island motion.** Open, close, reorder and resize Islands. Toggle the Canvas and sidebars, then move focus across an overflowing strip. Check that motion stays smooth, without jitter, a final jump, clipping or a second adjustment after settling. If displays with different scale factors are available, move the window between them and repeat both checks.

Record the Windows display resolution, scale, layouts and observations for both checks. Keep this task open if either check fails or remains unobserved.
