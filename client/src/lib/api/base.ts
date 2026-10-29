export const baseURL = import.meta.env.VITE_APP_SERVER as string
export const apiPrefix = '/api/v1'

export type ErrorResponse = { status: number; message: string }

export type ResponseMeta = {
    page: number
    limit: number
    total: number
    totalPages: number
}

export type AxiosResponse<T> = {
    success: boolean
    message: string
    data: T
    meta?: ResponseMeta
}

export function resolveImage(image: string | null | undefined): string {
    if (!image) return '/placeholder.jpg'
    if (image.startsWith('http://') || image.startsWith('https://')) return image
    if (image.startsWith('/uploads/')) return `${baseURL}${image}`
    return image
}
