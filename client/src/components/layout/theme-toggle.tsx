import { Button } from '@/components/ui/button'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Moon, Sun } from 'reicon-react'

type ViewTransition = {
    ready: Promise<void>
    finished: Promise<void>
    updateCallbackDone: Promise<void>
}

export interface ThemeToggleProps extends Omit<React.ComponentProps<typeof Button>, 'onClick' | 'children'> {
    duration?: number
}

export function ThemeToggle({ duration = 450, className, ...props }: ThemeToggleProps) {
    const [isDark, setIsDark] = useState(() =>
        typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
    )
    const buttonRef = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        const updateTheme = () => {
            setIsDark(document.documentElement.classList.contains('dark'))
        }

        updateTheme()

        const observer = new MutationObserver(updateTheme)
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
        })

        return () => observer.disconnect()
    }, [])

    const toggleTheme = useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const updateDOM = () => {
                const next = !document.documentElement.classList.contains('dark')
                setIsDark(next)
                document.documentElement.classList.toggle('dark', next)
                localStorage.setItem('shiplet-theme', next ? 'dark' : 'light')
            }

            const doc = document as Document & {
                startViewTransition?: (callback: () => void | Promise<void>) => ViewTransition
            }

            const shouldAnimate =
                typeof doc.startViewTransition === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches

            if (!shouldAnimate) {
                updateDOM()
                return
            }

            const target = buttonRef.current ?? e.currentTarget
            const rect = target?.getBoundingClientRect()
            const x = rect ? rect.left + rect.width / 2 : e.clientX || window.innerWidth / 2
            const y = rect ? rect.top + rect.height / 2 : e.clientY || window.innerHeight / 2

            const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))

            const transition = doc.startViewTransition(() => {
                flushSync(() => {
                    updateDOM()
                })
            })

            try {
                await transition.ready

                document.documentElement.animate(
                    {
                        clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
                    },
                    {
                        duration,
                        easing: 'ease-in-out',
                        pseudoElement: '::view-transition-new(root)',
                    },
                )
            } catch {
                // Ignore transitions aborted by rapid subsequent clicks
            }
        },
        [duration],
    )

    return (
        <Button
            ref={buttonRef}
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className={className}
            {...props}
        >
            <Sun className="size-4 dark:hidden" />
            <Moon className="hidden size-4 dark:block" />
        </Button>
    )
}

export const ToggleTheme = ThemeToggle
