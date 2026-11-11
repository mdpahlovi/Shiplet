import { toast } from '@/components/ui/toast'
import { baseURL } from '@/lib/api/base'
import { queryClient } from '@/lib/query-client'
import { queryOptions } from '@tanstack/react-query'
import { createAuthClient } from 'better-auth/react'

export const auth = createAuthClient({
    fetchOptions: {
        onError: (error) => {
            toast.add({
                type: 'error',
                title: error.error.message || 'Authentication error',
            })
        },
    },
    baseURL,
})

export type Session = typeof auth.$Infer.Session

export const SessionKey = ['session'] as const

export const SessionQuery = () =>
    queryOptions({
        queryKey: SessionKey,
        queryFn: async () => {
            const { data, error } = await auth.getSession()
            if (error) throw error
            return data
        },
    })

export async function getSessionQuery() {
    return queryClient.query(SessionQuery())
}
