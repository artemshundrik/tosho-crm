import { useState } from "react";
import { toast } from "sonner";

import { Check, Copy, ExternalLink } from "@/components/icons/appIcons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copyApprovalLink } from "@/lib/customerApprovalLink";

/**
 * Готове посилання на онлайн-погодження: показуємо його, а не лише кладемо в
 * буфер. Буфер буває недоступний (старий браузер, не HTTPS), а менеджер має
 * бачити, що саме піде замовнику, і мати змогу відкрити сторінку сам.
 */
export function ApprovalLinkPanel(props: { url: string; note?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const ok = await copyApprovalLink(props.url);
    if (ok) {
      setCopied(true);
      toast.success("Посилання скопійовано");
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error("Не вдалося скопіювати — виділіть посилання вручну.");
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-success-soft-border bg-success-soft p-3" role="status">
      <div className="text-sm font-medium text-success-foreground">Посилання на погодження готове</div>
      <div className="flex items-center gap-2">
        <Input
          readOnly
          value={props.url}
          aria-label="Посилання для замовника"
          className="min-w-0 flex-1 bg-background font-mono text-xs"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button type="button" variant="outline" size="icon" aria-label="Скопіювати посилання" onClick={() => void copy()}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </Button>
        <Button type="button" variant="outline" size="icon" aria-label="Відкрити сторінку замовника" asChild>
          <a href={props.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {props.note ??
          "Надішліть його замовнику будь-яким месенджером. Коли він погодить або попросить правки, вам прийде сповіщення."}
      </p>
    </div>
  );
}
