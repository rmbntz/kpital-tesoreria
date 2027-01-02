import type { KeyboardEvent } from 'react';

const FOCUSABLE_FIELD_SELECTOR =
  'input:not([disabled]):not([type="hidden"]):not([type="file"]):not([type="button"]):not([type="submit"]), select:not([disabled]), textarea:not([disabled])';

const PRIMARY_SUBMIT_SELECTOR =
  'button[data-primary-submit="true"]:not([disabled]), button[type="submit"]:not([disabled])';

function isVisible(el: HTMLElement): boolean {
  if (el.offsetParent !== null) return true;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Convierte la tecla Enter en navegación tipo Tab (estilo Excel) dentro de un formulario o contenedor.
 * - Ignora eventos cuando el foco ya está en un <button>.
 * - En <textarea>, Shift + Enter inserta un salto de línea normal; Enter solo avanza al siguiente campo.
 * - En el último campo enfocable, mueve el foco al botón principal de envío sin disparar el submit.
 */
export function handleFormEnterAsTab(
  e: KeyboardEvent<HTMLElement>,
  explicitContainer?: HTMLElement | null
): void {
  if (e.key !== 'Enter') return;
  if (e.nativeEvent.isComposing) return;

  const target = e.target as HTMLElement | null;
  if (!target) return;

  const tag = target.tagName.toLowerCase();
  // No interferir cuando el foco está sobre un botón, enlace o switch
  if (tag === 'button' || tag === 'a' || target.getAttribute('role') === 'switch') {
    return;
  }

  // Solo interceptar dentro de input, select o textarea
  if (tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
    return;
  }

  // En textarea, permitir salto de línea con Shift + Enter
  if (tag === 'textarea' && e.shiftKey) {
    return;
  }

  e.preventDefault();

  const container = explicitContainer ?? e.currentTarget;
  const fields = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_FIELD_SELECTOR)
  ).filter((el) => isVisible(el) && !(el as HTMLInputElement).readOnly);

  const currentIndex = fields.indexOf(target);
  if (currentIndex === -1) return;

  const nextField = fields[currentIndex + 1];
  if (nextField) {
    nextField.focus();
    const nextTag = nextField.tagName.toLowerCase();
    if (
      (nextTag === 'input' || nextTag === 'textarea') &&
      typeof (nextField as HTMLInputElement).select === 'function'
    ) {
      try {
        (nextField as HTMLInputElement).select();
      } catch {
        // Algunos tipos de input no soportan select()
      }
    }
    return;
  }

  // Último campo: enfocar el botón principal de envío SIN enviarlo automáticamente
  const submitBtn = container.querySelector<HTMLButtonElement>(PRIMARY_SUBMIT_SELECTOR);
  submitBtn?.focus();
}
