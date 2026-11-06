import { apiPrefix, baseURL, isMockMode } from '@/lib/api/base'
import { mockAdapter } from '@/lib/mock'
import type { AxiosError, AxiosResponse } from 'axios'
import axios from 'axios'

const baseAxios = axios.create({
    baseURL: `${baseURL}${apiPrefix}`,
    withCredentials: true,
    adapter: isMockMode ? mockAdapter : undefined,
})

baseAxios.interceptors.response.use(
    function (res: AxiosResponse) {
        return res
    },
    function (error: AxiosError<{ message?: string }>) {
        const status = error?.response?.status || 500
        const message = error?.response?.data?.message || error?.message || 'Something went wrong...'

        return Promise.reject({ status, message })
    },
)

export default baseAxios
