// Que botones cuentan como "guardar" para la palomita verde (ver SaveFeedbackHost).

const SAVE_WORDS = /^(guardar|crear|registrar|actualizar|confirmar|aplicar|agregar|añadir|enviar|convertir|duplicar|publicar)/i;

/** Texto del boton (y su tipo): Guardar, Crear cliente, Registrar abono… o cualquier submit con texto. */
export function isSaveLabel(text: string, type?: string): boolean {
  const t = text.trim();
  return SAVE_WORDS.test(t) || (type === 'submit' && t.length > 0);
}
