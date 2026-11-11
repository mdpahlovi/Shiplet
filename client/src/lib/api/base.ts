export const baseURL = import.meta.env.VITE_APP_SERVER || 'http://localhost:4000'
export const apiPrefix = '/api'

export type ErrorResponse = { status: number; message: string }

type MetaResponse = {
    page: number
    limit: number
    total: number
    totalPages: number
}

type BaseResponse<T> = {
    success: boolean
    message: string
    data: T
}

export type AxiosResponse<T, TMeta extends 'meta' | undefined = undefined> = TMeta extends 'meta'
    ? BaseResponse<T> & { meta: MetaResponse }
    : BaseResponse<T>

export function resolveImage(image: string | null | undefined): string {
    if (!image) return '/placeholder.jpg'
    if (image.startsWith('http://') || image.startsWith('https://')) return image
    if (image.startsWith('/public')) return `${baseURL}${image}`
    return image
}
