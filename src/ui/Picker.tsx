import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from './Icon';

export interface PickerOption {
  value: string;
  label: string;
}

interface PickerProps {
  id?: string;
  value: string;
  options: PickerOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  /** Accessible name for the trigger. */
  label?: string;
  /** Shows a filter box inside the menu (useful for long model lists). */
  searchable?: boolean;
  disabled?: boolean;
  emptyText?: string;
}

const MENU_MAX = 232;
const GAP = 6;

interface Placement {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

/**
 * A styled listbox. The menu is positioned with `position: fixed` and measured
 * from the trigger, so it is not clipped by the settings card's `overflow:
 * hidden` and it flips upwards when there is no room below.
 */
export function Picker({
  id,
  value,
  options,
  onChange,
  placeholder = '请选择',
  label,
  searchable,
  disabled,
  emptyText = '没有匹配项',
}: PickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<Placement | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = options.find((option) => option.value === value);
  const withFilter = Boolean(searchable) && options.length > 7;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle),
    );
  }, [options, query]);

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - GAP - 8;
    const above = rect.top - GAP - 8;
    const up = below < Math.min(MENU_MAX, 132) && above > below;
    // The menu is anchored to the edge it grows away from, so a flip needs no
    // knowledge of its real height.
    const maxHeight = Math.max(96, Math.min(MENU_MAX, up ? above : below));

    setPlacement({
      left: Math.round(rect.left),
      width: Math.round(rect.width),
      ...(up ? { bottom: Math.round(window.innerHeight - rect.top + GAP) } : { top: Math.round(rect.bottom + GAP) }),
      maxHeight,
    });
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    place();
    setQuery('');
    const index = options.findIndex((option) => option.value === value);
    setActive(index >= 0 ? index : 0);
    setOpen(true);
  }, [disabled, options, place, value]);

  const closeMenu = useCallback((focusTrigger = false) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  }, []);

  const choose = useCallback(
    (next: string) => {
      onChange(next);
      closeMenu(true);
    },
    [closeMenu, onChange],
  );

  // Reposition while open, and close on any outside click.
  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      closeMenu();
    };
    const onViewportChange = () => place();

    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open, place, closeMenu]);

  useEffect(() => {
    if (!open) return;
    const target = withFilter ? searchRef.current : menuRef.current;
    target?.focus({ preventScroll: true });
  }, [open, withFilter]);

  // Keep the highlighted row visible while arrowing through a long list.
  useEffect(() => {
    if (!open) return;
    const node = menuRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    node?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      if (!open) return;
      event.preventDefault();
      closeMenu(true);
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      if (filtered.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + delta + filtered.length) % filtered.length);
      return;
    }

    if (event.key === 'Enter' && open) {
      const option = filtered[active];
      if (!option) return;
      event.preventDefault();
      choose(option.value);
    }
  };

  return (
    <div className="picker">
      <button
        id={id}
        ref={triggerRef}
        type="button"
        className="picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className={selected ? 'picker-value' : 'picker-placeholder'}>
          {selected ? selected.label : placeholder}
        </span>
        <Icon name="chevronDown" size={13} />
      </button>

      {open && placement ? (
        <div
          ref={menuRef}
          className="picker-menu"
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          style={{
            left: placement.left,
            width: placement.width,
            top: placement.top,
            bottom: placement.bottom,
            maxHeight: placement.maxHeight,
          }}
          onKeyDown={handleKeyDown}
        >
          {withFilter ? (
            <div className="picker-search">
              <input
                ref={searchRef}
                className="picker-search-input"
                value={query}
                placeholder="搜索…"
                spellCheck={false}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
              />
            </div>
          ) : null}

          <div className="picker-list">
            {filtered.length === 0 ? <div className="picker-empty">{emptyText}</div> : null}
            {filtered.map((option, index) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                data-active={index === active}
                className="picker-option"
                title={option.label}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option.value)}
              >
                <span className="picker-option-label">{option.label}</span>
                {option.value === value ? <Icon name="check" size={13} /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}