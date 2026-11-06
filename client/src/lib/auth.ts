import { toast } from '@/components/ui/toast'
import { baseURL, isMockMode } from '@/lib/api/base'
import { mockAuthFetch } from '@/lib/mock'
import { queryClient } from '@/lib/query-client'
import { emailOTPClient, inferAdditionalFields } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'

export const auth = createAuthClient({
    fetchOptions: {
        customFetchImpl: isMockMode ? mockAuthFetch : undefined,
        onError: (error: { error: { message?: string } }) => {
            toast.add({
                type: 'error',
                title: error.error.message || 'Authentication error',
            })
        },
    },
    baseURL,
    plugins: [
        emailOTPClient(),
        inferAdditionalFields({
            user: {
                role: {
                    type: 'string',
                    defaultValue: 'ADMIN',
                },
                banned: {
                    type: 'boolean',
                    defaultValue: false,
                },
            },
        }),
    ],
})

export type Session = typeof auth.$Infer.Session

export const SessionKey = ['session'] as const

export async function getSessionQuery() {
    return queryClient.fetchQuery({
        queryKey: SessionKey,
        queryFn: async () => {
            const { data, error } = await auth.getSession()
            if (error) throw error
            return data
        },
        staleTime: 30_000,
    })
}
