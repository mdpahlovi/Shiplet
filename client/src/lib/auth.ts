import { toast } from '@/components/ui/toast'
import { baseURL } from '@/lib/api'
import { queryClient } from '@/main'
import { inferAdditionalFields } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'

export const auth = createAuthClient({
    fetchOptions: {
        onError: (error) => {
            toast.add({
                type: 'error',
                title: error.error.message,
            })
        },
    },
    baseURL,
    plugins: [
        inferAdditionalFields({
            user: {
                role: {
                    type: 'string',
                    defaultValue: 'CUSTOMER',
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

export const SessionKey = ['session']

export async function getSessionQuery() {
    return queryClient.query({
        queryKey: SessionKey,
        queryFn: async () => {
            const { data, error } = await auth.getSession()
            if (error) throw error
            return data
        },
    })
}
