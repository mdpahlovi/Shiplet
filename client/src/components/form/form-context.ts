import { createFormHook, createFormHookContexts } from '@tanstack/react-form'
import { FormCheckbox } from './form-checkbox'
import { FormInput } from './form-input'
import { FormSelect } from './form-select'
import { FormSubmit } from './form-submit'
import { FormTextarea } from './form-textarea'

export const { fieldContext, formContext, useFormContext, useFieldContext } = createFormHookContexts()

export const { useAppForm } = createFormHook({
    fieldContext,
    formContext,
    fieldComponents: {
        FormInput,
        FormSelect,
        FormTextarea,
        FormCheckbox,
    },
    formComponents: {
        FormSubmit,
    },
})
