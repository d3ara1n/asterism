import { Bot, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@asterism-app/ui/ui/alert";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Button } from "@asterism-app/ui/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@asterism-app/ui/ui/card";
import { Checkbox } from "@asterism-app/ui/ui/checkbox";
import { CheckboxCardGroup, ChoiceCard, ChoiceCardDescription, ChoiceCardTitle, ChoiceTile, ChoiceTiles, RadioCardGroup } from "@asterism-app/ui/ui/choice-card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@asterism-app/ui/ui/dialog";
import { Input } from "@asterism-app/ui/ui/input";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@asterism-app/ui/ui/item";
import { Progress } from "@asterism-app/ui/ui/progress";
import { RadioGroupItem } from "@asterism-app/ui/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@asterism-app/ui/ui/select";
import { Separator } from "@asterism-app/ui/ui/separator";
import { Switch } from "@asterism-app/ui/ui/switch";
import { StatusBadge } from "@asterism-app/ui/ui/status";
import { Tabs, TabsList, TabsTrigger } from "@asterism-app/ui/ui/tabs";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";

/** Hidden passphrase, triggered by entering it completely in the home input and pressing Enter; a frontend-only easter egg outside the command system. */
export const showcaseSpell = "/gamemode 1";

/** Developer component showcase: read-only validation of controls and themes; sample copy does not enter localization catalogs. */
export function Showcase({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent closeLabel="Close" className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader><DialogTitle>Creative mode</DialogTitle><DialogDescription>Components under the current theme.</DialogDescription></DialogHeader>
      <Section title="Button">
        {(["default", "secondary", "selected", "outline", "ghost", "destructive", "link"] as const).map(variant => <Button key={variant} size="sm" variant={variant}>{variant}</Button>)}
        <Button size="sm" disabled>disabled</Button><Button size="icon-sm" aria-label="icon"><Bot /></Button>
      </Section>
      <Section title="Badge">{(["default", "secondary", "outline", "success", "warning", "destructive"] as const).map(variant => <Badge key={variant} variant={variant}>{variant}</Badge>)}</Section>
      <Section title="Status">{(["neutral", "progress", "success", "warning", "error"] as const).map(tone => <StatusBadge key={tone} tone={tone}>{tone}</StatusBadge>)}</Section>
      <Section title="Field">
        <Input className="w-48" placeholder="Placeholder" /><Input className="w-48" aria-invalid defaultValue="Invalid" />
        <Input className="w-48" disabled defaultValue="Disabled" />
        <Select defaultValue="a"><SelectTrigger size="sm" className="w-32" aria-label="Select"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="a">Option A</SelectItem><SelectItem value="b">Option B</SelectItem></SelectContent></Select>
        <Switch aria-label="Switch" defaultChecked /><Switch aria-label="Switch off" />
        <Checkbox aria-label="Checkbox" defaultChecked /><Checkbox aria-label="Checkbox off" />
        <Textarea className="w-full" placeholder="A long text area" />
      </Section>
      <Section title="Choice cards">
        <ChoiceTiles defaultValue="api_key" aria-label="Authentication">
          <ChoiceTile value="api_key">API key</ChoiceTile><ChoiceTile value="oauth">OAuth</ChoiceTile><ChoiceTile value="none">None</ChoiceTile>
        </ChoiceTiles>
        <RadioCardGroup defaultValue="api" className="w-72">
          {[["api", "API key", "A key from the provider console."], ["oauth", "OAuth", "Sign in through the browser."], ["none", "None", "The endpoint needs no credentials."]].map(([value, title, description]) =>
            <ChoiceCard key={value} htmlFor={`showcase-radio-${value}`} control={<RadioGroupItem id={`showcase-radio-${value}`} value={value!} />}>
              <ChoiceCardTitle>{title}</ChoiceCardTitle><ChoiceCardDescription>{description}</ChoiceCardDescription>
            </ChoiceCard>)}
        </RadioCardGroup>
        <CheckboxCardGroup aria-label="Checkbox cards" className="w-72">
          {["Text", "Images", "Audio"].map((title, index) =>
            <ChoiceCard key={title} htmlFor={`showcase-check-${title}`} control={<Checkbox id={`showcase-check-${title}`} defaultChecked={index === 0} />}>
              <ChoiceCardTitle>{title}</ChoiceCardTitle>
            </ChoiceCard>)}
        </CheckboxCardGroup>
      </Section>
      <Section title="Tabs / Segmented / Progress">
        <Tabs defaultValue="a"><TabsList><TabsTrigger value="a">Current path</TabsTrigger><TabsTrigger value="b">All branches</TabsTrigger></TabsList></Tabs>
        <Tabs defaultValue="a"><TabsList variant="line"><TabsTrigger value="a">main</TabsTrigger><TabsTrigger value="b">branch 2</TabsTrigger><TabsTrigger value="c">branch 3</TabsTrigger></TabsList></Tabs>
        <ToggleGroup type="single" variant="segmented" size="sm" defaultValue="day" aria-label="Range">
          <ToggleGroupItem value="day">Day</ToggleGroupItem><ToggleGroupItem value="week">Week</ToggleGroupItem><ToggleGroupItem value="month">Month</ToggleGroupItem>
        </ToggleGroup>
        <Progress className="h-1.5 w-40" value={62} aria-label="Progress" />
      </Section>
      <Section title="Alert">
        <Alert><Info /><AlertTitle>Default</AlertTitle><AlertDescription>Neutral information.</AlertDescription></Alert>
        <Alert variant="destructive"><Info /><AlertTitle>Destructive</AlertTitle><AlertDescription>Something failed.</AlertDescription></Alert>
      </Section>
      <Section title="Card / Item">
        <Card className="w-56 py-4"><CardHeader className="px-4"><CardTitle>Card</CardTitle><CardDescription>Description text that wraps onto a second line.</CardDescription></CardHeader></Card>
        <ItemGroup className="surface-group w-72"><Item size="sm"><ItemContent><ItemTitle>Item title</ItemTitle><ItemDescription>An extremely long description that should be truncated or wrapped correctly.</ItemDescription></ItemContent></Item></ItemGroup>
      </Section>
    </DialogContent>
  </Dialog>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="flex flex-col gap-2"><Separator /><h3 className="type-section">{title}</h3><div className="flex flex-wrap items-center gap-2">{children}</div></section>;
}
