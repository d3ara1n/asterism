import type { DesktopBridge } from "@asterism-app/runtime/shared/contracts";
import { desktopBridgeKey } from "@asterism-app/runtime/shared/core";
declare global { interface Window { [desktopBridgeKey]: DesktopBridge; } }
