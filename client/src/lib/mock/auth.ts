import type { UserRecord } from './db'
import { db, DEMO_OTP, persist } from './db'
import { now, sleep, uid } from './utils'

/**
 * Emulates the subset of better-auth's `/api/auth/*` endpoints the UI uses.
 * Plugged into the better-auth client through `fetchOptions.customFetchImpl`.
 */

const SESSION_KEY = 'shiplet:mock-session'

type StoredSession = { id: string; token: string; userId: string; createdAt: string; expiresAt: string }

function readSession(): StoredSession | null {
    try {
        const raw = localStorage.getItem(SESSION_KEY)
        if (!raw) return null
        const session = JSON.parse(raw) as StoredSession
        if (new Date(session.expiresAt).getTime() < Date.now()) return null
        return session
    } catch {
        return null
    }
}

export function getSessionUser(): UserRecord | null {
    const session = readSession()
    return session ? (db.users.find((u) => u.id === session.userId) ?? null) : null
}

const publicUser = ({ password: _password, ...user }: UserRecord) => user

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const fail = (status: number, code: string, message: string) => json(status, { code, message })

export async function mockAuthFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    await sleep(250 + Math.random() * 250)

    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const path = url.pathname.replace(/^.*\/api\/auth/, '')
    const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : {}

    const session = readSession()
    const user = getSessionUser()

    switch (path) {
        case '/get-session': {
            if (!session || !user) return json(200, null)
            return json(200, { session: { ...session, updatedAt: session.createdAt, ipAddress: null, userAgent: null }, user: publicUser(user) })
        }

        case '/sign-in/email': {
            const match = db.users.find((u) => u.email.toLowerCase() === String(body.email ?? '').toLowerCase())
            if (!match || match.password !== body.password) return fail(401, 'INVALID_EMAIL_OR_PASSWORD', 'Invalid email or password')
            if (match.banned) return fail(403, 'BANNED_USER', 'This account has been suspended')
            const stored: StoredSession = {
                id: uid('ses_'),
                token: uid('tok_'),
                userId: match.id,
                createdAt: now(),
                expiresAt: new Date(Date.now() + (body.rememberMe === false ? 1 : 7) * 86_400_000).toISOString(),
            }
            localStorage.setItem(SESSION_KEY, JSON.stringify(stored))
            sessionStorage.removeItem('shiplet:signed-out')
            return json(200, { redirect: false, token: stored.token, user: publicUser(match) })
        }

        case '/sign-out': {
            localStorage.removeItem(SESSION_KEY)
            sessionStorage.setItem('shiplet:signed-out', '1')
            return json(200, { success: true })
        }

        case '/email-otp/request-password-reset':
        case '/forget-password/email-otp':
        case '/email-otp/send-verification-otp': {
            // Real servers don't reveal whether an email exists — neither do we.
            return json(200, { success: true })
        }

        case '/email-otp/check-verification-otp': {
            if (body.otp !== DEMO_OTP) return fail(400, 'INVALID_OTP', 'Invalid or expired code')
            return json(200, { success: true })
        }

        case '/email-otp/verify-email': {
            if (body.otp !== DEMO_OTP) return fail(400, 'INVALID_OTP', 'Invalid or expired code')
            const target = db.users.find((u) => u.email === body.email)
            if (target) {
                target.emailVerified = true
                persist()
            }
            return json(200, { status: true, token: null, user: target ? publicUser(target) : null })
        }

        case '/email-otp/reset-password': {
            if (body.otp !== DEMO_OTP) return fail(400, 'INVALID_OTP', 'Invalid or expired code')
            const target = db.users.find((u) => u.email.toLowerCase() === String(body.email ?? '').toLowerCase())
            if (!target) return fail(400, 'INVALID_OTP', 'Invalid or expired code')
            target.password = body.password
            target.updatedAt = now()
            persist()
            return json(200, { success: true })
        }

        case '/change-password': {
            if (!user) return fail(401, 'UNAUTHORIZED', 'Unauthorized')
            if (user.password !== body.currentPassword) return fail(400, 'INVALID_PASSWORD', 'Current password is incorrect')
            user.password = body.newPassword
            user.updatedAt = now()
            persist()
            return json(200, { token: null, user: publicUser(user) })
        }

        case '/update-user': {
            if (!user) return fail(401, 'UNAUTHORIZED', 'Unauthorized')
            if (body.name !== undefined) user.name = body.name
            if (body.image !== undefined) user.image = body.image
            user.updatedAt = now()
            persist()
            return json(200, { status: true })
        }

        default:
            return fail(404, 'NOT_FOUND', `No mock auth route for ${path}`)
    }
}
