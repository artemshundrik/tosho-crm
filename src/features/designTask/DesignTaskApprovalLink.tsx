import { useState } from "react";
import { toast } from "sonner";

import { ApprovalLinkPanel } from "@/components/customer-approval/ApprovalLinkPanel";
import { BadgeCheck } from "@/components/icons/appIcons";
import { Button } from "@/components/ui/button";
import { copyApprovalLink, createCustomerApprovalLink } from "@/lib/customerApprovalLink";

type OutputFile = {
  id: string;
  file_name: string;
  storage_bucket: string;
  storage_path: string;
};

/**
 * «На погодження» у відправці клієнту: замість голих файлів — сторінка, де
 * замовник погоджує макет або ставить позначки з правками просто на ньому.
 * Його рішення само переводить задачу в «Затверджено» чи «Правки».
 *
 * Окремим файлом, бо DesignTaskPage стереже ратчет розміру.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND_TITLE = { visualization: "Візуали на погодження", layout: "Макети на погодження" } as const;

export function DesignTaskApprovalLink(props: {
  task: {
    id: string;
    quoteId?: string | null;
    quoteNumber?: string | null;
    title?: string | null;
    customerName?: string | null;
  };
  kind: "visualization" | "layout";
  files: OutputFile[];
  fileLabel: (file: OutputFile) => string;
  disabled?: boolean;
}) {
  const { task } = props;
  const [creating, setCreating] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const usable = props.files.filter((file) => file.storage_bucket === "attachments" && file.storage_path);

  const create = async () => {
    if (usable.length === 0) {
      toast.error("Познач файли тегом «Клієнту» — посилання збирається з них.");
      return;
    }
    setCreating(true);
    try {
      const result = await createCustomerApprovalLink({
        designTaskId: task.id,
        // Задача без прорахунку теж має quoteId (свій id) — тоді прорахунку не передаємо.
        quoteId: task.quoteNumber && UUID_PATTERN.test(task.quoteId ?? "") ? (task.quoteId as string) : undefined,
        title: task.title?.trim() || KIND_TITLE[props.kind],
        customerName: task.customerName?.trim() || undefined,
        files: usable.slice(0, 30).map((file) => ({
          bucket: "attachments" as const,
          path: file.storage_path,
          name: props.fileLabel(file).slice(0, 255) || "Макет",
          outputId: file.id.slice(0, 80),
          outputKind: props.kind,
        })),
      });
      if (!result.ok) {
        toast.error("Посилання не створено", { description: result.error });
        return;
      }
      setUrl(result.url);
      toast.success((await copyApprovalLink(result.url)) ? "Посилання скопійовано" : "Посилання створено");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mt-2 space-y-2">
      <Button
        type="button"
        className="w-full justify-center gap-2"
        disabled={props.disabled || creating || usable.length === 0}
        loading={creating}
        onClick={() => void create()}
      >
        <BadgeCheck className="h-4 w-4" />
        {url ? "Нове посилання на погодження" : "Посилання на погодження"}
      </Button>
      {url ? (
        <ApprovalLinkPanel
          url={url}
          note="Замовник погодить або позначить правки просто на макеті — задача сама перейде в «Затверджено» чи «Правки». Нове посилання скасовує попереднє."
        />
      ) : null}
    </div>
  );
}
