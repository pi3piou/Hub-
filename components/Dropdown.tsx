'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';

/*
 * =========================================================
 * MENU DÉROULANT — le même partout, comme dans l'app iOS
 *
 * Du texte gris suivi d'un petit chevron ; bleu quand tout
 * n'est pas affiché. Sert aux sources (Actus), au Planning, à
 * la Biblio, et au choix de la saison et de la langue.
 *
 * `keepOpen` : le menu reste ouvert pendant qu'on coche
 * plusieurs lignes. Sinon il se ferme au premier choix.
 * =========================================================
 */

export function DropdownItem({
  checked,
  disabled,
  onSelect,
  children,
}: {
  /* Non précisé : simple action, sans coche. */
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked}
      className="dd-item"
      disabled={disabled}
      onClick={onSelect}
    >
      <span className="dd-check" aria-hidden="true">
        {checked ? '✓' : ''}
      </span>
      <span>{children}</span>
    </button>
  );
}

export function DropdownDivider({ title }: { title?: string }) {
  return (
    <div className="dd-divider" role="presentation">
      {title}
    </div>
  );
}

export default function Dropdown({
  title,
  label,
  isActive = false,
  keepOpen = false,
  children,
}: {
  /* Texte affiché : le choix en cours. */
  title: string;
  /* Ce que le menu règle, pour les lecteurs d'écran. */
  label: string;
  isActive?: boolean;
  keepOpen?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  /* Pas la place en dessous : la page monte juste assez pour
     montrer le menu entier, sans faire sortir le bouton. */
  useEffect(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!open || !trigger || !menu) return;

    const bar = document.querySelector('.ios-tabbar')?.getBoundingClientRect();
    const floor = (bar?.height ? bar.top : window.innerHeight) - 12;
    const missing = menu.getBoundingClientRect().bottom - floor;
    const room = trigger.getBoundingClientRect().top - 76;

    if (missing > 0 && room > 0) {
      window.scrollBy({ top: Math.min(missing, room), behavior: 'smooth' });
    }
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div className={'dd' + (open ? ' is-open' : '')} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={'dd-trigger' + (isActive ? ' is-active' : '')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label} : ${title}`}
        onClick={() => setOpen(!open)}
      >
        <span>{title}</span>
        <svg viewBox="0 0 12 8" aria-hidden="true">
          <path d="M1.5 1.5 6 6l4.5-4.5" />
        </svg>
      </button>

      {open && (
        <div ref={menuRef} className="dd-menu" role="menu" aria-label={label} onClick={keepOpen ? undefined : close}>
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}
