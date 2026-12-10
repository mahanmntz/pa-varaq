"use client";
import { JALALI_YEAR_MAX, JALALI_YEAR_MIN, formatJalaliDate, getJalaliMonthDays, getJalaliWeekday, parseJalaliDate } from "@varaq/shared";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { toFaDigits } from "@/lib/format";
import { cn } from "@/lib/utils";

const PERSIAN_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"] as const;

const PERSIAN_WEEKDAYS = [
  { short: "ش", full: "شنبه" },
  { short: "ی", full: "یکشنبه" },
  { short: "د", full: "دوشنبه" },
  { short: "س", full: "سه‌شنبه" },
  { short: "چ", full: "چهارشنبه" },
  { short: "پ", full: "پنج‌شنبه" },
  { short: "ج", full: "جمعه" },
] as const;

const DEFAULT_BIRTH_VIEW = { year: 1375, month: 1 };

function readTodayJalali(): { year: number; month: number; day: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", { year: "numeric", month: "numeric", day: "numeric" }).formatToParts(
      new Date(),
    );
    const year = Number(parts.find((p) => p.type === "year")?.value);
    const month = Number(parts.find((p) => p.type === "month")?.value);
    const day = Number(parts.find((p) => p.type === "day")?.value);
    if (year >= JALALI_YEAR_MIN && year <= JALALI_YEAR_MAX && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  } catch {
    /* ignore environments without Persian ICU calendar data */
  }
  return null;
}

function clampDay(year: number, month: number, day: number): number {
  return Math.max(1, Math.min(day, getJalaliMonthDays(year, month)));
}

/** Accessible RTL Jalali (Persian calendar) date picker storing canonical YYYY/MM/DD ASCII strings. */
export function JalaliDatePicker({
  id,
  value,
  onChange,
  invalid = false,
  describedBy,
  placeholder = "انتخاب تاریخ تولد",
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
}) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const panelId = `${triggerId}-calendar`;

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dayRefs = useRef(new Map<number, HTMLButtonElement>());
  const pendingFocusDay = useRef<number | null>(null);

  const selected = useMemo(() => (value ? parseJalaliDate(value) : null), [value]);
  const [today, setToday] = useState<{ year: number; month: number; day: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selected?.year ?? DEFAULT_BIRTH_VIEW.year);
  const [viewMonth, setViewMonth] = useState(selected?.month ?? DEFAULT_BIRTH_VIEW.month);
  const [focusedDay, setFocusedDay] = useState(selected?.day ?? 1);

  useEffect(() => {
    setToday(readTodayJalali());
  }, []);

  const maxYear = today ? Math.min(JALALI_YEAR_MAX, today.year) : JALALI_YEAR_MAX;
  const years = useMemo(() => Array.from({ length: maxYear - JALALI_YEAR_MIN + 1 }, (_, i) => maxYear - i), [maxYear]);

  const daysInMonth = getJalaliMonthDays(viewYear, viewMonth);
  const firstWeekday = getJalaliWeekday(viewYear, viewMonth, 1);

  const weeks = useMemo(() => {
    const cells: Array<number | null> = Array.from({ length: firstWeekday }, () => null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    const rows: Array<Array<number | null>> = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [daysInMonth, firstWeekday]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || pendingFocusDay.current === null) return;
    const targetDay = clampDay(viewYear, viewMonth, pendingFocusDay.current);
    pendingFocusDay.current = null;
    dayRefs.current.get(targetDay)?.focus();
  }, [open, viewYear, viewMonth]);

  function openPicker() {
    const targetYear = selected ? Math.min(maxYear, Math.max(JALALI_YEAR_MIN, selected.year)) : DEFAULT_BIRTH_VIEW.year;
    const targetMonth = selected?.month ?? DEFAULT_BIRTH_VIEW.month;
    const targetDay = clampDay(targetYear, targetMonth, selected?.day ?? 1);
    setViewYear(targetYear);
    setViewMonth(targetMonth);
    setFocusedDay(targetDay);
    setOpen(true);
  }

  function closePicker(returnFocus = true) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }

  function setMonthYear(nextYear: number, nextMonth: number, nextDay = focusedDay, focusGridDay = false) {
    if (nextYear < JALALI_YEAR_MIN || nextYear > maxYear || nextMonth < 1 || nextMonth > 12) return;
    const clampedDay = clampDay(nextYear, nextMonth, nextDay);
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    setFocusedDay(clampedDay);
    if (focusGridDay) pendingFocusDay.current = clampedDay;
  }

  function shiftMonth(delta: number, nextDay = focusedDay, focusGridDay = false) {
    const zeroMonth = viewYear * 12 + (viewMonth - 1) + delta;
    const nextYear = Math.floor(zeroMonth / 12);
    const nextMonth = (zeroMonth % 12) + 1;
    setMonthYear(nextYear, nextMonth, nextDay, focusGridDay);
  }

  function moveByDays(delta: number) {
    let targetYear = viewYear;
    let targetMonth = viewMonth;
    let targetDay = focusedDay + delta;

    while (targetDay < 1) {
      if (targetYear === JALALI_YEAR_MIN && targetMonth === 1) {
        targetDay = 1;
        break;
      }
      targetMonth -= 1;
      if (targetMonth < 1) {
        targetMonth = 12;
        targetYear -= 1;
      }
      targetDay += getJalaliMonthDays(targetYear, targetMonth);
    }

    while (targetDay > getJalaliMonthDays(targetYear, targetMonth)) {
      if (targetYear === maxYear && targetMonth === 12) {
        targetDay = getJalaliMonthDays(targetYear, targetMonth);
        break;
      }
      targetDay -= getJalaliMonthDays(targetYear, targetMonth);
      targetMonth += 1;
      if (targetMonth > 12) {
        targetMonth = 1;
        targetYear += 1;
      }
    }

    setMonthYear(targetYear, targetMonth, targetDay, true);
  }

  function selectDay(day: number) {
    onChange(formatJalaliDate(viewYear, viewMonth, day));
    closePicker(true);
  }

  function onPanelKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePicker(true);
    }
  }

  function onGridKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        moveByDays(1);
        break;
      case "ArrowRight":
        e.preventDefault();
        moveByDays(-1);
        break;
      case "ArrowDown":
        e.preventDefault();
        moveByDays(7);
        break;
      case "ArrowUp":
        e.preventDefault();
        moveByDays(-7);
        break;
      case "Home":
        e.preventDefault();
        setFocusedDay(1);
        dayRefs.current.get(1)?.focus();
        break;
      case "End":
        e.preventDefault();
        setFocusedDay(daysInMonth);
        dayRefs.current.get(daysInMonth)?.focus();
        break;
      case "PageUp":
        e.preventDefault();
        shiftMonth(-1, focusedDay, true);
        break;
      case "PageDown":
        e.preventDefault();
        shiftMonth(1, focusedDay, true);
        break;
    }
  }

  const canGoPrev = !(viewYear === JALALI_YEAR_MIN && viewMonth === 1);
  const canGoNext = !(viewYear === maxYear && viewMonth === 12);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => (open ? closePicker(false) : openPicker())}
        className={cn(
          "flex h-11 w-full items-center justify-between gap-2 rounded-md border bg-card px-3 text-start text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
          invalid ? "border-danger" : "border-border",
        )}
      >
        {selected ? (
          <span className="flex min-w-0 items-baseline gap-2 truncate">
            <span className="font-medium text-foreground">
              {toFaDigits(selected.day)} {PERSIAN_MONTHS[selected.month - 1]} {toFaDigits(selected.year)}
            </span>
            <span className="text-xs text-muted-foreground">
              ({toFaDigits(formatJalaliDate(selected.year, selected.month, selected.day))})
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">{placeholder}</span>
        )}
        <Calendar size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="انتخاب تاریخ تولد شمسی"
          dir="rtl"
          onKeyDown={onPanelKeyDown}
          className="mt-2 rounded-lg border border-border bg-card p-3 shadow-paper"
        >
          <div className="mb-3 flex items-center gap-1.5">
            <button
              type="button"
              aria-label="ماه قبل"
              disabled={!canGoPrev}
              onClick={() => shiftMonth(-1)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-background text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>

            <select
              aria-label="ماه"
              value={viewMonth}
              onChange={(e) => setMonthYear(viewYear, Number(e.target.value))}
              className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              {PERSIAN_MONTHS.map((name, index) => (
                <option key={name} value={index + 1} className="bg-card text-foreground">
                  {name}
                </option>
              ))}
            </select>

            <select
              aria-label="سال"
              value={viewYear}
              onChange={(e) => setMonthYear(Number(e.target.value), viewMonth)}
              className="h-9 w-[5.25rem] shrink-0 rounded-md border border-border bg-background px-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              {years.map((y) => (
                <option key={y} value={y} className="bg-card text-foreground">
                  {toFaDigits(y)}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-label="ماه بعد"
              disabled={!canGoNext}
              onClick={() => shiftMonth(1)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-background text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
          </div>

          <div
            role="grid"
            aria-label={`${PERSIAN_MONTHS[viewMonth - 1]} ${toFaDigits(viewYear)}`}
            onKeyDown={onGridKeyDown}
            className="space-y-1"
          >
            <div role="row" className="grid grid-cols-7 gap-1 text-center">
              {PERSIAN_WEEKDAYS.map((wd) => (
                <div
                  key={wd.full}
                  role="columnheader"
                  aria-label={wd.full}
                  title={wd.full}
                  className="py-1 text-[11px] font-semibold text-muted-foreground"
                >
                  {wd.short}
                </div>
              ))}
            </div>

            {weeks.map((week, rowIndex) => (
              <div key={rowIndex} role="row" className="grid grid-cols-7 gap-1">
                {week.map((day, colIndex) => {
                  if (day === null) {
                    return <div key={`empty-${rowIndex}-${colIndex}`} role="gridcell" aria-hidden="true" className="h-9" />;
                  }

                  const isSelected = selected?.year === viewYear && selected?.month === viewMonth && selected?.day === day;
                  const isToday = today?.year === viewYear && today?.month === viewMonth && today?.day === day;

                  return (
                    <div key={day} role="gridcell" aria-selected={isSelected}>
                      <button
                        ref={(el) => {
                          if (el) dayRefs.current.set(day, el);
                          else dayRefs.current.delete(day);
                        }}
                        type="button"
                        tabIndex={focusedDay === day ? 0 : -1}
                        aria-label={`${toFaDigits(day)} ${PERSIAN_MONTHS[viewMonth - 1]} ${toFaDigits(viewYear)}`}
                        aria-current={isToday ? "date" : undefined}
                        onFocus={() => setFocusedDay(day)}
                        onClick={() => selectDay(day)}
                        className={cn(
                          "flex h-9 w-full items-center justify-center rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                          isSelected
                            ? "bg-primary font-bold text-primary-foreground shadow-sm"
                            : isToday
                              ? "border border-primary/60 font-semibold text-primary hover:bg-muted"
                              : "text-foreground hover:bg-muted",
                        )}
                      >
                        {toFaDigits(day)}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-xs">
            {selected ? (
              <button
                type="button"
                onClick={() => onChange("")}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <X size={13} aria-hidden="true" />
                پاک کردن
              </button>
            ) : (
              <span className="text-muted-foreground">با کلیدهای جهت‌نما حرکت کنید</span>
            )}
            <button
              type="button"
              onClick={() => closePicker(true)}
              className="rounded px-2.5 py-1 font-medium text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              بستن
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
