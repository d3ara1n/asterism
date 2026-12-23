/** Desktop stores the preference in a document; Web Access stores the fields directly. */
function appearanceV2(fields: unknown) {
  return { streamingAnimation: "blur", ...(fields as object) };
}

export function migrateAppearanceV1(raw: unknown) {
  const document = raw as { appearance: unknown };
  return { ...document, appearance: appearanceV2(document.appearance) };
}

/** Browser preferences before v2 were unversioned. Prepare once before the bridge starts serving reads. */
export function prepareWebAppearance(raw: unknown, save: (value: object) => void) {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && !("version" in raw))
    save({ ...appearanceV2(raw), version: 2 });
}
