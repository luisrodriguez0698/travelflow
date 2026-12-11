import { toast } from '@/lib/toast';

// Campos obligatorios en todo el sistema. El <Label> que lleva "*" queda marcado
// con data-required; checkRequired() busca su campo, y si esta vacio lo pinta de
// rojo, pone "Este campo es obligatorio" debajo (CSS en globals.css), lleva la
// pantalla al primero que falta y avisa cuales son. El rojo se quita solo en
// cuanto la persona lo llena.
//
// Uso en el guardar de un formulario:  if (!checkRequired()) return;
// Selectores propios (botones con role="combobox"): data-empty={!valor}

const CONTROLS = [
  'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color])',
  'textarea',
  'select',
  'button[role="combobox"]',
  '[data-required-control]',
].join(',');

const MESSAGE = 'Este campo es obligatorio';
const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING

const isVisible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & FOLLOWING) !== 0;

/** El campo de una etiqueta (por htmlFor, dentro de ella o el siguiente en su contenedor) y ese contenedor. */
function fieldFor(label: HTMLLabelElement): { control: HTMLElement; wrapper: HTMLElement } | null {
  if (label.htmlFor) {
    const byId = document.getElementById(label.htmlFor);
    if (byId && byId.matches(CONTROLS)) return { control: byId, wrapper: label.parentElement ?? byId };
  }
  const nested = label.querySelector<HTMLElement>(CONTROLS);
  if (nested) return { control: nested, wrapper: label };

  // Sube hasta dos niveles (la etiqueta puede venir en una fila con su ayuda)
  let scope = label.parentElement;
  for (let level = 0; scope && level < 2; level++, scope = scope.parentElement) {
    const nextLabel = Array.from(scope.querySelectorAll('label')).find((l) => l !== label && follows(label, l));
    for (const el of Array.from(scope.querySelectorAll<HTMLElement>(CONTROLS))) {
      if (!follows(label, el)) continue;
      // Si antes viene otra etiqueta, ese campo es de ella
      if (nextLabel && !follows(el, nextLabel)) break;
      return { control: el, wrapper: scope };
    }
    if (nextLabel) break;
  }
  return null;
}

/** null = no sabemos leerlo (no se valida). */
function isEmpty(el: HTMLElement): boolean | null {
  const flag = el.getAttribute('data-empty');
  if (flag !== null) return flag === 'true';
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return el.value.trim() === '';
  }
  // Select de Radix: sin valor elegido trae data-placeholder
  if (el.getAttribute('role') === 'combobox') return el.hasAttribute('data-placeholder');
  return null;
}

function clear(control: HTMLElement, wrapper: HTMLElement) {
  control.removeAttribute('aria-invalid');
  wrapper.removeAttribute('data-field-invalid');
}

/** Correo o dato con formato equivocado (p. ej. un correo sin @). */
const badFormat = (el: HTMLElement) => el instanceof HTMLInputElement && el.value.trim() !== '' && el.validity.typeMismatch;

function mark(control: HTMLElement, wrapper: HTMLElement, message = MESSAGE) {
  control.setAttribute('aria-invalid', 'true');
  wrapper.setAttribute('data-field-invalid', message);
  // En cuanto se llena (bien), se quita el rojo
  const recheck = () => {
    if (!control.isConnected || (isEmpty(control) === false && !badFormat(control))) {
      clear(control, wrapper);
      observer.disconnect();
      wrapper.removeEventListener('input', recheck);
      wrapper.removeEventListener('change', recheck);
    }
  };
  const observer = new MutationObserver(recheck);
  observer.observe(wrapper, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-empty', 'data-placeholder', 'value'] });
  wrapper.addEventListener('input', recheck);
  wrapper.addEventListener('change', recheck);
}

/** Donde buscar: el dialogo abierto de mas arriba o, si no hay, la pagina. */
function defaultRoot(): ParentNode {
  const dialogs = document.querySelectorAll('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]');
  return dialogs[dialogs.length - 1] ?? document.querySelector('main') ?? document.body;
}

const nameOf = (label: HTMLElement) => (label.textContent ?? '').replace(/\(obligatorio\)|\*/g, '').replace(/\s+/g, ' ').trim();

/**
 * Revisa los campos con "*" visibles. true = todo lleno.
 * Si falta algo: los marca en rojo, lleva al primero y avisa (toast).
 */
export function checkRequired(root: ParentNode | null = null, opts: { toast?: boolean } = {}): boolean {
  if (typeof document === 'undefined') return true;
  const scope = root ?? defaultRoot();
  const missing: { control: HTMLElement; name: string }[] = [];

  for (const label of Array.from(scope.querySelectorAll<HTMLLabelElement>('label[data-required]'))) {
    if (!isVisible(label)) continue;
    const field = fieldFor(label);
    if (!field) continue;
    const { control, wrapper } = field;
    if (control.matches(':disabled, [aria-disabled="true"], [readonly]') || !isVisible(control)) continue;
    const empty = isEmpty(control);
    if (empty === true) {
      mark(control, wrapper);
      missing.push({ control, name: nameOf(label) });
    } else if (empty === false && badFormat(control)) {
      const email = control.getAttribute('type') === 'email';
      mark(control, wrapper, email ? 'Revisa el correo (ejemplo: nombre@correo.com)' : 'Revisa el formato');
      missing.push({ control, name: nameOf(label) });
    } else if (empty === false) {
      clear(control, wrapper);
    }
  }

  if (missing.length === 0) return true;
  const first = missing[0].control;
  first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  first.focus({ preventScroll: true });
  if (opts.toast !== false) {
    const names = missing.map((m) => m.name).filter(Boolean);
    toast.error(missing.length === 1 ? `Revisa: ${names[0] ?? 'un campo obligatorio'}` : `Revisa ${missing.length} campos obligatorios`, {
      description: missing.length > 1 && names.length ? `${names.join(', ')}. Están marcados en rojo.` : 'Está marcado en rojo.',
    });
  }
  return false;
}
