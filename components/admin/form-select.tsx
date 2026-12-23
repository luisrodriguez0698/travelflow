'use client';

import { useState } from 'react';
import { SelectField, type SelectOption } from '@/components/ui/select-field';

/**
 * Lista con el diseño de la app para formularios del servidor (GET): guarda el
 * valor en un campo oculto con `name` y, si se pide, envia el formulario al elegir.
 */
export function FormSelect({
  name,
  defaultValue = '',
  options,
  autoSubmit = false,
  className,
  'aria-label': ariaLabel,
}: {
  name: string;
  defaultValue?: string;
  options: SelectOption[];
  autoSubmit?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  return (
    <span className="contents">
      <input type="hidden" name={name} value={value} />
      <SelectField
        value={value}
        aria-label={ariaLabel}
        className={className}
        options={options}
        onChange={(v) => {
          setValue(v);
          if (!autoSubmit) return;
          // Espera a que el campo oculto tenga el valor nuevo antes de enviar
          requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)?.form?.requestSubmit());
        }}
      />
    </span>
  );
}
