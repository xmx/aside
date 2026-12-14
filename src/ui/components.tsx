import { useEffect, useRef, useState } from 'react';
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import { Icon, type IconName } from './Icon';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  icon?: IconName;
};

export function Button({ variant = 'secondary', size = 'md', icon, children, className, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={['btn', `btn-${variant}`, `btn-${size}`, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {icon ? <Icon name={icon} size={size === 'sm' ? 13 : 14} /> : null}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Accessible name, also used as the native tooltip. */
  label: string;
  size?: number;
  active?: boolean;
}

export function IconButton({ icon, label, size = 15, active, className, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      className={['icon-btn', active ? 'is-active' : '', className].filter(Boolean).join(' ')}
      title={label}
      aria-label={label}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}

export function Field({ label, hint, children, htmlFor }: FieldProps) {
  return (
    <div className="field">
      <div className="field-head">
        <label className="field-label" htmlFor={htmlFor}>
          {label}
        </label>
        {hint ? <span className="field-hint">{hint}</span> : null}
      </div>
      {children}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={['input', className].filter(Boolean).join(' ')} {...rest} />;
}

/** Password field with a show/hide toggle. */
export function PasswordInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className='input-with-action'>
      <input
        className={['input', className].filter(Boolean).join(' ')}
        type={visible ? 'text' : 'password'}
        {...rest}
      />
      <IconButton
        icon={visible ? 'eyeOff' : 'eye'}
        label={visible ? '隐藏密钥' : '显示密钥'}
        size={14}
        className='input-action'
        onClick={() => setVisible((value) => !value)}
      />
    </div>
  );
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={['input', 'textarea', className].filter(Boolean).join(' ')} {...rest} />;
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

export function Switch({ checked, onChange, label }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      data-on={checked}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

interface ConfirmButtonProps {
  /** What the button shows before it is armed: a word or an icon. */
  children: ReactNode;
  /** Shown while armed; the second click is the one that acts. */
  confirmLabel: string;
  onConfirm: () => void;
  className?: string;
  /** Accessible name of the action, e.g. `删除会话：订机票`. */
  ariaLabel: string;
  title?: string;
  disabled?: boolean;
  /** How long an armed button waits for the second click. */
  timeout?: number;
}

/**
 * Two-step button for irreversible actions: the first click only arms it, the
 * second one runs `onConfirm`. Clicking elsewhere, Escape, or idling for a few
 * seconds disarms it again, so a stray click can never delete anything.
 */
export function ConfirmButton({
  children,
  confirmLabel,
  onConfirm,
  className,
  ariaLabel,
  title,
  disabled,
  timeout = 4000,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), timeout);
    // Capture phase: the click that lands outside must cancel before it acts.
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && ref.current?.contains(event.target)) return;
      setArmed(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setArmed(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [armed, timeout]);

  return (
    <button
      ref={ref}
      type="button"
      className={className}
      data-armed={armed}
      aria-label={armed ? `确认${ariaLabel}` : ariaLabel}
      title={armed ? '再点一次确认' : title}
      disabled={disabled}
      onBlur={(event) => {
        // Keyboard users move away with Tab, which fires no pointerdown.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setArmed(false);
      }}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}

interface SliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  label: string;
  /** Appended to the number, e.g. `%` or `px`. */
  suffix?: string;
  onChange: (value: number) => void;
}

/** Range input with the fill and the current value drawn by us. */
export function Slider({ value, min, max, step = 1, label, suffix = '', onChange }: SliderProps) {
  const fill = max === min ? 0 : ((value - min) / (max - min)) * 100;
  return (
    <div className="slider">
      <input
        type="range"
        className="slider-input"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        style={{ '--slider-fill': `${fill}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="slider-value">
        {value}
        {suffix}
      </span>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label?: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="segmented-item"
          data-active={option.value === value}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}