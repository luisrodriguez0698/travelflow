import gsap from 'gsap';

/**
 * Animacion de entrada segura: igual que gsap.from, pero al terminar no deja
 * estilos puestos y, si el celular pausa la animacion (pestaña en segundo plano,
 * ahorro de bateria, volver con "atras"), a los pocos segundos la termina sola.
 * Asi ningun elemento se queda invisible (opacity 0) ni ocupando espacio en blanco.
 */
export function revealFrom(targets: gsap.TweenTarget, vars: gsap.TweenVars): gsap.core.Tween {
  const tween = gsap.from(targets, { clearProps: 'transform,opacity', ...vars });
  const timer = setTimeout(() => {
    if (tween.isActive() || tween.progress() < 1) tween.progress(1);
  }, 3000);
  tween.eventCallback('onComplete', () => {
    clearTimeout(timer);
    if (typeof vars.onComplete === 'function') vars.onComplete.call(tween);
  });
  return tween;
}
