import * as React from "react"

import { cn } from "@/lib/utils"

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, inputMode, onWheel, ...props }, ref) => {
    const isNumber = type === "number"
    return (
      <input
        type={type}
        // Montos: en celular/tablet abre el teclado numerico con punto decimal
        inputMode={inputMode ?? (isNumber ? "decimal" : undefined)}
        onWheel={(e) => {
          // En PC la rueda del mouse cambiaba el monto sin querer al bajar la
          // pagina (5000 → 4998). Se suelta el campo y la pagina sigue bajando.
          if (isNumber && document.activeElement === e.currentTarget) e.currentTarget.blur()
          onWheel?.(e)
        }}
        className={cn(
          "flex h-11 w-full rounded-lg border border-transparent bg-muted px-4 py-2.5 text-base sm:text-sm ring-offset-background transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-input focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
