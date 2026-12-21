import type { RasterRequest } from "@asterism-app/runtime/shared/raster.ts";
import { renderRaster } from "./raster.ts";

// The parent admits one request at a time. A detached decoder has no work of its own.
process.once("disconnect", () => process.exit(0));
process.on("message", async (request: RasterRequest) => {
  process.send!(await renderRaster(request));
});
