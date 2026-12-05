import { Minus, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  TAB_SIZES,
  useEditorPrefs,
  type RenderWhitespace,
} from "@/stores/editorPrefs";

const row = "flex items-center justify-between gap-3";

/** Gear button in the editor tab bar that opens the editor preferences. */
export function EditorSettingsButton() {
  const open = useEditorPrefs((s) => s.settingsOpen);
  const setOpen = useEditorPrefs((s) => s.setSettingsOpen);
  const prefs = useEditorPrefs();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Editor settings" className="text-muted-foreground">
              <Settings2 />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Editor settings</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-64 space-y-3 p-3 text-sm">
        <div className="flex items-baseline justify-between">
          <h2 className="font-medium">Editor</h2>
          <span className="text-xs text-muted-foreground">Saved in this browser</span>
        </div>

        <div className={row}>
          <Label id="pref-font-size">Font size</Label>
          <div className="flex items-center gap-1" role="group" aria-labelledby="pref-font-size">
            <Button
              variant="outline"
              size="icon-xs"
              aria-label="Decrease font size"
              disabled={prefs.fontSize <= FONT_SIZE_MIN}
              onClick={() => prefs.bumpFontSize(-1)}
            >
              <Minus />
            </Button>
            <span className="tabular w-7 text-center" aria-live="polite">
              {prefs.fontSize}
            </span>
            <Button
              variant="outline"
              size="icon-xs"
              aria-label="Increase font size"
              disabled={prefs.fontSize >= FONT_SIZE_MAX}
              onClick={() => prefs.bumpFontSize(1)}
            >
              <Plus />
            </Button>
          </div>
        </div>

        <div className={row}>
          <Label htmlFor="pref-wrap">Word wrap</Label>
          <Switch id="pref-wrap" checked={prefs.wordWrap} onCheckedChange={(v) => prefs.update({ wordWrap: v })} />
        </div>

        <div className={row}>
          <Label htmlFor="pref-minimap">Minimap</Label>
          <Switch id="pref-minimap" checked={prefs.minimap} onCheckedChange={(v) => prefs.update({ minimap: v })} />
        </div>

        <div className={row}>
          <Label htmlFor="pref-tab">Tab size</Label>
          <Select value={String(prefs.tabSize)} onValueChange={(v) => prefs.update({ tabSize: Number(v) })}>
            <SelectTrigger id="pref-tab" size="sm" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TAB_SIZES.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} spaces
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className={row}>
          <Label htmlFor="pref-ws">Whitespace</Label>
          <Select value={prefs.renderWhitespace} onValueChange={(v) => prefs.update({ renderWhitespace: v as RenderWhitespace })}>
            <SelectTrigger id="pref-ws" size="sm" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Hidden</SelectItem>
              <SelectItem value="selection">Selection</SelectItem>
              <SelectItem value="all">All</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <p className="text-xs text-muted-foreground">
          Files keep their own indentation: tab size sets the width of tabs and the indent for files that don't have one yet.
        </p>
        <div className="flex justify-end">
          <Button variant="ghost" size="xs" onClick={prefs.reset}>
            Reset to defaults
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
