import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

// DESIGN.md 단추: 채운 파랑은 확정 동작 하나(default), 판단 단추는 외곽선(outline), 도구는 면 없는 글(ghost), 글 단추(link)
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "rounded-lg bg-primary font-semibold tracking-[-0.01em] text-primary-foreground hover:bg-blue-hover",
        destructive: "border border-red-ink bg-background text-red-ink hover:bg-g50",
        outline: "border border-g300 bg-background text-g800 hover:bg-g50 hover:text-g900",
        secondary: "bg-g100 text-g900 hover:bg-g300/60",
        ghost: "text-g800 hover:bg-g100 hover:text-g900",
        link: "h-auto px-0 text-xs text-g700 underline-offset-4 hover:text-g900 hover:underline",
      },
      size: {
        default: "h-9 px-3 has-[>svg]:px-2.5",
        xs: "h-7 gap-1 px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-2.5 has-[>svg]:px-2",
        lg: "h-11 px-[1.375rem]",
        icon: "size-9",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
