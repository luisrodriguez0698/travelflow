// Cambio de tema claro/oscuro con un circulo que se expande desde el boton (View
// Transitions API). Si el navegador no lo soporta, o la persona pidio menos
// movimiento, cambia al instante como siempre.

type Theme = 'light' | 'dark';

export function switchTheme(setTheme: (theme: string) => void, next: Theme, origin?: Element | null) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce) {
    setTheme(next);
    return;
  }

  // Centro del circulo: el boton que se toco (o la esquina de arriba a la derecha)
  const rect = origin?.getBoundingClientRect();
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth - 40;
  const y = rect ? rect.top + rect.height / 2 : 32;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement;
  root.style.setProperty('--tf-vt-x', `${x}px`);
  root.style.setProperty('--tf-vt-y', `${y}px`);
  root.style.setProperty('--tf-vt-r', `${r}px`);

  doc.startViewTransition(() => {
    // La clase se pone aqui mismo (next-themes la aplica despues de renderizar, tarde para la captura)
    root.classList.toggle('dark', next === 'dark');
    root.classList.toggle('light', next === 'light');
    root.style.colorScheme = next;
    setTheme(next);
  });
}
