import { apiPrefix, baseURL } from '@/lib/api/base'
import axios from 'axios'

const baseAxios = axios.create({
    baseURL: `${baseURL}${apiPrefix}`,
    withCredentials: true,
})

baseAxios.interceptors.response.use(
    function (res) {
        return res
    },
    function (error) {
        const status = error?.response?.status || 500
        const message = error?.response?.data?.message || error?.message || 'Something went wrong...'

        return Promise.reject({ status, message })
    },
)

export default baseAxios
