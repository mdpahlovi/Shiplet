import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export async function uploadImage(files: File[]): Promise<string[]> {
    const formData = new FormData()
    for (const file of files) {
        formData.append('file', file)
    }

    const response = await axios.post<AxiosResponse<string[]>>('/upload', formData)
    return response.data.data
}

export async function deleteImage(urls: string[]): Promise<void> {
    await axios.delete('/upload', { data: { urls } })
}
