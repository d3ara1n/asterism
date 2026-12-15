import type { TemplateSummary } from "@asterism-app/runtime/shared/templates";
import { templateMessages } from "@asterism-app/runtime/shared/template-messages";
import { errorDisplay } from "../../../shared/error-display";
import { runtime } from "../../runtime";
import { RenameDialog } from "../../shared/ui/FormDialog";

export function RenameTemplate({ template, disabled, onSaved, onClose, onRestoreFocus }: {
  template: TemplateSummary; disabled: boolean;
  onSaved: () => void; onClose: () => void; onRestoreFocus: () => void;
}) {
  return <RenameDialog initialName={template.title} label={templateMessages.name} disabled={disabled}
    title={templateMessages.rename} description={templateMessages.renameDescription}
    onClose={onClose} onRestoreFocus={onRestoreFocus} onSave={async name => {
      const result = await runtime.session.execute({ type: "template.rename", templateId: template.id, title: name });
      if (result.ok) onSaved();
      return result.ok ? null : errorDisplay(result.error);
    }} />;
}
