import { Mail, PhoneCall, Send } from "@/components/icons/appIcons";
import { formatTelegramHandle } from "@/lib/telegramContact";

/** Контакти замовника в «Відправці клієнту»: що відомо, а чого бракує («—»). */
export function DesignTaskClientContacts(props: {
  email: string | null;
  phone: string | null;
  telegram: string | null;
}) {
  const chips = [
    { key: "email", Icon: Mail, value: props.email },
    { key: "phone", Icon: PhoneCall, value: props.phone },
    { key: "telegram", Icon: Send, value: props.telegram ? formatTelegramHandle(props.telegram) : null },
  ];
  return (
    <>
      {chips.map(({ key, Icon, value }) => (
        <span
          key={key}
          className="inline-flex items-center gap-1 rounded-full border border-line bg-background-soft px-2 py-1"
        >
          <Icon className="h-3 w-3 shrink-0" />
          {value ?? "—"}
        </span>
      ))}
    </>
  );
}
