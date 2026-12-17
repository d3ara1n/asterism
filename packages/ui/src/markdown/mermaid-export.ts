/** A rendered diagram detached from the page: explicit pixel size from its view box and the sheet color painted behind it. */
export interface StandaloneDiagram { markup: string; width: number; height: number; background: string }

/** Mermaid sizes its SVG to the container; files and images need intrinsic dimensions and their own background. */
export function standaloneDiagram(svg: string, background: string): StandaloneDiagram {
  const template = document.createElement("template");
  template.innerHTML = svg;
  const root = template.content.querySelector("svg");
  const [, , width = 0, height = 0] = (root?.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (!root || !(width > 0) || !(height > 0)) throw new Error("The diagram has no usable view box.");
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  root.setAttribute("style", `background-color: ${background}`);
  return { markup: new XMLSerializer().serializeToString(root), width, height, background };
}

export const diagramDataUrl = (diagram: StandaloneDiagram) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(diagram.markup)}`;

/** Rasterizes at twice the diagram's CSS size so copies stay sharp on high-density displays. */
export async function diagramPng(diagram: StandaloneDiagram): Promise<Blob> {
  const image = new Image();
  image.src = diagramDataUrl(diagram);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(diagram.width * 2);
  canvas.height = Math.ceil(diagram.height * 2);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("A canvas context is unavailable.");
  context.fillStyle = diagram.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The diagram image could not be encoded.")), "image/png"));
}
