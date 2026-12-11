import { BOOK_CONDITIONS, type BookCondition } from "@varaq/shared";
import { useRef } from "react";
import { CONDITION_HINT, CONDITION_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

export function ConditionPicker({
  value,
  onChange,
  labelledBy,
}: {
  value: BookCondition;
  onChange: (c: BookCondition) => void;
  labelledBy?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function moveFocus(currentIndex: number, delta: number) {
    const nextIndex = (currentIndex + delta + BOOK_CONDITIONS.length) % BOOK_CONDITIONS.length;
    onChange(BOOK_CONDITIONS[nextIndex]);
    refs.current[nextIndex]?.focus();
  }

  return (
    <div
      className="grid grid-cols-2 gap-2"
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : "وضعیت فیزیکی کتاب"}
    >
      {BOOK_CONDITIONS.map((c, index) => (
        <button
          key={c}
          ref={(el) => {
            refs.current[index] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === c}
          tabIndex={value === c ? 0 : -1}
          onClick={() => onChange(c)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
              e.preventDefault();
              moveFocus(index, 1);
            } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
              e.preventDefault();
              moveFocus(index, -1);
            }
          }}
          className={cn(
            "rounded-md border p-2.5 text-start transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
            value === c ? "border-primary bg-primary/10" : "border-border bg-card",
          )}
        >
          <div className="text-sm font-bold">{CONDITION_LABEL[c]}</div>
          <div className="text-[11px] text-muted-foreground">{CONDITION_HINT[c]}</div>
        </button>
      ))}
    </div>
  );
}
