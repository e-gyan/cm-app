import React, { useState, useEffect, useRef } from "react";

interface SmoothNumberInputProps {
  value: number | "" | undefined;
  onChange: (next: number) => void;
  onEmptyChange?: () => void;
  allowEmpty?: boolean;
  min?: number;
  max?: number;
  fallback?: number;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

/**
 * Numeric text box that lets users type, backspace to empty, and edit freely
 * without snapping back to a fallback value mid-keystroke.
 */
export const SmoothNumberInput: React.FC<SmoothNumberInputProps> = ({
  value,
  onChange,
  onEmptyChange,
  allowEmpty = false,
  min,
  max,
  fallback = 0,
  placeholder,
  className = "",
  disabled = false,
  ariaLabel,
}) => {
  const formatProp = (v: number | "" | undefined) =>
    v === "" || v === undefined || v === null || Number.isNaN(v) ? "" : String(v);

  const [draft, setDraft] = useState<string>(() => formatProp(value));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(formatProp(value));
    }
  }, [value]);

  const clamp = (n: number): number => {
    let out = n;
    if (typeof min === "number" && out < min) out = min;
    if (typeof max === "number" && out > max) out = max;
    return out;
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      disabled={disabled}
      value={draft}
      placeholder={placeholder}
      onFocus={() => {
        isFocusedRef.current = true;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        // Allow empty, optional leading minus (only if min < 0), digits, and single decimal point
        const pattern = typeof min === "number" && min >= 0 ? /^\d*\.?\d*$/ : /^-?\d*\.?\d*$/;
        if (!pattern.test(raw)) return;
        setDraft(raw);

        if (raw.trim() === "" || raw === "-" || raw === ".") {
          if (allowEmpty && onEmptyChange) {
            onEmptyChange();
          }
          return;
        }
        const parsed = Number(raw);
        if (!Number.isNaN(parsed)) {
          // Only clamp upper bound immediately; let user finish typing multi-digit numbers >= min
          if (typeof min === "number" && parsed < min) {
            return;
          }
          onChange(clamp(parsed));
        }
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        const trimmed = draft.trim();
        if (trimmed === "" || trimmed === "-" || trimmed === ".") {
          if (allowEmpty) {
            setDraft("");
            if (onEmptyChange) onEmptyChange();
            return;
          }
          const safe = clamp(fallback);
          setDraft(String(safe));
          onChange(safe);
          return;
        }
        const parsed = Number(trimmed);
        if (Number.isNaN(parsed)) {
          const safe = clamp(fallback);
          setDraft(String(safe));
          onChange(safe);
          return;
        }
        const clamped = clamp(parsed);
        setDraft(String(clamped));
        onChange(clamped);
      }}
      className={className}
    />
  );
};

interface SmoothTextInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  debounceMs?: number;
  maxLength?: number;
  ariaLabel?: string;
}

/**
 * Text input that preserves cursor position and smooth erasing even when
 * its parent persists changes instantly to cache/cloud.
 */
export const SmoothTextInput: React.FC<SmoothTextInputProps> = ({
  value,
  onChange,
  placeholder,
  className = "",
  disabled = false,
  debounceMs = 220,
  maxLength,
  ariaLabel,
}) => {
  const [draft, setDraft] = useState<string>(value || "");
  const isFocusedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestOnChange = useRef(onChange);
  latestOnChange.current = onChange;

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(value || "");
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <input
      type="text"
      aria-label={ariaLabel}
      disabled={disabled}
      maxLength={maxLength}
      value={draft}
      placeholder={placeholder}
      onFocus={() => {
        isFocusedRef.current = true;
      }}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        if (timerRef.current) clearTimeout(timerRef.current);
        if (debounceMs <= 0) {
          latestOnChange.current(next);
        } else {
          timerRef.current = setTimeout(() => {
            latestOnChange.current(next);
          }, debounceMs);
        }
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        if (draft !== (value || "")) {
          latestOnChange.current(draft);
        }
      }}
      className={className}
    />
  );
};

interface SmoothTextareaProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
  disabled?: boolean;
  debounceMs?: number;
}

export const SmoothTextarea: React.FC<SmoothTextareaProps> = ({
  value,
  onChange,
  placeholder,
  rows = 2,
  className = "",
  disabled = false,
  debounceMs = 220,
}) => {
  const [draft, setDraft] = useState<string>(value || "");
  const isFocusedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestOnChange = useRef(onChange);
  latestOnChange.current = onChange;

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(value || "");
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <textarea
      rows={rows}
      disabled={disabled}
      value={draft}
      placeholder={placeholder}
      onFocus={() => {
        isFocusedRef.current = true;
      }}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        if (timerRef.current) clearTimeout(timerRef.current);
        if (debounceMs <= 0) {
          latestOnChange.current(next);
        } else {
          timerRef.current = setTimeout(() => {
            latestOnChange.current(next);
          }, debounceMs);
        }
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        if (draft !== (value || "")) {
          latestOnChange.current(draft);
        }
      }}
      className={className}
    />
  );
};
