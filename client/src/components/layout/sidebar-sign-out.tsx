import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from '@/components/ui/toast'
import { auth, SessionKey } from '@/lib/auth'
import { queryClient } from '@/lib/query-client'
import { useNavigate } from '@tanstack/react-router'
import { useState, useTransition } from 'react'
import { Logout6 } from 'reicon-react'

export function SidebarSignOut() {
    const navigate = useNavigate()
    const [isPending, startTransition] = useTransition()
    const [open, setOpen] = useState(false)

    return (
        <>
            <div className="flex items-center justify-center pb-2">
                <button
                    type="button"
                    aria-label="Sign out"
                    title="Sign out"
                    onClick={() => setOpen(true)}
                    className="bg-destructive/10 text-destructive hover:bg-destructive/20 flex size-10 items-center justify-center rounded-full transition-colors"
                >
                    <Logout6 className="size-4" />
                </button>
            </div>

            <AlertDialog open={open} onOpenChange={setOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Do you really want to sign out? You will need to sign in again to access the dashboard.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                                startTransition(async () => {
                                    await auth.signOut(
                                        {},
                                        {
                                            onSuccess: () => {
                                                queryClient.setQueryData(SessionKey, null)
                                                toast.add({ type: 'info', title: 'Signed out' })
                                                navigate({ to: '/signin' })
                                            },
                                        },
                                    )
                                })
                            }
                            disabled={isPending}
                        >
                            {isPending ? 'Signing out...' : 'Sign out'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
