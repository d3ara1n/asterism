import { ResourceAttached, ResourceDetached, resourceLinkNotice, type ResourceSnapshot } from "@asterism-app/sdk/contracts";

/** The first request establishes the baseline. Only changes observed by this timeline produce notices. */
export function observeTimelineLinks() {
  let previous: Map<string, { id: string; kind: string; title: string }> | undefined;
  return (resources: readonly ResourceSnapshot[]) => {
    const current = new Map(resources.map(({ ref, title }) => [ref.id, { id: ref.id, kind: ref.kind, title }]));
    const notices: string[] = [];
    if (previous) {
      for (const [id, link] of previous) if (!current.has(id)) notices.push(resourceLinkNotice(ResourceDetached, link));
      for (const [id, link] of current) if (!previous.has(id)) notices.push(resourceLinkNotice(ResourceAttached, link));
    }
    previous = current;
    return notices;
  };
}
