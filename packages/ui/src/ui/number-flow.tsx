import BaseNumberFlow from "@number-flow/react";
import type { ComponentProps } from "react";
import { useI18n } from "@asterism-app/sdk/renderer";

/** NumberFlow in the interface locale. Digits roll only when the value changes; reduced motion shows the new value at once. */
export function NumberFlow(props: ComponentProps<typeof BaseNumberFlow>) {
  return <BaseNumberFlow locales={useI18n().locale} {...props} />;
}
