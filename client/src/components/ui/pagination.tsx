import * as React from 'react'
import { cn } from 'cn'

import { Button } from '@/components/ui/button'
import { ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon } from 'lucide-react'

function PaginationContent({ className, ...props }: React.ComponentProps<'ul'>) {
    return <ul data-slot="pagination-content" className={cn('flex items-center gap-1', className)} {...props} />
}

function PaginationItem({ ...props }: React.ComponentProps<'li'>) {
    return <li data-slot="pagination-item" {...props} />
}

type PaginationLinkProps = {
    isActive?: boolean
} & React.ComponentProps<typeof Button>

function PaginationLink({ className, isActive, size = 'icon', ...props }: PaginationLinkProps) {
    return (
        <Button
            type="button"
            variant={isActive ? 'outline' : 'ghost'}
            size={size}
            aria-current={isActive ? 'page' : undefined}
            data-slot="pagination-link"
            data-active={isActive}
            className={cn(className)}
            {...props}
        />
    )
}

function PaginationPrevious({ className, text = 'Previous', ...props }: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
    return (
        <PaginationLink aria-label="Go to previous page" size="default" className={cn('pl-2!', className)} {...props}>
            <ChevronLeftIcon data-icon="inline-start" />
            <span className="hidden sm:block">{text}</span>
        </PaginationLink>
    )
}

function PaginationNext({ className, text = 'Next', ...props }: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
    return (
        <PaginationLink aria-label="Go to next page" size="default" className={cn('pr-2!', className)} {...props}>
            <span className="hidden sm:block">{text}</span>
            <ChevronRightIcon data-icon="inline-end" />
        </PaginationLink>
    )
}

function PaginationEllipsis({ className, ...props }: React.ComponentProps<'span'>) {
    return (
        <span
            aria-hidden
            data-slot="pagination-ellipsis"
            className={cn("flex size-9 items-center justify-center [&_svg:not([class*='size-'])]:size-4", className)}
            {...props}
        >
            <MoreHorizontalIcon />
            <span className="sr-only">More pages</span>
        </span>
    )
}

function buildPageSlots(page: number, totalPages: number): (number | 'ellipsis-start' | 'ellipsis-end')[] {
    if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, index) => index + 1)
    }

    if (page <= 4) {
        return [1, 2, 3, 4, 5, 'ellipsis-end', totalPages]
    }

    if (page >= totalPages - 3) {
        return [1, 'ellipsis-start', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
    }

    return [1, 'ellipsis-start', page - 1, page, page + 1, 'ellipsis-end', totalPages]
}

function Pagination({
    page,
    totalPages,
    onPageChange,
    className,
    ...props
}: React.ComponentProps<'nav'> & {
    page: number
    totalPages: number
    onPageChange: (page: number) => void
}) {
    if (!Number.isFinite(totalPages) || totalPages <= 1) return null

    const safeTotalPages = Math.trunc(totalPages)
    const safePage = Number.isFinite(page) ? Math.trunc(page) : 1
    const currentPage = Math.min(Math.max(1, safePage), safeTotalPages)
    const slots = buildPageSlots(currentPage, safeTotalPages)

    return (
        <nav aria-label="pagination" data-slot="pagination" className={cn('mx-auto flex w-full justify-center', className)} {...props}>
            <PaginationContent>
                <PaginationItem>
                    <PaginationPrevious disabled={currentPage <= 1} onClick={() => onPageChange(currentPage - 1)} />
                </PaginationItem>

                {slots.map((slot) =>
                    typeof slot === 'number' ? (
                        <PaginationItem key={slot}>
                            <PaginationLink
                                isActive={slot === currentPage}
                                onClick={() => {
                                    if (slot !== page) onPageChange(slot)
                                }}
                            >
                                {slot}
                            </PaginationLink>
                        </PaginationItem>
                    ) : (
                        <PaginationItem key={slot}>
                            <PaginationEllipsis />
                        </PaginationItem>
                    ),
                )}

                <PaginationItem>
                    <PaginationNext disabled={currentPage >= safeTotalPages} onClick={() => onPageChange(currentPage + 1)} />
                </PaginationItem>
            </PaginationContent>
        </nav>
    )
}

export { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious }
