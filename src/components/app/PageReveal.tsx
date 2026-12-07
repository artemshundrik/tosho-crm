import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

type PageRevealProps = {
  children: ReactNode;
  activeKey: string;
  className?: string;
  /**
   * Чи грати проявлення. Вимикати — цим пропом, а не прибиранням обгортки:
   * інша форма дерева змушує React перемонтувати сторінку разом з усіма її
   * запитами.
   */
  reveal?: boolean;
};

export function PageReveal({ children, activeKey: _activeKey, className, reveal = true }: PageRevealProps) {
  void _activeKey;
  return (
    <div className={cn(reveal && "page-reveal", className)}>
      {children}
    </div>
  );
}
