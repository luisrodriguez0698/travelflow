"use client"

import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const labelVariants = cva(
  "block mb-1.5 text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
)

// Un " *" en el texto de la etiqueta = campo obligatorio: el asterisco sale en
// rojo y la etiqueta queda marcada (data-required) para lib/required-fields.
const STAR = /\s?\*(?=\s|$)/

function Star() {
  return (
    <>
      <span aria-hidden className="text-destructive">*</span>
      <span className="sr-only">(obligatorio)</span>
    </>
  )
}

function withStar(children: React.ReactNode): { nodes: React.ReactNode; found: boolean } {
  let found = false
  const nodes = React.Children.map(children, (child) => {
    if (found || typeof child !== "string" || !STAR.test(child)) return child
    found = true
    const at = child.search(STAR)
    const before = child.slice(0, at)
    const after = child.slice(at).replace(STAR, "")
    return (
      <>
        {before}
        {before && " "}
        <Star />
        {after}
      </>
    )
  })
  return { nodes, found }
}

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> &
    VariantProps<typeof labelVariants> & {
      /** Marca el campo como obligatorio aunque el texto no lleve "*". */
      required?: boolean
    }
>(({ className, children, required, ...props }, ref) => {
  const { nodes, found } = withStar(children)
  return (
    <LabelPrimitive.Root
      ref={ref}
      className={cn(labelVariants(), className)}
      data-required={found || required ? "" : undefined}
      {...props}
    >
      {nodes}
      {required && !found && (
        <>
          {" "}
          <Star />
        </>
      )}
    </LabelPrimitive.Root>
  )
})
Label.displayName = LabelPrimitive.Root.displayName

export { Label }
